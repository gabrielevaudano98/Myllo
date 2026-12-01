import sharp from "sharp";
import { maxLogoBytes } from "../../prototype/src/workspace-logo-limits.ts";
import { asActor, requireWorkspace } from "./database.mjs";
import { HttpError } from "./http-error.mjs";
import { checksum, rasterMediaType } from "./images.mjs";
import { readBody } from "./request-body.mjs";

const columns = "logo_version, logo_slot, logo_media_type, logo_byte_size, logo_sha256, logo_cleanup_pending";
const maxLogoPixels = 4_194_304;

function isAnimatedPng(bytes) {
  // The animation control chunk precedes IDAT. The PNG decoder validates the pixel data.
  for (let offset = 8; offset + 8 <= bytes.length; offset += bytes.readUInt32BE(offset) + 12) {
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    if (type === "acTL") return true;
    if (type === "IDAT") break;
  }
  return false;
}

async function validateLogo(bytes) {
  const mediaType = rasterMediaType(bytes);
  if (!mediaType) throw new HttpError(415, "unsupported_logo");
  try {
    const image = sharp(bytes, { failOn: "warning", limitInputPixels: maxLogoPixels, limitInputChannels: 4 });
    const { format, pages } = await image.metadata();
    if (`image/${format}` !== mediaType || (pages ?? 1) !== 1 || (format === "png" && isAnimatedPng(bytes))) {
      throw new Error("Unsupported logo format");
    }
    await image.raw().toBuffer();
  } catch {
    throw new HttpError(415, "invalid_logo_image");
  }
  return mediaType;
}

function logoState(row, storage) {
  return { version: row.logo_version, present: row.logo_slot !== null, cleanupPending: row.logo_cleanup_pending, available: Boolean(storage) };
}

async function findLogo(db, workspace) {
  const { rows: [row] } = await db.query(`SELECT ${columns} FROM myllo.workspaces WHERE id = $1`, [workspace]);
  if (!row) throw new HttpError(404, "not_found");
  return row;
}

function logoVersion(request) {
  const value = request.headers["x-myllo-logo-version"];
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value) || Number(value) > 2_147_483_647) {
    throw new HttpError(400, "invalid_logo_version");
  }
  return Number(value);
}

async function useStorage(operation) {
  try {
    return await operation();
  } catch {
    throw new HttpError(503, "logo_storage_unavailable");
  }
}

export async function workspaceLogoRequest(request, pool, storage, { actor, workspace, content }) {
  const write = request.method !== "GET";
  const key = (slot) => `${workspace}/business-logo/${slot}`;
  const scoped = (operation, lock = write || content) => asActor(pool, actor, workspace, async (db) => {
    const membership = await requireWorkspace(db, workspace, false);
    if (write && membership.role !== "owner") throw new HttpError(403, "owner_required");
    if (lock) {
      try {
        const mode = write ? "pg_advisory_xact_lock" : "pg_advisory_xact_lock_shared";
        await db.query(`SELECT ${mode}(hashtext($1), 9584)`, [workspace]);
      } catch (error) {
        if (error.code === "57014") throw new HttpError(503, "logo_busy");
        throw error;
      }
    }
    return operation(db);
  });

  if (!write && !content) {
    return scoped(async (db) => ({ logo: logoState(await findLogo(db, workspace), storage) }));
  }
  if (!storage) {
    await scoped(async () => {}, false);
    throw new HttpError(503, "logo_storage_unavailable");
  }
  if (!write) {
    return scoped(async (db) => {
      const row = await findLogo(db, workspace);
      if (row.logo_slot === null) throw new HttpError(404, "not_found");
      const bytes = await useStorage(() => storage.get(key(row.logo_slot), row.logo_byte_size));
      if (bytes.length !== row.logo_byte_size || checksum(bytes) !== row.logo_sha256) {
        throw new HttpError(503, "logo_storage_unavailable");
      }
      return { bytes, mediaType: row.logo_media_type };
    });
  }

  if (request.method === "PUT") {
    await scoped(async () => {}, false);
    const expected = logoVersion(request);
    const bytes = await readBody(request, maxLogoBytes);
    const mediaType = await validateLogo(bytes);
    const hash = checksum(bytes);

    return scoped(async (db) => {
      const row = await findLogo(db, workspace);
      if (row.logo_sha256 === hash && [expected, expected + 1].includes(row.logo_version)) {
        return { logo: logoState(row, storage) };
      }
      if (row.logo_version !== expected) throw new HttpError(409, "logo_conflict");
      if (row.logo_cleanup_pending) throw new HttpError(409, "logo_cleanup_pending");

      // The current slot stays readable until the new object and its metadata are both saved.
      const slot = row.logo_slot === 0 ? 1 : 0;
      await useStorage(() => storage.put(key(slot), bytes, mediaType));
      const { rows: [saved] } = await db.query(`
        UPDATE myllo.workspaces SET logo_version = logo_version + 1, logo_slot = $2,
          logo_media_type = $3, logo_byte_size = $4, logo_sha256 = $5
        WHERE id = $1 RETURNING ${columns}
      `, [workspace, slot, mediaType, bytes.length, hash]);
      if (!saved) throw new HttpError(403, "owner_required");
      return { logo: logoState(saved, storage) };
    });
  }

  const removed = await scoped(async (db) => {
    const row = await findLogo(db, workspace);
    const expected = logoVersion(request);
    if (row.logo_slot === null && [expected, expected + 1].includes(row.logo_version)) return row;
    if (row.logo_version !== expected) throw new HttpError(409, "logo_conflict");
    const { rows: [saved] } = await db.query(`
      UPDATE myllo.workspaces SET logo_version = logo_version + 1, logo_slot = NULL,
        logo_media_type = NULL, logo_byte_size = NULL, logo_sha256 = NULL, logo_cleanup_pending = true
      WHERE id = $1 RETURNING ${columns}
    `, [workspace]);
    if (!saved) throw new HttpError(403, "owner_required");
    return saved;
  });
  if (!removed.logo_cleanup_pending) return { logo: logoState(removed, storage) };

  // Commit the removal first so a storage error cannot leave a pointer to a deleted object.
  return scoped(async (db) => {
    const row = await findLogo(db, workspace);
    if (row.logo_version !== removed.logo_version || !row.logo_cleanup_pending) {
      return { logo: logoState(row, storage) };
    }
    await useStorage(async () => {
      const results = await Promise.allSettled([storage.remove(key(0)), storage.remove(key(1))]);
      if (results.some((result) => result.status === "rejected")) throw new Error("Unable to remove workspace logo");
    });
    const { rows: [saved] } = await db.query(`
      UPDATE myllo.workspaces SET logo_cleanup_pending = false WHERE id = $1 RETURNING ${columns}
    `, [workspace]);
    if (!saved) throw new HttpError(403, "owner_required");
    return { logo: logoState(saved, storage) };
  });
}
