import type { Quote, QuoteKind } from "./quote";

export type Workspace = { id: string; name: string; role: "owner" | "editor" | "viewer" };
type QuoteSummary = { id: string; title: string; kind: QuoteKind; client: string; site: string };
type QuoteLinks = { contactId: string | null; siteId: string | null; dealId: string | null };
export type WorkspaceQuote = QuoteLinks & { id: string; version: number; draft: Quote; resumeAt: string | null };
export type QuotePage = { quotes: QuoteSummary[]; nextCursor: string | null };

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(`Myllo API (${status})`);
  }
}

export function workspaceApi(getToken: () => Promise<string>) {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const token = await getToken();
    const response = await fetch(path, {
      ...init,
      headers: { ...init?.headers, Authorization: `Bearer ${token}` },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new ApiError(response.status);
    return response.json();
  }

  const listPath = (workspace: string) => `/api/workspaces/${encodeURIComponent(workspace)}/quotes`;
  const quotePath = (workspace: string, id: string) => `${listPath(workspace)}/${encodeURIComponent(id)}`;

  return {
    async workspaces(signal: AbortSignal) {
      return (await request<{ workspaces: Workspace[] }>("/api/workspaces", { signal })).workspaces;
    },
    page(workspace: string, after: string | null, signal: AbortSignal) {
      const query = after ? `?after=${encodeURIComponent(after)}` : "";
      return request<QuotePage>(listPath(workspace) + query, { signal });
    },
    async open(workspace: string, id: string, signal: AbortSignal) {
      return (await request<{ quote: WorkspaceQuote }>(quotePath(workspace, id), { signal })).quote;
    },
    async save(workspace: string, row: WorkspaceQuote, signal: AbortSignal) {
      return (await request<{ quote: WorkspaceQuote }>(quotePath(workspace, row.id), {
        method: "PUT",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: row.version, draft: row.draft, resumeAt: row.resumeAt,
          contactId: row.contactId, siteId: row.siteId, dealId: row.dealId,
        }),
      })).quote;
    },
  };
}

export type WorkspaceApi = ReturnType<typeof workspaceApi>;
