import { createServer } from "node:http";
import { asActor, requireWorkspace } from "./database.mjs";
import { createContact, importPrices, listContacts, listPrices, savePrice, updateContact } from "./catalog.mjs";
import { HttpError } from "./http-error.mjs";
import { readBody } from "./request-body.mjs";
import { attachmentRequest } from "./attachments.mjs";
import { getQuote, isUuid, listQuotes, saveQuote } from "./quotes.mjs";
import { businessProfile, createWorkspace, listWorkspaces, updateBusinessProfile } from "./workspaces.mjs";
import { workspaceLogoRequest } from "./workspace-logo.mjs";

const maxJsonBytes = 256 * 1024;

function reply(response, status, body, extraHeaders = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  response.end(JSON.stringify(body));
}

function allowedMethod(response, method, ...allowed) {
  if (allowed.includes(method)) return true;
  reply(response, 405, { error: "method_not_allowed" }, { Allow: allowed.join(", ") });
  return false;
}

async function readJson(request) {
  const mediaType = request.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") throw new HttpError(415, "unsupported_media_type");
  const bytes = await readBody(request, maxJsonBytes);
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json");
  }
}

function catalogRoute(resource, id) {
  if (resource === "contacts") return id ? { PUT: updateContact } : { GET: listContacts, POST: createContact };
  if (id === "import") return { POST: importPrices };
  return id ? { PUT: savePrice } : { GET: listPrices };
}

export function createApi({ pool, verifyToken, attachmentStore, logError = console.error }) {
  return createServer({ maxHeaderSize: 8192, requestTimeout: 15_000, headersTimeout: 8_000 }, async (request, response) => {
    try {
      const { pathname, searchParams } = new URL(request.url, "http://localhost");
      if (pathname === "/api/workspaces") {
        if (!allowedMethod(response, request.method, "GET", "POST")) return;
        const create = request.method === "POST";
        const actor = await verifyToken(request.headers.authorization, { verifiedEmail: create });
        const input = create ? await readJson(request) : undefined;
        const result = await asActor(pool, actor, null, (db) => create ? createWorkspace(db, input) : listWorkspaces(db));
        reply(response, create ? 201 : 200, result);
        return;
      }

      const business = /^\/api\/workspaces\/([^/]+)\/profile$/.exec(pathname);
      if (business) {
        if (!allowedMethod(response, request.method, "GET", "PUT")) return;
        const actor = await verifyToken(request.headers.authorization);
        const workspace = business[1].toLowerCase();
        if (!isUuid(workspace)) throw new HttpError(400, "invalid_id");
        const write = request.method === "PUT";
        const input = write ? await readJson(request) : undefined;
        const result = await asActor(pool, actor, workspace, async (db) => {
          const membership = await requireWorkspace(db, workspace, false);
          if (!write) return businessProfile(db, workspace);
          if (membership.role !== "owner") throw new HttpError(403, "owner_required");
          return updateBusinessProfile(db, workspace, input);
        });
        reply(response, 200, result);
        return;
      }

      const logo = /^\/api\/workspaces\/([^/]+)\/profile\/logo(\/content)?$/.exec(pathname);
      if (logo) {
        const content = Boolean(logo[2]);
        if (!allowedMethod(response, request.method, ...(content ? ["GET"] : ["GET", "PUT", "DELETE"]))) return;
        const actor = await verifyToken(request.headers.authorization);
        const workspace = logo[1].toLowerCase();
        if (!isUuid(workspace)) throw new HttpError(400, "invalid_id");
        const result = await workspaceLogoRequest(request, pool, attachmentStore, { actor, workspace, content });
        if (result.bytes) {
          response.writeHead(200, {
            "Content-Type": result.mediaType, "Content-Length": result.bytes.length,
            "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
          });
          response.end(result.bytes);
        } else {
          reply(response, 200, result);
        }
        return;
      }

      const photos = /^\/api\/workspaces\/([^/]+)\/quotes\/([^/]+)\/attachments(?:\/([^/]+))?$/.exec(pathname);
      if (photos) {
        const [, workspace, quote, attachment] = photos.map((value) => value?.toLowerCase());
        if (!allowedMethod(response, request.method, ...(attachment ? ["GET", "PUT", "DELETE"] : ["GET"]))) return;
        const actor = await verifyToken(request.headers.authorization);
        if (!isUuid(workspace) || !isUuid(quote) || (attachment && !isUuid(attachment))) throw new HttpError(400, "invalid_id");
        const result = await attachmentRequest(request, pool, attachmentStore, { actor, workspace, quote, attachment });
        if (result.bytes) {
          const fileName = encodeURIComponent(result.fileName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
          response.writeHead(200, {
            "Content-Type": result.mediaType, "Content-Length": result.bytes.length,
            "Content-Disposition": `attachment; filename*=UTF-8''${fileName}`,
            "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
          });
          response.end(result.bytes);
        } else {
          reply(response, 200, result);
        }
        return;
      }

      const route = /^\/api\/workspaces\/([^/]+)\/(quotes|contacts|price-entries)(?:\/([^/]+))?$/.exec(pathname);
      if (!route) throw new HttpError(404, "not_found");
      const [, rawWorkspace, resource, rawId] = route;
      const id = rawId?.toLowerCase();
      const workspace = rawWorkspace.toLowerCase();
      const catalog = resource === "quotes" ? null : catalogRoute(resource, id);
      const methods = catalog ? Object.keys(catalog) : id ? ["GET", "PUT"] : ["GET"];
      if (!allowedMethod(response, request.method, ...methods)) return;
      const actor = await verifyToken(request.headers.authorization);
      const priceImport = resource === "price-entries" && id === "import";
      if (!isUuid(workspace) || (id && !priceImport && !isUuid(id))) throw new HttpError(400, "invalid_id");

      const write = request.method !== "GET";
      const input = write ? await readJson(request) : undefined;
      const result = await asActor(pool, actor, workspace, async (db) => {
        await requireWorkspace(db, workspace, write);
        if (catalog) {
          const handler = catalog[request.method];
          return id && !priceImport ? handler(db, workspace, id, input) : handler(db, workspace, input);
        }
        if (write) return saveQuote(db, workspace, id, input);
        if (id) return { quote: await getQuote(db, workspace, id) };
        return listQuotes(db, workspace, searchParams.get("after"), searchParams.get("contactId"));
      });
      if (write && !catalog) reply(response, result.created ? 201 : 200, { quote: result.quote });
      else reply(response, 200, result);
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof HttpError) {
        reply(response, error.status, { error: error.code }, error.status === 401 ? { "WWW-Authenticate": "Bearer" } : {});
      } else {
        logError("Myllo API request failed", /^[0-9A-Z_]+$/.test(error?.code ?? "") ? error.code : "UNKNOWN");
        reply(response, 500, { error: "server_error" });
      }
    } finally {
      if (!request.destroyed) request.resume();
    }
  });
}
