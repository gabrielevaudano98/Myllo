import { isQuoteDraft } from "../../prototype/src/quote-drafts.ts";
import { HttpError } from "./http-error.mjs";

const quoteColumns = `
  id, draft_version AS version, title, kind, contact_id AS "contactId",
  site_id AS "siteId", deal_id AS "dealId", created_at AS "createdAt"`;
const draftColumns = `${quoteColumns}, draft_payload - 'resumeAt' AS draft, draft_payload ->> 'resumeAt' AS "resumeAt"`;
const pageSize = 50;

export function isUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export async function listQuotes(db, workspace, after, contactId) {
  if (after !== null && !isUuid(after)) throw new HttpError(400, "invalid_cursor");
  if (contactId !== null && !isUuid(contactId)) throw new HttpError(400, "invalid_reference");
  const { rows } = await db.query(`
    SELECT ${quoteColumns}, coalesce(draft_payload ->> 'client', '') AS client,
           coalesce(draft_payload ->> 'site', '') AS site
    FROM myllo.quotes
    WHERE workspace_id = $1 AND ($4::uuid IS NULL OR contact_id = $4)
      AND ($2::uuid IS NULL OR (created_at, id) < (
        SELECT created_at, id FROM myllo.quotes WHERE workspace_id = $1 AND id = $2
          AND ($4::uuid IS NULL OR contact_id = $4)
      ))
    ORDER BY created_at DESC, id DESC
    LIMIT $3
  `, [workspace, after, pageSize + 1, contactId]);
  const quotes = rows.slice(0, pageSize);
  return { quotes, nextCursor: rows.length > pageSize ? quotes.at(-1).id : null };
}

export async function getQuote(db, workspace, id) {
  const { rows: [quote] } = await db.query(
    `SELECT ${draftColumns} FROM myllo.quotes WHERE workspace_id = $1 AND id = $2`,
    [workspace, id],
  );
  if (!quote) throw new HttpError(404, "not_found");
  return quote;
}

export async function saveQuote(db, workspace, id, body) {
  const { expectedVersion, draft, resumeAt = null, contactId = null, siteId = null, dealId = null } = body ?? {};
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0 || expectedVersion >= 2_147_483_647
      || !isQuoteDraft(draft) || (resumeAt !== null && (typeof resumeAt !== "string" || resumeAt.length > 120))) {
    throw new HttpError(400, "invalid_draft");
  }
  if ([contactId, siteId, dealId].some((value) => value !== null && !isUuid(value))
      || ((siteId || dealId) && !contactId)) {
    throw new HttpError(400, "invalid_reference");
  }

  // Keep the existing editor shape and align its selected client with the foreign key.
  const payload = JSON.stringify({ ...draft, clientId: contactId?.toLowerCase(), resumeAt: resumeAt ?? undefined });
  const fields = [contactId, siteId, dealId, draft.title, draft.kind, payload];
  let result;
  try {
    if (expectedVersion === 0) {
      result = await db.query(`
        INSERT INTO myllo.quotes (workspace_id, id, contact_id, site_id, deal_id, title, kind, draft_payload)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (workspace_id, id) DO NOTHING
        RETURNING ${draftColumns}
      `, [workspace, id, ...fields]);
    } else {
      result = await db.query(`
        UPDATE myllo.quotes
        SET contact_id = $4, site_id = $5, deal_id = $6, title = $7, kind = $8, draft_payload = $9,
            draft_version = draft_version + 1
        WHERE workspace_id = $1 AND id = $2 AND draft_version = $3
        RETURNING ${draftColumns}
      `, [workspace, id, expectedVersion, ...fields]);
    }
  } catch (error) {
    if (error.code === "23503") throw new HttpError(400, "invalid_reference");
    if (["22P02", "22P05", "22021"].includes(error.code)) throw new HttpError(400, "invalid_draft");
    throw error;
  }

  const [quote] = result.rows;
  if (quote) return { quote, created: expectedVersion === 0 };
  // A missing row is different from an existing, newer copy.
  await getQuote(db, workspace, id);
  throw new HttpError(409, "version_conflict");
}
