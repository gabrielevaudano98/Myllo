import { Pool } from "pg";
import { createApi } from "./app.mjs";
import { neonVerifier } from "./auth.mjs";
import { assertRuntimeRole } from "./database.mjs";
import { objectStorageFromEnv } from "./object-storage.mjs";

const { MYLLO_DATABASE_URL, NEON_AUTH_BASE_URL, NEON_AUTH_JWKS_URL } = process.env;
const host = process.env.MYLLO_API_HOST ?? "127.0.0.1";
const port = Number(process.env.MYLLO_API_PORT ?? "4310");

if (!MYLLO_DATABASE_URL || !NEON_AUTH_BASE_URL || !NEON_AUTH_JWKS_URL
    || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Configure the Myllo database, Neon Auth URLs and a valid API port");
}

let database;
try {
  database = new URL(MYLLO_DATABASE_URL);
} catch {
  throw new Error("The Myllo PostgreSQL URL is invalid");
}
const local = ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname);
if (!["postgresql:", "postgres:"].includes(database.protocol) || !database.hostname
    || (!local && database.searchParams.get("sslmode") !== "verify-full")) {
  throw new Error("The Myllo PostgreSQL URL must use verified TLS for remote hosts");
}

const verifyToken = neonVerifier(NEON_AUTH_BASE_URL, NEON_AUTH_JWKS_URL, {
  requireVerifiedEmail: process.env.MYLLO_REQUIRE_VERIFIED_EMAIL === "true",
});
const attachmentStore = objectStorageFromEnv(process.env);
const pool = new Pool({ connectionString: MYLLO_DATABASE_URL, max: 10, connectionTimeoutMillis: 5000 });
pool.on("error", () => console.error("Myllo database connection lost"));

try {
  await assertRuntimeRole(pool);
} catch {
  await pool.end();
  throw new Error("Cannot use the restricted Myllo database connection. Check the role and migrations.");
}

const server = createApi({ pool, verifyToken, attachmentStore });
server.listen(port, host, () => console.log(`Myllo API listening on port ${port}`));

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => server.close(() => {
    attachmentStore?.close();
    void pool.end();
  }));
}
