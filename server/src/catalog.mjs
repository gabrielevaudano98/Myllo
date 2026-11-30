import { maxConnectedImport, priceKey, priceUnits } from "../../prototype/src/price-book.ts";
import { hundredths } from "../../prototype/src/pricing.ts";
import { sameClientName } from "../../prototype/src/quote-clients.ts";
import { HttpError } from "./http-error.mjs";

const contactColumns = "id, name, coalesce(email, '') AS email, coalesce(phone, '') AS phone";
const priceColumns = "id, name, category, unit, rate_cents";

function field(value, maxLength, required = false) {
  if (typeof value !== "string" || value.length > maxLength || !value.isWellFormed() || value.includes("\0")
      || (required && !value.trim())) throw new HttpError(400, "invalid_catalog_entry");
  return value.trim();
}

function contactFields(body) {
  return {
    name: field(body?.name, 200, true),
    email: field(body?.email ?? "", 254),
    phone: field(body?.phone ?? "", 60),
  };
}

function priceFields(body) {
  const name = field(body?.name, 200, true);
  const category = field(body?.category, 100, true);
  const unit = body?.unit;
  const rate = typeof body?.rate === "string" ? hundredths(body.rate) : null;
  if (!priceUnits.includes(unit) || rate === null) throw new HttpError(400, "invalid_catalog_entry");
  return { name, category, unit, rate };
}

function formatPrice({ rate_cents: cents, ...entry }) {
  return { ...entry, rate: cents === null ? "" : `${Math.trunc(cents / 100)},${String(cents % 100).padStart(2, "0")}` };
}

// Serialize catalog changes for the activity so the import and duplicate checks use the latest rows.
function lockCatalog(db, workspace, scope) {
  return db.query("SELECT pg_advisory_xact_lock(hashtext($1), $2)", [workspace, scope]);
}

export async function listContacts(db, workspace) {
  const { rows } = await db.query(
    `SELECT ${contactColumns} FROM myllo.contacts WHERE workspace_id = $1 ORDER BY name, id`, [workspace],
  );
  return { contacts: rows };
}

export async function createContact(db, workspace, body) {
  const fields = contactFields(body);
  await lockCatalog(db, workspace, 9581);
  const { contacts } = await listContacts(db, workspace);
  const existing = contacts.find(({ name }) => sameClientName(fields.name, name));
  if (existing) return { contact: existing };
  const { rows: [contact] } = await db.query(`
    INSERT INTO myllo.contacts (workspace_id, name, email, phone)
    VALUES ($1, $2, nullif($3, ''), nullif($4, '')) RETURNING ${contactColumns}
  `, [workspace, fields.name, fields.email, fields.phone]);
  return { contact };
}

export async function updateContact(db, workspace, id, body) {
  const fields = contactFields(body);
  const expected = contactFields(body?.expected);
  await lockCatalog(db, workspace, 9581);
  const { contacts } = await listContacts(db, workspace);
  const current = contacts.find((contact) => contact.id === id);
  if (!current) throw new HttpError(404, "not_found");
  if (matches(current, fields)) return { contact: current };
  if (!matches(contactFields(current), expected) || contacts.some((entry) => entry.id !== id && sameClientName(entry.name, fields.name))) {
    throw new HttpError(409, "catalog_conflict");
  }
  const { rows: [contact] } = await db.query(`
    UPDATE myllo.contacts SET name = $3, email = nullif($4, ''), phone = nullif($5, '')
    WHERE workspace_id = $1 AND id = $2 RETURNING ${contactColumns}
  `, [workspace, id, fields.name, fields.email, fields.phone]);
  if (!contact) throw new HttpError(404, "not_found");
  return { contact };
}

function matches(entry, fields) {
  return Object.entries(fields).every(([key, value]) => entry[key] === value);
}

async function priceRows(db, workspace) {
  const { rows } = await db.query(
    `SELECT ${priceColumns} FROM myllo.price_entries WHERE workspace_id = $1 ORDER BY name, id`, [workspace],
  );
  return rows;
}

export async function listPrices(db, workspace) {
  return { entries: (await priceRows(db, workspace)).map(formatPrice) };
}

export async function savePrice(db, workspace, id, body) {
  const { rate, ...fields } = priceFields(body?.entry);
  const samePrice = (row) => row.rate_cents === rate && matches(row, fields);
  await lockCatalog(db, workspace, 9582);
  const { rows: [current] } = await db.query(
    `SELECT ${priceColumns} FROM myllo.price_entries WHERE workspace_id = $1 AND id = $2`, [workspace, id],
  );
  if (current && samePrice(current)) return { entry: formatPrice(current) };
  const expected = body?.expected;
  if (expected !== null && !current) throw new HttpError(404, "not_found");
  if (current && !matches(expected ?? {}, formatPrice(current))) {
    throw new HttpError(409, "catalog_conflict");
  }

  const query = current ? `
    UPDATE myllo.price_entries SET name = $3, category = $4, unit = $5, rate_cents = $6
    WHERE workspace_id = $1 AND id = $2 RETURNING ${priceColumns}
  ` : `
    INSERT INTO myllo.price_entries (workspace_id, id, name, category, unit, rate_cents)
    VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${priceColumns}
  `;
  const { rows: [entry] } = await db.query(query, [workspace, id, fields.name, fields.category, fields.unit, rate]);
  if (!entry) throw new HttpError(404, "not_found");
  return { entry: formatPrice(entry) };
}

export async function importPrices(db, workspace, body) {
  if (!Array.isArray(body?.entries) || body.entries.length > maxConnectedImport) {
    throw new HttpError(400, "invalid_price_import");
  }
  const proposed = body.entries.map(priceFields);
  await lockCatalog(db, workspace, 9582);
  const saved = new Map();
  for (const entry of await priceRows(db, workspace)) {
    const key = priceKey(entry);
    if (!saved.has(key) || entry.rate_cents !== null) saved.set(key, entry);
  }

  const fill = [];
  const add = [];
  for (const entry of proposed) {
    const key = priceKey(entry);
    const current = saved.get(key);
    if (!current) add.push(entry);
    else if (current.rate_cents === null) fill.push({ id: current.id, rate: entry.rate });
    saved.set(key, { rate_cents: entry.rate });
  }
  const filled = await db.query(`
    UPDATE myllo.price_entries AS target SET rate_cents = data.rate
    FROM jsonb_to_recordset($2::jsonb) AS data(id uuid, rate integer)
    WHERE target.workspace_id = $1 AND target.id = data.id AND target.rate_cents IS NULL
  `, [workspace, JSON.stringify(fill)]);
  const added = await db.query(`
    INSERT INTO myllo.price_entries (workspace_id, name, category, unit, rate_cents)
    SELECT $1::uuid, name, category, unit, rate FROM jsonb_to_recordset($2::jsonb)
    AS data(name text, category text, unit text, rate integer)
  `, [workspace, JSON.stringify(add)]);
  return { count: filled.rowCount + added.rowCount, ...await listPrices(db, workspace) };
}
