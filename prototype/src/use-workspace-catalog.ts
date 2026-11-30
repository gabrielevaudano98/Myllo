import { useCallback, useEffect, useRef, useState } from "react";
import type { PriceEntry } from "./price-book";
import type { QuoteClient } from "./quote-clients";
import { ApiError } from "./workspace-api";
import type { ConnectedDrafts } from "./use-workspace-drafts";

type Catalog = "contacts" | "prices";
type CatalogStatus = "loading" | "ready" | "unavailable";

function upsert<T extends { id: string }>(entries: T[], changed: T) {
  return entries.some(({ id }) => id === changed.id)
    ? entries.map((entry) => entry.id === changed.id ? changed : entry)
    : [...entries, changed];
}

export function useWorkspaceCatalog(connected?: ConnectedDrafts) {
  const [contacts, setContacts] = useState<QuoteClient[]>([]);
  const [prices, setPrices] = useState<PriceEntry[]>([]);
  const [status, setStatus] = useState<Record<Catalog, CatalogStatus>>({ contacts: "loading", prices: "loading" });
  const scope = useRef(new AbortController());
  const pending = useRef(Promise.resolve());

  const reload = useCallback(async (resource: Catalog) => {
    if (!connected) return;
    const { api, workspace } = connected;
    const signal = scope.current.signal;
    setStatus((current) => ({ ...current, [resource]: "loading" }));
    try {
      if (resource === "contacts") {
        const result = await api.contacts(workspace.id, signal);
        if (!signal.aborted) setContacts(result);
      } else {
        const result = await api.prices(workspace.id, signal);
        if (!signal.aborted) setPrices(result);
      }
      if (!signal.aborted) setStatus((current) => ({ ...current, [resource]: "ready" }));
    } catch {
      if (!signal.aborted) setStatus((current) => ({ ...current, [resource]: "unavailable" }));
    }
  }, [connected]);

  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    scope.current = controller;
    void reload("contacts");
    void reload("prices");
    return () => controller.abort();
  }, [connected, reload]);

  function write<T>(resource: Catalog, run: (session: ConnectedDrafts, signal: AbortSignal) => Promise<T>) {
    if (!connected || connected.workspace.role === "viewer") return Promise.reject(new ApiError(403));
    const signal = scope.current.signal;
    const result = pending.current.then(async () => {
      signal.throwIfAborted();
      try {
        return await run(connected, signal);
      } catch (error) {
        if (!signal.aborted && error instanceof ApiError && error.status === 409) await reload(resource);
        throw error;
      }
    });
    pending.current = result.then(() => undefined, () => undefined);
    return result;
  }

  return {
    contacts, prices, status, reload,
    addContact: (name: string) => write("contacts", async ({ api, workspace }, signal) => {
      const contact = await api.addContact(workspace.id, name, signal);
      signal.throwIfAborted();
      setContacts((current) => upsert(current, contact));
      return contact;
    }),
    updateContact: (contact: QuoteClient, expected: QuoteClient) => write("contacts", async ({ api, workspace }, signal) => {
      const saved = await api.updateContact(workspace.id, contact, expected, signal);
      signal.throwIfAborted();
      setContacts((current) => upsert(current, saved));
      return saved;
    }),
    savePrice: (entry: PriceEntry, expected: PriceEntry | null) => write("prices", async ({ api, workspace }, signal) => {
      const saved = await api.savePrice(workspace.id, entry, expected, signal);
      signal.throwIfAborted();
      setPrices((current) => upsert(current, saved));
    }),
    importPrices: (entries: Omit<PriceEntry, "id">[]) => write("prices", async ({ api, workspace }, signal) => {
      const result = await api.importPrices(workspace.id, entries, signal);
      signal.throwIfAborted();
      setPrices(result.entries);
      return result.count;
    }),
  };
}
