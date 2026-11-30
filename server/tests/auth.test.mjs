import assert from "node:assert/strict";
import test from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { neonVerifier, tokenVerifier } from "../src/auth.mjs";

test("checks signer, issuer, audience, expiration and subject", async () => {
  const issuer = "https://auth.example.test";
  const { publicKey, privateKey } = await generateKeyPair("EdDSA");
  const key = await exportJWK(publicKey);
  const keySet = createLocalJWKSet({ keys: [{ ...key, kid: "test-issuer" }] });
  const verify = tokenVerifier(issuer, keySet);
  const token = (claims = {}) => new SignJWT(claims)
    .setProtectedHeader({ alg: "EdDSA", kid: "test-issuer" })
    .setSubject("actor-a")
    .setIssuer(issuer)
    .setAudience(issuer)
    .setIssuedAt()
    .setExpirationTime("15m");

  assert.equal(await verify(`Bearer ${await token().sign(privateKey)}`), "actor-a");
  const verifyConfirmed = tokenVerifier(issuer, keySet, { requireVerifiedEmail: true });
  for (const claims of [{}, { emailVerified: false }, { emailVerified: "true" }]) {
    await assert.rejects(verifyConfirmed(`Bearer ${await token(claims).sign(privateKey)}`), { status: 403, code: "email_unverified" });
  }
  assert.equal(await verifyConfirmed(`Bearer ${await token({ emailVerified: true }).sign(privateKey)}`), "actor-a");

  const other = await generateKeyPair("EdDSA");
  const wrongTokens = await Promise.all([
    token().sign(other.privateKey),
    token().setIssuer("https://another.example.test").sign(privateKey),
    token().setAudience("another-app").sign(privateKey),
    token().setExpirationTime("-1m").sign(privateKey),
    token().setSubject("").sign(privateKey),
  ]);
  for (const invalid of wrongTokens) {
    await assert.rejects(verify(`Bearer ${invalid}`), { status: 401, code: "unauthorized" });
  }
  await assert.rejects(verify(undefined), { status: 401, code: "unauthorized" });
});

test("only accepts Neon keys from the configured HTTPS origin", () => {
  const expected = "https://auth.example.test/neondb/auth";
  assert.throws(() => neonVerifier(expected, "https://other.example.test/.well-known/jwks.json"), /HTTPS origin/);
  assert.throws(() => neonVerifier("http://auth.example.test", "http://auth.example.test/jwks"), /HTTPS origin/);
});
