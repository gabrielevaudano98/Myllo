import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { HttpError } from "./http-error.mjs";

export function tokenVerifier(issuer, keySet) {
  return async (authorization) => {
    const token = /^Bearer ([^\s,]+)$/i.exec(authorization ?? "")?.[1];
    if (!token) throw new HttpError(401, "unauthorized");

    let claims;
    try {
      ({ payload: claims } = await jwtVerify(token, keySet, {
        issuer,
        audience: issuer,
        algorithms: ["EdDSA"],
        requiredClaims: ["sub", "iat", "exp"],
        maxTokenAge: "15m",
        clockTolerance: 5,
      }));
    } catch (error) {
      if (error instanceof errors.JWKSTimeout || error instanceof errors.JWKSInvalid || error instanceof TypeError) {
        throw new HttpError(503, "identity_unavailable");
      }
      throw new HttpError(401, "unauthorized");
    }
    if (typeof claims.sub !== "string" || !claims.sub.trim() || !claims.sub.isWellFormed() || claims.sub.includes("\0")) {
      throw new HttpError(401, "unauthorized");
    }
    return claims.sub;
  };
}

export function neonVerifier(baseUrl, jwksUrl) {
  const base = new URL(baseUrl);
  const keyUrl = new URL(jwksUrl);
  if (base.protocol !== "https:" || base.origin !== keyUrl.origin
      || base.username || base.password || keyUrl.username || keyUrl.password) {
    throw new Error("Neon Auth and its JWKS must share an HTTPS origin");
  }
  return tokenVerifier(base.origin, createRemoteJWKSet(keyUrl, { timeoutDuration: 3500 }));
}
