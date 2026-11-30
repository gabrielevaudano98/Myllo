import { createHash } from "node:crypto";
import { maxPhotoBytes, maxQuotePhotos } from "../../prototype/src/attachment-limits.ts";
import { asActor, requireWorkspace } from "./database.mjs";
import { HttpError } from "./http-error.mjs";
import { readBody } from "./request-body.mjs";

const columns = `id, file_name AS "fileName", media_type AS "mediaType",
  byte_size AS "byteSize", upload_state AS state, content_sha256, storage_key`;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const heicBrands = new Set(["heic", "heix", "hevc", "hevx", "heis", "hevm"]);
const extensions = { "image/jpeg": ["jpg", "jpeg"], "image/png": ["png"], "image/webp": ["webp"], "image/heic": ["heic", "heif"] };

function mediaType(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(png) && bytes.toString("ascii", 12, 16) === "IHDR") return "image/png";
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 16 && bytes.toString("ascii", 4, 8) === "ftyp") {
    const boxSize = Math.min(bytes.readUInt32BE(0), bytes.length, 256);
    if (boxSize >= 16 && heicBrands.has(bytes.toString("ascii", 8, 12))) return "image/heic";
    for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
      if (heicBrands.has(bytes.toString("ascii", offset, offset + 4))) return "image/heic";
    }
  }
  throw new HttpError(415, "unsupported_photo");
}

function originalName(header) {
  try {
    if (typeof header !== "string") throw new Error();
    const name = decodeURIComponent(header).trim().normalize("NFC");
    if (!name || name.length > 180 || !name.isWellFormed() || /[\u0000-\u001f\u007f/\\\u202a-\u202e\u2066-\u2069]/u.test(name)) throw new Error();
    return name;
  } catch {
    throw new HttpError(400, "invalid_photo_name");
  }
}

