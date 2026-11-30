import { createServer } from "node:http";
import { asActor, requireWorkspace } from "./database.mjs";
import { HttpError } from "./http-error.mjs";
import { getQuote, isUuid, listQuotes, saveQuote } from "./quotes.mjs";

const maxDraftBytes = 256 * 1024;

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

async function readDraft(request) {
  const mediaType = request.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") throw new HttpError(415, "unsupported_media_type");
  if (Number(request.headers["content-length"]) > maxDraftBytes) throw new HttpError(413, "body_too_large");

  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxDraftBytes) throw new HttpError(413, "body_too_large");
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json");
  }
}

export function createApi({ pool, verifyToken, logError = console.error }) {
  return createServer({ maxHeaderSize: 8192, requestTimeout: 15_000, headersTimeout: 8_000 }, async (request, response) => {
    try {
      const { pathname, searchParams } = new URL(request.url, "http://localhost");
      if (pathname === "/api/workspaces") {
        if (!allowedMethod(response, request.method, "GET")) return;
        const actor = await verifyToken(request.headers.authorization);
        const workspaces = await asActor(pool, actor, null, async (db) => {
          const { rows } = await db.query(`
            SELECT workspace.id, workspace.name, member.role
            FROM myllo.workspaces AS workspace
            JOIN myllo.workspace_members AS member ON member.workspace_id = workspace.id
            ORDER BY workspace.name, workspace.id
          `);
          return rows;
        });
        reply(response, 200, { workspaces });
        return;
      }

      const route = /^\/api\/workspaces\/([^/]+)\/quotes(?:\/([^/]+))?$/.exec(pathname);
      if (!route) throw new HttpError(404, "not_found");
      const [, workspace, id] = route;
      if (!allowedMethod(response, request.method, ...(id ? ["GET", "PUT"] : ["GET"]))) return;
      const actor = await verifyToken(request.headers.authorization);
      if (!isUuid(workspace) || (id && !isUuid(id))) throw new HttpError(400, "invalid_id");

      const write = request.method === "PUT";
      const input = write ? await readDraft(request) : undefined;
      const result = await asActor(pool, actor, workspace, async (db) => {
        await requireWorkspace(db, workspace, write);
        if (write) return saveQuote(db, workspace, id, input);
        if (id) return { quote: await getQuote(db, workspace, id) };
        return listQuotes(db, workspace, searchParams.get("after"));
      });
      if (write) reply(response, result.created ? 201 : 200, { quote: result.quote });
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
