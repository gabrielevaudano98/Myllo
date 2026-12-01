import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { crc32 } from "node:zlib";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { Pool } from "pg";
import sharp from "sharp";
import { newQuote } from "../../prototype/src/quote-drafts.ts";
import { createApi } from "../src/app.mjs";
import { tokenVerifier } from "../src/auth.mjs";
import { assertRuntimeRole } from "../src/database.mjs";
import { s3Fixture } from "./s3-fixture.mjs";

const a = "aaaaaaaa-0000-4000-8000-000000000001";
const b = "bbbbbbbb-0000-4000-8000-000000000002";
const quoteId = "40000000-0000-4000-8000-000000000001";
const issuer = "https://auth.example.test";

test("signed accounts manage isolated activities, drafts, contacts, prices, photos and logos", async () => {
  assert.ok(process.env.MYLLO_TEST_DATABASE_URL, "MYLLO_TEST_DATABASE_URL must point to the test-only role");
  const pool = new Pool({ connectionString: process.env.MYLLO_TEST_DATABASE_URL, max: 2 });
  const admin = new Pool();
  const failures = [];
  const photos = await s3Fixture();
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const key = { ...await exportJWK(publicKey), kid: "api-key" };
  const api = createApi({
    pool,
    verifyToken: tokenVerifier(issuer, createLocalJWKSet({ keys: [key] })),
    logError: (...args) => failures.push(args),
    attachmentStore: photos.storage,
  });
  const signToken = (user, emailVerified = true) => new SignJWT({ emailVerified })
    .setProtectedHeader({ alg: "EdDSA", kid: "api-key" })
    .setIssuer(issuer).setAudience(issuer).setSubject(user).setIssuedAt().setExpirationTime("15m")
    .sign(privateKey);

  try {
    await assertRuntimeRole(pool);
    await assert.rejects(assertRuntimeRole(admin), /restricted Myllo runtime role/);
    api.listen(0, "127.0.0.1");
    await once(api, "listening");
    const baseUrl = `http://127.0.0.1:${api.address().port}`;
    const [alice, bob, viewer, memberOfBoth] = await Promise.all(["actor-a", "actor-b", "viewer-a", "actor-both"].map((user) => signToken(user)));
    const quotes = (workspace) => `/api/workspaces/${workspace}/quotes`;
    const quote = (workspace) => `${quotes(workspace)}/${quoteId}`;

    async function request(path, auth, draft, expectedStatus = 200, method = "PUT") {
      const headers = auth ? { Authorization: `Bearer ${auth}` } : {};
      const result = draft === undefined
        ? await fetch(baseUrl + path, { headers })
        : await fetch(baseUrl + path, {
          method,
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

    const activities = "/api/workspaces";
    const profilePath = (workspace) => `${activities}/${workspace}/profile`;
    const firstOwner = await signToken("first-owner");
    const otherOwner = await signToken("other-new-owner");
    const unverified = await signToken("unverified-new-owner", false);
    const create = { name: " Bottega Finiture " };
    assert.deepEqual(await request(activities, firstOwner), { workspaces: [] });
    assert.deepEqual(await request(activities, null, create, 401, "POST"), { error: "unauthorized" });
    assert.deepEqual(await request(activities, unverified, create, 403, "POST"), { error: "email_unverified" });
    assert.deepEqual(await request(activities, firstOwner, { name: "   " }, 400, "POST"), { error: "invalid_business_profile" });
    assert.deepEqual(await request(activities, viewer, create, 409, "POST"), { error: "workspace_exists" });
    const requestActivity = (actor) => fetch(baseUrl + activities, {
      method: "POST", headers: { Authorization: `Bearer ${actor}`, "Content-Type": "application/json" }, body: JSON.stringify(create),
    });
    const results = await Promise.all([requestActivity(firstOwner), requestActivity(firstOwner)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
    const [{ workspace }, collision] = await Promise.all(results.sort((left, right) => left.status - right.status).map((response) => response.json()));
    assert.deepEqual(collision, { error: "workspace_exists" });
    assert.equal(workspace.name, "Bottega Finiture");
    assert.equal(workspace.role, "owner");
    const { workspace: other } = await request(activities, otherOwner, create, 201, "POST");
    assert.notEqual(other.id, workspace.id);
    assert.deepEqual((await request(activities, firstOwner)).workspaces, [workspace]);
    assert.deepEqual((await request(activities, otherOwner)).workspaces, [other]);
    assert.deepEqual(await request(quotes(workspace.id), firstOwner), { quotes: [], nextCursor: null });
    assert.deepEqual(await request(profilePath(workspace.id), otherOwner, undefined, 404), { error: "not_found" });
    const { profile: initialProfile } = await request(profilePath(workspace.id), firstOwner);
    assert.deepEqual(initialProfile, { id: workspace.id, name: workspace.name, email: "", phone: "", address: "", taxNumber: "", version: 1 });
    const business = {
      name: "Finiture e decorazioni", email: "studio@example.test", phone: "+39 000 000",
      address: "Via della Prova 5", taxNumber: "12345678901", expectedVersion: 1,
    };
    assert.deepEqual(await request(profilePath(workspace.id), otherOwner, business, 404), { error: "not_found" });
    assert.deepEqual(await request(profilePath(a), memberOfBoth, business, 403), { error: "owner_required" });
    assert.deepEqual(await request(profilePath(a), viewer, business, 403), { error: "owner_required" });
    assert.equal((await request(profilePath(a), viewer)).profile.name, "Attività A");
    const { profile: changedProfile } = await request(profilePath(workspace.id), firstOwner, business);
    const { expectedVersion: _expectedVersion, ...savedFields } = business;
    assert.deepEqual(changedProfile, { id: workspace.id, ...savedFields, version: 2 });
    assert.deepEqual(await request(profilePath(workspace.id), firstOwner, business), { profile: changedProfile });
    assert.deepEqual(await request(profilePath(workspace.id), firstOwner, { ...business, name: "Modifica superata" }, 409), { error: "profile_conflict" });
    assert.deepEqual(await request(profilePath(workspace.id), firstOwner, { ...business, email: "senza-at", expectedVersion: 2 }, 400),
      { error: "invalid_business_profile" });
    assert.equal((await request(activities, firstOwner)).workspaces[0].name, business.name);
    assert.equal((await request(profilePath(other.id), otherOwner)).profile.name, create.name.trim());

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

    const contacts = (ws) => `/api/workspaces/${ws}/contacts`;
    const prices = (ws) => `/api/workspaces/${ws}/price-entries`;
    const originalA = (await request(contacts(a), viewer)).contacts[0];
    assert.equal(originalA.name, "Cliente A");
    assert.deepEqual(await request(contacts(a), bob, undefined, 404), { error: "not_found" });
    const edit = { name: "Ragione sociale A", email: "alba@example.test", phone: "+39 000 000", expected: originalA };
    assert.deepEqual(await request(`${contacts(a)}/${contactId}`, viewer, edit, 403), { error: "read_only" });
    assert.deepEqual(await request(`${contacts(b)}/${contactId}`, bob, edit, 404), { error: "not_found" });
    const { contact: renamed } = await request(`${contacts(a)}/${contactId}`, alice, edit);
    assert.equal(renamed.email, edit.email);
    assert.equal(renamed.phone, edit.phone);
    assert.deepEqual(await request(`${contacts(a)}/${contactId}`, alice, { ...edit, name: "Vecchio aggiornamento" }, 409),
      { error: "catalog_conflict" });
    const [duplicate, added] = await Promise.all([
      request(contacts(a), alice, { name: "Nuovo cliente" }, 200, "POST"),
      request(contacts(a), alice, { name: " nuovo   Cliente " }, 200, "POST"),
    ]);
    assert.equal(duplicate.contact.id, added.contact.id);
    assert.deepEqual((await request(contacts(b), bob)).contacts.map(({ name }) => name), ["Cliente B"]);
    assert.deepEqual((await request(`${quotes(a)}?contactId=${contactId}`, alice)).quotes.map(({ id }) => id), [quoteId]);
    assert.equal((await request(quote(a), alice)).quote.draft.client, "Cliente A");

    const idPrice = "50000000-0000-4000-8000-000000000001";
    const price = { id: idPrice, name: "Finitura manuale", category: "Finiture", unit: "m²", rate: "12,5" };
    const save = { entry: price, expected: null };
    assert.deepEqual(await request(`${prices(a)}/${idPrice}`, viewer, save, 403), { error: "read_only" });
    const { entry } = await request(`${prices(a)}/${idPrice}`, alice, save);
    assert.equal(entry.rate, "12,50");
    assert.deepEqual(await request(`${prices(a)}/${idPrice}`, alice, save), { entry });
    assert.deepEqual(await request(prices(a), bob, undefined, 404), { error: "not_found" });
    assert.deepEqual(await request(`${prices(b)}/${idPrice}`, bob, { entry, expected: entry }, 404), { error: "not_found" });
    assert.deepEqual(await request(prices(b), bob), { entries: [] });
    await request(`${prices(a)}/${idPrice}`, alice, { entry: { ...entry, rate: "15" }, expected: entry });
    assert.deepEqual(await request(`${prices(a)}/${idPrice}`, alice, { entry: { ...entry, rate: "17" }, expected: entry }, 409),
      { error: "catalog_conflict" });
    assert.equal((await request(prices(a), viewer)).entries.find(({ id }) => id === idPrice).rate, "15,00");
    assert.equal((await request(quote(a), alice)).quote.draft.amount, "480,50");

    const batch = { entries: [
      { ...price, name: "voce senza prezzo", rate: "23" },
      { ...price, name: "Lavorazione importata", rate: "25" },
      { ...price, name: "lavorazione  importata", rate: "99" },
      { ...price, rate: "99" },
    ] };
    const importPath = `${prices(a)}/import`;
    assert.deepEqual(await request(importPath, viewer, batch, 403, "POST"), { error: "read_only" });
    assert.deepEqual(await request(importPath, bob, batch, 404, "POST"), { error: "not_found" });
    const imported = await request(importPath, alice, batch, 200, "POST");
    assert.equal(imported.count, 2);
    assert.equal(imported.entries.find(({ name }) => name === "Voce senza prezzo").rate, "23,00");
    assert.equal(imported.entries.find(({ name }) => name === "Lavorazione importata").rate, "25,00");
    assert.equal(imported.entries.find(({ id }) => id === idPrice).rate, "15,00");
    assert.equal((await request(importPath, alice, batch, 200, "POST")).count, 0);
    assert.deepEqual(await request(importPath, alice, { entries: [{ ...price, rate: "-1" }] }, 400, "POST"),
      { error: "invalid_catalog_entry" });

    const photoId = "60000000-0000-4000-8000-000000000001";
    const attachmentList = (ws) => `${quote(ws)}/attachments`;
    const attachment = (ws) => `${attachmentList(ws)}/${photoId}`;
    const raster = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==", "base64");
    const fileName = "Campione città.png";
    const photoA = attachment(a);
    const photoB = attachment(b);
    const objectA = `${a}/${photoId}`;
    const objectB = `${b}/${photoId}`;
    async function upload(path, auth, bytes, expected, name = fileName) {
      const response = await fetch(baseUrl + path, {
        method: "PUT", headers: {
          Authorization: `Bearer ${auth}`, "Content-Type": "application/octet-stream", "X-Myllo-File-Name": encodeURIComponent(name),
        }, body: bytes,
      });
      const result = await response.json();
      assert.equal(response.status, expected, JSON.stringify(result));
      return result;
    }
    async function remove(path, auth, expected) {
      const response = await fetch(baseUrl + path, { method: "DELETE", headers: { Authorization: `Bearer ${auth}` } });
      const result = await response.json();
      assert.equal(response.status, expected, JSON.stringify(result));
      return result;
    }

    assert.deepEqual(await request(attachmentList(a), alice), { attachments: [] });
    assert.deepEqual(await upload(photoA, viewer, raster, 403), { error: "read_only" });
    assert.deepEqual(await upload(photoA, bob, raster, 404), { error: "not_found" });
    assert.deepEqual(await upload(photoA, alice, Buffer.from("invalid photo"), 415), { error: "unsupported_photo" });
    assert.deepEqual(await upload(photoA, alice, raster, 400, "../foto.png"), { error: "invalid_photo_name" });
    assert.equal(photos.operations.length, 0);

    photos.failAfterWrite("PUT");
    assert.deepEqual(await upload(photoA, alice, raster, 503), { error: "photo_storage_unavailable" });
    assert.equal((await request(attachmentList(a), alice)).attachments[0].state, "pending");
    assert.deepEqual(await request(attachmentList(a), viewer), { attachments: [] });
    assert.deepEqual(await request(photoA, alice, undefined, 404), { error: "not_found" });
    const { attachment: ready } = await upload(photoA, alice, raster, 200);
    assert.deepEqual(ready, { id: photoId, fileName, mediaType: "image/png", byteSize: raster.length, state: "ready" });
    const beforeRetry = photos.operations.length;
    assert.deepEqual(await upload(photoA, alice, raster, 200), { attachment: ready });
    assert.equal(photos.operations.length, beforeRetry);
    assert.deepEqual(await upload(photoA, alice, Buffer.concat([raster, Buffer.from([1])]), 409), { error: "attachment_conflict" });
    assert.deepEqual(await request(photoA, bob, undefined, 404), { error: "not_found" });
    assert.deepEqual(await remove(photoA, viewer, 403), { error: "read_only" });
    assert.deepEqual(await remove(photoA, bob, 404), { error: "not_found" });
    assert.equal(photos.operations.length, beforeRetry);
    assert.equal(photos.objects.get(objectA).cache, "private, no-store");

    const download = await fetch(baseUrl + photoA, { headers: { Authorization: `Bearer ${viewer}` } });
    assert.equal(download.status, 200);
    assert.equal(download.headers.get("content-type"), "image/png");
    assert.equal(download.headers.get("cache-control"), "private, no-store");
    assert.match(download.headers.get("content-disposition"), /Campione%20citt%C3%A0.png/);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), raster);
    await upload(photoB, bob, raster, 200, "Foto Bruno.png");
    assert.ok(photos.objects.has(objectB));
    assert.equal((await request(attachmentList(b), bob)).attachments[0].fileName, "Foto Bruno.png");
    assert.ok(!JSON.stringify(await request(quote(a), alice)).includes(fileName));
    photos.failAfterWrite("DELETE");
    assert.deepEqual(await remove(photoA, alice, 503), { error: "photo_storage_unavailable" });
    assert.equal((await request(attachmentList(a), alice)).attachments[0].state, "deleting");
    assert.deepEqual(await request(photoA, alice, undefined, 404), { error: "not_found" });
    assert.deepEqual(await remove(photoA, alice, 200), { id: photoId });
    assert.deepEqual(await remove(photoA, alice, 200), { id: photoId });
    assert.deepEqual(await request(attachmentList(a), alice), { attachments: [] });
    assert.deepEqual(await upload(photoA, alice, raster, 409), { error: "attachment_conflict" });
    assert.equal(photos.objects.has(objectA), false);
    assert.equal(photos.objects.has(objectB), true);

    const logoPath = `${profilePath(a)}/logo`;
    const logoContent = `${logoPath}/content`;
    const empty = { version: 0, present: false, cleanupPending: false, available: true };
    const animatedPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAACGFjVEwAAAABAAAAALQt6aAAAAAaZmNUTAAAAAAAAAABAAAAAQAAAAAAAAAAAAAAAAAAaoictgAAAA1JREFUCJljYGD4/x8AAwIB/8QgADoAAAAASUVORK5CYII=",
      "base64",
    );
    const sample = sharp({ create: { width: 1, height: 1, channels: 3, background: "red" } });
    const [logoPng, logoJpeg, logoWebp, oversizedDimensions] = await Promise.all([
      sample.clone().png().toBuffer(), sample.clone().jpeg().toBuffer(), sample.clone().webp().toBuffer(),
      sharp({ create: { width: 2049, height: 2048, channels: 3, background: "blue" } }).png().toBuffer(),
    ]);
    // Pad the valid PNG to exactly 1 MiB with a text chunk before IEND.
    const padding = Buffer.alloc(1048576 - logoPng.length, "A");
    padding.writeUInt32BE(padding.length - 12);
    padding.write("tEXtNote\0", 4);
    padding.writeUInt32BE(crc32(padding.subarray(4, -4)), padding.length - 4);
    const atLimit = Buffer.concat([logoPng.subarray(0, -12), padding, logoPng.subarray(-12)]);
    async function changeLogo(auth, version, bytes, expectedStatus = 200) {
      const response = await fetch(baseUrl + logoPath, {
        method: bytes ? "PUT" : "DELETE", body: bytes,
        headers: { Authorization: `Bearer ${auth}`, "X-Myllo-Logo-Version": String(version) },
      });
      const result = await response.json();
      assert.equal(response.status, expectedStatus, JSON.stringify(result));
      return result;
    }
    async function readLogo(auth, mediaType = "image/png") {
      const response = await fetch(baseUrl + logoContent, { headers: { Authorization: `Bearer ${auth}` } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), mediaType);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      return Buffer.from(await response.arrayBuffer());
    }
    assert.deepEqual(await request(logoPath, viewer), { logo: empty });
    assert.deepEqual(await request(logoPath, null, undefined, 401), { error: "unauthorized" });
    assert.deepEqual(await request(logoPath, bob, undefined, 404), { error: "not_found" });
    assert.deepEqual(await changeLogo(viewer, 0, raster, 403), { error: "owner_required" });
    assert.deepEqual(await changeLogo(memberOfBoth, 0, raster, 403), { error: "owner_required" });
    assert.deepEqual(await changeLogo(alice, -1, raster, 400), { error: "invalid_logo_version" });
    assert.deepEqual(await changeLogo(alice, 0, Buffer.from("<svg/>"), 415), { error: "unsupported_logo" });
    assert.deepEqual(await changeLogo(alice, 0, logoPng.subarray(0, 24), 415), { error: "invalid_logo_image" });
    assert.deepEqual(await changeLogo(alice, 0, animatedPng, 415), { error: "invalid_logo_image" });
    assert.deepEqual(await changeLogo(alice, 0, oversizedDimensions, 415), { error: "invalid_logo_image" });
    assert.deepEqual(await changeLogo(alice, 0, Buffer.alloc(1048577), 413), { error: "body_too_large" });
    assert.deepEqual(await changeLogo(alice, 0, atLimit), { logo: { ...empty, version: 1, present: true } });
    assert.deepEqual(await readLogo(viewer), atLimit);
    assert.deepEqual(await request(logoContent, bob, undefined, 404), { error: "not_found" });
    assert.deepEqual(await changeLogo(alice, 0, logoJpeg, 409), { error: "logo_conflict" });
    assert.deepEqual(await changeLogo(viewer, 1, undefined, 403), { error: "owner_required" });
    assert.equal(photos.objects.get(`${a}/business-logo/0`).cache, "private, no-store");

    photos.failAfterWrite("PUT");
    assert.deepEqual(await changeLogo(alice, 1, logoJpeg, 503), { error: "logo_storage_unavailable" });
    assert.deepEqual(await readLogo(alice), atLimit);
    assert.deepEqual(await changeLogo(alice, 1, logoJpeg), { logo: { ...empty, version: 2, present: true } });
    const beforeLogoRetry = photos.operations.length;
    assert.deepEqual(await changeLogo(alice, 1, logoJpeg), { logo: { ...empty, version: 2, present: true } });
    assert.equal(photos.operations.length, beforeLogoRetry);
    assert.deepEqual(await readLogo(alice, "image/jpeg"), logoJpeg);
    assert.deepEqual(await changeLogo(alice, 1, undefined, 409), { error: "logo_conflict" });
    assert.deepEqual(await changeLogo(alice, 2, logoWebp), { logo: { ...empty, version: 3, present: true } });
    assert.deepEqual(await readLogo(alice, "image/webp"), logoWebp);

    photos.failAfterWrite("DELETE");
    assert.deepEqual(await changeLogo(alice, 3, undefined, 503), { error: "logo_storage_unavailable" });
    assert.deepEqual(await request(logoPath, alice), { logo: { ...empty, version: 4, cleanupPending: true } });
    assert.deepEqual(await request(logoContent, viewer, undefined, 404), { error: "not_found" });
    assert.deepEqual(await changeLogo(alice, 4, logoPng, 409), { error: "logo_cleanup_pending" });
    assert.deepEqual(await changeLogo(alice, 4), { logo: { ...empty, version: 4 } });
    assert.deepEqual(await changeLogo(alice, 3), { logo: { ...empty, version: 4 } });
    assert.equal([...photos.objects.keys()].some((key) => key.startsWith(`${a}/business-logo/`)), false);
    assert.equal(photos.objects.has(objectB), true);
    assert.deepEqual(failures, []);
  } finally {
    if (api.listening) await new Promise((resolve, reject) => api.close((error) => error ? reject(error) : resolve()));
    await Promise.all([pool.end(), admin.end(), photos.close()]);
  }
});