function checksum(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function photoName(name, type) {
  const suffix = name.lastIndexOf(".");
  if (suffix > 0 && extensions[type].includes(name.slice(suffix + 1).toLowerCase())) return name;
  const stem = suffix > 0 ? name.slice(0, suffix) : name;
  return `${stem.slice(0, 170).toWellFormed()}.${extensions[type][0]}`;
}

function publicFields({ content_sha256: _checksum, storage_key: _key, ...item }) {
  return item;
}

async function findAttachment(db, { workspace, quote, attachment }, lock = false) {
  const { rows: [item] } = await db.query(
    `SELECT ${columns} FROM myllo.attachments
     WHERE workspace_id = $1 AND quote_id = $2 AND id = $3 AND (media_type IS NOT NULL OR upload_state = 'removed')
     ${lock ? "FOR UPDATE" : ""}`,
    [workspace, quote, attachment],
  );
  if (!item) throw new HttpError(404, "not_found");
  return item;
}

async function requireQuote(db, { workspace, quote }, lock = false) {
  const result = await db.query(
    `SELECT id FROM myllo.quotes WHERE workspace_id = $1 AND id = $2 ${lock ? "FOR UPDATE" : ""}`,
    [workspace, quote],
  );
  if (!result.rowCount) throw new HttpError(404, "not_found");
}

async function reserve(db, context, photo) {
  const { workspace, quote, attachment } = context;
  await requireQuote(db, context, true);
  const { rows: [existing] } = await db.query(
    `SELECT ${columns}, quote_id FROM myllo.attachments WHERE workspace_id = $1 AND id = $2`,
    [workspace, attachment],
  );
  if (existing) {
    if (existing.quote_id !== quote || !["pending", "ready"].includes(existing.state)
        || existing.fileName !== photo.fileName || existing.content_sha256 !== photo.sha256) {
      throw new HttpError(409, "attachment_conflict");
    }
    const { quote_id: _quote, ...item } = existing;
    return item;
  }
  const { rows: [{ count }] } = await db.query(`
    SELECT count(*)::int AS count FROM myllo.attachments
    WHERE workspace_id = $1 AND quote_id = $2 AND upload_state <> 'removed'
  `, [workspace, quote]);
  if (count >= maxQuotePhotos) throw new HttpError(409, "photo_limit_reached");
  const { rows: [item] } = await db.query(`
    INSERT INTO myllo.attachments
      (workspace_id, quote_id, id, file_name, media_type, byte_size, content_sha256, upload_state)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending') RETURNING ${columns}
  `, [workspace, quote, attachment, photo.fileName, photo.mediaType, photo.byteSize, photo.sha256]);
  return item;
}

function setState(db, { workspace, quote, attachment }, state) {
  const erase = state === "removed" ? ", file_name = 'Allegato rimosso', media_type = NULL, byte_size = NULL, content_sha256 = NULL" : "";
  return db.query(`
    UPDATE myllo.attachments SET upload_state = $4${erase}
    WHERE workspace_id = $1 AND quote_id = $2 AND id = $3
  `, [workspace, quote, attachment, state]);
}

async function useStorage(operation) {
  try {
    return await operation();
  } catch {
    throw new HttpError(503, "photo_storage_unavailable");
  }
}

export async function attachmentRequest(request, pool, storage, context) {
  const { workspace, actor, quote, attachment } = context;
  const write = request.method !== "GET";
  const scoped = (operation) => asActor(pool, actor, workspace, async (db) => {
    const { role } = await requireWorkspace(db, workspace, write);
    return operation(db, role);
  });

  if (!storage) {
    await scoped((db) => requireQuote(db, context));
    throw new HttpError(503, "photo_storage_unavailable");
  }

  if (!attachment) {
    return scoped(async (db, role) => {
      await requireQuote(db, context);
      const { rows } = await db.query(`
        SELECT ${columns} FROM myllo.attachments
        WHERE workspace_id = $1 AND quote_id = $2 AND media_type IS NOT NULL
          AND upload_state <> 'removed' AND ($3 OR upload_state = 'ready')
        ORDER BY created_at, id
      `, [workspace, quote, role !== "viewer"]);
      return { attachments: rows.map(publicFields) };
    });
  }

  if (request.method === "GET") {
    const item = await scoped((db) => findAttachment(db, context));
    if (item.state !== "ready") throw new HttpError(404, "not_found");
    const bytes = await useStorage(() => storage.get(item.storage_key, item.byteSize));
    if (bytes.length !== item.byteSize || checksum(bytes) !== item.content_sha256) {
      throw new HttpError(503, "photo_storage_unavailable");
    }
    return { bytes, mediaType: item.mediaType, fileName: item.fileName };
  }

  if (request.method === "DELETE") {
    const state = await scoped(async (db) => {
      const item = await findAttachment(db, context, true);
      if (!["deleting", "removed"].includes(item.state)) await setState(db, context, "deleting");
      return item.state;
    });
    if (state !== "removed") {
      await scoped(async (db) => {
        const item = await findAttachment(db, context, true);
        if (item.state !== "deleting") return;
        await useStorage(() => storage.remove(item.storage_key));
        await setState(db, context, "removed");
      });
    }
    return { id: attachment };
  }

  await scoped((db) => requireQuote(db, context));
  if (request.headers["content-type"] !== "application/octet-stream") throw new HttpError(415, "unsupported_media_type");
  const name = originalName(request.headers["x-myllo-file-name"]);
  const bytes = await readBody(request, maxPhotoBytes);
  const type = mediaType(bytes);
  const photo = { fileName: photoName(name, type), mediaType: type, byteSize: bytes.length, sha256: checksum(bytes) };
  const reserved = await scoped((db) => reserve(db, context, photo));
  if (reserved.state === "ready") return { attachment: publicFields(reserved) };

  return scoped(async (db) => {
    const item = await findAttachment(db, context, true);
    if (!["pending", "ready"].includes(item.state)) throw new HttpError(409, "attachment_conflict");
    if (item.state === "pending") {
      await useStorage(() => storage.put(item.storage_key, bytes, item.mediaType));
      await setState(db, context, "ready");
    }
    return { attachment: publicFields({ ...item, state: "ready" }) };
  });
}
