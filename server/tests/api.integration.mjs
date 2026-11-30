import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { Pool } from "pg";
import { newQuote } from "../../prototype/src/quote-drafts.ts";
import { createApi } from "../src/app.mjs";
import { tokenVerifier } from "../src/auth.mjs";
import { assertRuntimeRole } from "../src/database.mjs";

const a = "aaaaaaaa-0000-4000-8000-000000000001";
const b = "bbbbbbbb-0000-4000-8000-000000000002";
const quoteId = "40000000-0000-4000-8000-000000000001";
const issuer = "https://auth.example.test";

test("signed accounts save isolated drafts using the same PostgreSQL connection", async () => {
  assert.ok(process.env.MYLLO_TEST_DATABASE_URL, "MYLLO_TEST_DATABASE_URL must point to the test-only role");
  const pool = new Pool({ connectionString: process.env.MYLLO_TEST_DATABASE_URL, max: 1 });
  const admin = new Pool();
  const failures = [];
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const key = { ...await exportJWK(publicKey), kid: "api-key" };
  const api = createApi({
    pool,
    verifyToken: tokenVerifier(issuer, createLocalJWKSet({ keys: [key] })),
    logError: (...args) => failures.push(args),
  });
  const token = (user) => new SignJWT({})
    .setProtectedHeader({ alg: "EdDSA", kid: "api-key" })
    .setIssuer(issuer).setAudience(issuer).setSubject(user).setIssuedAt().setExpirationTime("15m")
    .sign(privateKey);

  try {
    await assertRuntimeRole(pool);
    await assert.rejects(assertRuntimeRole(admin), /restricted Myllo runtime role/);
    api.listen(0, "127.0.0.1");
    await once(api, "listening");
    const baseUrl = `http://127.0.0.1:${api.address().port}`;
    const [alice, bob, viewer, memberOfBoth] = await Promise.all(["actor-a", "actor-b", "viewer-a", "actor-both"].map(token));
    const quotes = (workspace) => `/api/workspaces/${workspace}/quotes`;
    const quote = (workspace) => `${quotes(workspace)}/${quoteId}`;

    async function request(path, auth, draft, expectedStatus = 200) {
      const headers = auth ? { Authorization: `Bearer ${auth}` } : {};
      const result = draft === undefined
        ? await fetch(baseUrl + path, { headers })
        : await fetch(baseUrl + path, {
          method: "PUT",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify(draft),
        });
      const body = await result.json();
      assert.equal(result.status, expectedStatus, JSON.stringify(body));
      assert.equal(result.headers.get("cache-control"), "no-store");
      if (expectedStatus === 401) assert.equal(result.headers.get("www-authenticate"), "Bearer");
      return body;
    }

    assert.deepEqual(await request("/api/workspaces", null, undefined, 401), { error: "unauthorized" });
    assert.deepEqual((await request("/api/workspaces", alice)).workspaces.map(({ id }) => id), [a]);
    assert.deepEqual((await request("/api/workspaces", bob)).workspaces.map(({ id }) => id), [b]);
    assert.deepEqual((await request("/api/workspaces", memberOfBoth)).workspaces.map(({ id }) => id), [a, b]);
    assert.deepEqual(await request(quotes(b), alice, undefined, 404), { error: "not_found" });

    const draftA = { ...newQuote("corpo"), title: "Prima bozza", notes: "Nota riservata A" };
    const draftB = { ...newQuote("misura"), title: "Lavoro B" };
    const firstWrite = { expectedVersion: 0, draft: draftA };
    const writeB = { expectedVersion: 0, draft: draftB };
    assert.equal((await request(quote(a), alice, firstWrite, 201)).quote.version, 1);
    assert.equal((await request(quote(b), bob, writeB, 201)).quote.version, 1);
    assert.deepEqual(await request(quote(a), alice, firstWrite, 409), { error: "version_conflict" });
    assert.deepEqual(await request(quote(a), viewer, firstWrite, 403), { error: "read_only" });
    assert.deepEqual(await request(quote(a), bob, undefined, 404), { error: "not_found" });
    assert.equal((await request(quote(a), viewer)).quote.draft.notes, "Nota riservata A");

    const forbiddenContact = { expectedVersion: 1, draft: draftA, contactId: "10000000-0000-4000-8000-000000000002" };
    assert.deepEqual(await request(quote(a), alice, forbiddenContact, 400), { error: "invalid_reference" });
    assert.deepEqual(await request(quote(a), alice, { expectedVersion: 1, draft: { ...draftA, rooms: [null] } }, 400),
      { error: "invalid_draft" });
    assert.deepEqual(await request(quote(a), alice, { expectedVersion: 1, draft: { ...draftA, notes: "nota\0" } }, 400),
      { error: "invalid_draft" });
    assert.deepEqual(await request(quote(a), alice, { expectedVersion: 1, draft: { ...draftA, notes: "a".repeat(262144) } }, 413),
      { error: "body_too_large" });

    const contactId = "10000000-0000-4000-8000-000000000001";
    const writeA = {
      expectedVersion: 1, contactId, resumeAt: "importo",
      draft: { ...draftA, title: "Importo aggiornato", client: "Cliente A", site: "Via del Colore", amount: "480,50" },
    };
    const afterWrite = (await request(quote(a), alice, writeA)).quote;
    assert.equal(afterWrite.version, 2);
    assert.equal(afterWrite.draft.amount, "480,50");
    assert.equal(afterWrite.contactId, contactId);
    assert.equal(afterWrite.draft.clientId, contactId);
    assert.equal(afterWrite.resumeAt, "importo");
    assert.ok(!("resumeAt" in afterWrite.draft));
    assert.deepEqual(await request(quote(a), memberOfBoth, { expectedVersion: 1, draft: draftA }, 409),
      { error: "version_conflict" });
    assert.equal((await request(quote(b), memberOfBoth)).quote.draft.title, "Lavoro B");
    assert.equal((await request(quote(a), memberOfBoth)).quote.draft.title, "Importo aggiornato");

    const start = await request(quotes(a), alice);
    assert.equal(start.quotes.length, 50);
    assert.equal(start.quotes[0].title, "Importo aggiornato");
    assert.equal(start.quotes[0].client, "Cliente A");
    assert.equal(start.quotes[0].site, "Via del Colore");
    assert.ok(!("draft" in start.quotes[0]));
    const rest = await request(`${quotes(a)}?after=${start.nextCursor}`, alice);
    assert.equal(rest.quotes.length, 2);
    assert.equal(rest.nextCursor, null);
    assert.equal(new Set([...start.quotes, ...rest.quotes].map(({ id }) => id)).size, 52);
    assert.deepEqual(failures, []);
  } finally {
    if (api.listening) await new Promise((resolve, reject) => api.close((error) => error ? reject(error) : resolve()));
    await Promise.all([pool.end(), admin.end()]);
  }
});
