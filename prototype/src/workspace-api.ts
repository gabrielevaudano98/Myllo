import type { Quote, QuoteKind } from "./quote";
import type { QuoteClient } from "./quote-clients";
import type { PriceEntry } from "./price-book";

export type Workspace = { id: string; name: string; role: "owner" | "editor" | "viewer" };
export type BusinessProfile = { id: string; name: string; email: string; phone: string; address: string; taxNumber: string; version: number };
export type BusinessLogo = { version: number; present: boolean; cleanupPending: boolean; available: boolean };
type QuoteSummary = { id: string; title: string; kind: QuoteKind; client: string; site: string; contactId: string | null };
type QuoteLinks = { contactId: string | null; siteId: string | null; dealId: string | null };
export type WorkspaceQuote = QuoteLinks & { id: string; version: number; draft: Quote; resumeAt: string | null };
export type QuotePage = { quotes: QuoteSummary[]; nextCursor: string | null };
export type PhotoAttachment = {
  id: string;
  fileName: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/heic";
  byteSize: number;
  state: "pending" | "ready" | "deleting";
};

export class ApiError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super(`Myllo API (${status})`);
  }
}

export function workspaceApi(getToken: () => Promise<string>) {
  async function send(path: string, init?: RequestInit, timeout = 15_000) {
    const token = await getToken();
    const response = await fetch(path, {
      ...init,
      headers: { ...init?.headers, Authorization: `Bearer ${token}` },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => undefined);
      throw new ApiError(response.status, typeof body?.error === "string" ? body.error : undefined);
    }
    return response;
  }

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    return (await send(path, init)).json();
  }

  const workspacePath = (workspace: string) => `/api/workspaces/${encodeURIComponent(workspace)}`;
  const logoPath = (workspace: string) => workspacePath(workspace) + "/profile/logo";
  const listPath = (workspace: string) => workspacePath(workspace) + "/quotes";
  const quotePath = (workspace: string, id: string) => `${listPath(workspace)}/${encodeURIComponent(id)}`;
  const photoPath = (workspace: string, quote: string, id?: string) => (
    `${quotePath(workspace, quote)}/attachments${id ? `/${encodeURIComponent(id)}` : ""}`
  );
  const catalogWrite = (method: "POST" | "PUT", value: object, signal: AbortSignal) => ({
    method, signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(value),
  });

  return {
    async workspaces(signal: AbortSignal) {
      return (await request<{ workspaces: Workspace[] }>("/api/workspaces", { signal })).workspaces;
    },
    async createWorkspace(name: string, signal: AbortSignal) {
      return (await request<{ workspace: Workspace }>("/api/workspaces", catalogWrite("POST", { name }, signal))).workspace;
    },
    async businessProfile(workspace: string, signal: AbortSignal) {
      return (await request<{ profile: BusinessProfile }>(workspacePath(workspace) + "/profile", { signal })).profile;
    },
    async updateBusinessProfile(workspace: string, profile: BusinessProfile, signal: AbortSignal) {
      const { name, email, phone, address, taxNumber, version } = profile;
      return (await request<{ profile: BusinessProfile }>(workspacePath(workspace) + "/profile",
        catalogWrite("PUT", { name, email, phone, address, taxNumber, expectedVersion: version }, signal))).profile;
    },
    async businessLogo(workspace: string, signal: AbortSignal) {
      return (await request<{ logo: BusinessLogo }>(logoPath(workspace), { signal })).logo;
    },
    async businessLogoContent(workspace: string, signal: AbortSignal) {
      return (await send(logoPath(workspace) + "/content", { signal })).blob();
    },
    async saveBusinessLogo(workspace: string, version: number, signal: AbortSignal, file?: File) {
      const response = await send(logoPath(workspace), {
        method: file ? "PUT" : "DELETE", signal, body: file,
        headers: { "X-Myllo-Logo-Version": String(version), ...(file && { "Content-Type": "application/octet-stream" }) },
      }, 30_000);
      return ((await response.json()) as { logo: BusinessLogo }).logo;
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
    async attachments(workspace: string, quote: string, signal: AbortSignal) {
      return (await request<{ attachments: PhotoAttachment[] }>(photoPath(workspace, quote), { signal })).attachments;
    },
    async attach(workspace: string, quote: string, id: string, file: File, signal: AbortSignal) {
      const result = await send(photoPath(workspace, quote, id), {
        method: "PUT", signal, body: file,
        headers: { "Content-Type": "application/octet-stream", "X-Myllo-File-Name": encodeURIComponent(file.name) },
      }, 30_000);
      return ((await result.json()) as { attachment: PhotoAttachment }).attachment;
    },
    async photo(workspace: string, quote: string, id: string, signal: AbortSignal) {
      return (await send(photoPath(workspace, quote, id), { signal })).blob();
    },
    async removePhoto(workspace: string, quote: string, id: string, signal: AbortSignal) {
      await request<{ id: string }>(photoPath(workspace, quote, id), { method: "DELETE", signal });
    },
  };
}

export type WorkspaceApi = ReturnType<typeof workspaceApi>;
