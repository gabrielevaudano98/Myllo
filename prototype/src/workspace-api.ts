import type { Quote, QuoteKind } from "./quote";
import type { QuoteClient } from "./quote-clients";
import type { PriceEntry } from "./price-book";

export type Workspace = { id: string; name: string; role: "owner" | "editor" | "viewer" };
type QuoteSummary = { id: string; title: string; kind: QuoteKind; client: string; site: string; contactId: string | null };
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

  const workspacePath = (workspace: string) => `/api/workspaces/${encodeURIComponent(workspace)}`;
  const listPath = (workspace: string) => workspacePath(workspace) + "/quotes";
  const quotePath = (workspace: string, id: string) => `${listPath(workspace)}/${encodeURIComponent(id)}`;
  const catalogWrite = (method: "POST" | "PUT", value: object, signal: AbortSignal) => ({
    method, signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(value),
  });

  return {
    async workspaces(signal: AbortSignal) {
      return (await request<{ workspaces: Workspace[] }>("/api/workspaces", { signal })).workspaces;
    },
    page(workspace: string, after: string | null, signal: AbortSignal, contactId?: string) {
      const query = new URLSearchParams();
      if (after) query.set("after", after);
      if (contactId) query.set("contactId", contactId);
      return request<QuotePage>(listPath(workspace) + (query.size ? `?${query}` : ""), { signal });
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
    async contacts(workspace: string, signal: AbortSignal) {
      return (await request<{ contacts: QuoteClient[] }>(workspacePath(workspace) + "/contacts", { signal })).contacts;
    },
    async addContact(workspace: string, name: string, signal: AbortSignal) {
      return (await request<{ contact: QuoteClient }>(workspacePath(workspace) + "/contacts",
        catalogWrite("POST", { name }, signal))).contact;
    },
    async updateContact(workspace: string, contact: QuoteClient, expected: QuoteClient, signal: AbortSignal) {
      return (await request<{ contact: QuoteClient }>(`${workspacePath(workspace)}/contacts/${encodeURIComponent(contact.id)}`,
        catalogWrite("PUT", { ...contact, expected }, signal))).contact;
    },
    async prices(workspace: string, signal: AbortSignal) {
      return (await request<{ entries: PriceEntry[] }>(workspacePath(workspace) + "/price-entries", { signal })).entries;
    },
    async savePrice(workspace: string, entry: PriceEntry, expected: PriceEntry | null, signal: AbortSignal) {
      return (await request<{ entry: PriceEntry }>(`${workspacePath(workspace)}/price-entries/${encodeURIComponent(entry.id)}`,
        catalogWrite("PUT", { entry, expected }, signal))).entry;
    },
    importPrices(workspace: string, entries: Omit<PriceEntry, "id">[], signal: AbortSignal) {
      return request<{ entries: PriceEntry[]; count: number }>(workspacePath(workspace) + "/price-entries/import",
        catalogWrite("POST", { entries }, signal));
    },
  };
}

export type WorkspaceApi = ReturnType<typeof workspaceApi>;
