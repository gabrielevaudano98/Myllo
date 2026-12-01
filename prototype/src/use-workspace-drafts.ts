import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isQuoteDraft, type Draft } from "./quote-drafts";
import type { Quote } from "./quote";
import { ApiError, type QuotePage, type Workspace, type WorkspaceApi, type WorkspaceQuote } from "./workspace-api";

export type StorageStatus = "saved" | "saving" | "offline" | "unavailable" | "conflict";
export type ConnectedDrafts = { api: WorkspaceApi; workspace: Workspace; initial: QuotePage };

function summarize(page: QuotePage): Draft[] {
  return page.quotes.map(({ id, title, client, kind, site, contactId }) => ({
    id,
    quote: { title, kind, client, site, clientId: contactId ?? undefined, rooms: [], notes: "", includes: "", excludes: "", amount: "" },
  }));
}

function toDraft(row: WorkspaceQuote): Draft {
  if (!isQuoteDraft(row.draft)) throw new Error("Invalid quote response");
  return { id: row.id, quote: row.draft, resumeAt: row.resumeAt ?? undefined };
}

export function useWorkspaceDrafts(connected?: ConnectedDrafts) {
  const [drafts, setDrafts] = useState(() => connected ? summarize(connected.initial) : []);
  const [cursor, setCursor] = useState(connected?.initial.nextCursor ?? null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [status, setStatus] = useState<StorageStatus>("saved");
  const rows = useRef(new Map<string, WorkspaceQuote>());
  const pending = useRef(new Map<string, WorkspaceQuote>());
  const conflict = useRef<string>(undefined);
  const busy = useRef(false);
  const retryAfterSave = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scope = useRef(new AbortController());
  const flushAfterReconnect = useEffectEvent(() => {
    if (conflict.current || !pending.current.size) return;
    if (busy.current) retryAfterSave.current = true;
    else void flush();
  });

  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    scope.current = controller;
    const protect = (event: BeforeUnloadEvent) => {
      if (!pending.current.size) return;
      event.preventDefault();
      event.returnValue = true;
    };
    const reconnect = () => flushAfterReconnect();
    window.addEventListener("beforeunload", protect);
    window.addEventListener("online", reconnect);
    return () => {
      clearTimeout(timer.current);
      controller.abort();
      window.removeEventListener("beforeunload", protect);
      window.removeEventListener("online", reconnect);
    };
  }, [connected]);

  function remember(row: WorkspaceQuote, newest = false) {
    const draft = toDraft(row);
    rows.current.set(row.id, row);
    setDrafts((current) => newest || !current.some(({ id }) => id === row.id)
      ? [draft, ...current.filter(({ id }) => id !== row.id)]
      : current.map((item) => item.id === row.id ? draft : item));
  }

  async function flush() {
    if (!connected || busy.current || conflict.current || !pending.current.size) return;
    clearTimeout(timer.current);
    if (!navigator.onLine) {
      setStatus("offline");
      return;
    }
    const signal = scope.current.signal;
    busy.current = true;
    setStatus("saving");
    try {
      for (const [id, sent] of pending.current) {
        let saved: WorkspaceQuote;
        try {
          saved = await connected.api.save(connected.workspace.id, sent, signal);
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) conflict.current = id;
          throw error;
        }
        if (signal.aborted) return;
        const latest = pending.current.get(id);
        if (latest === sent) {
          remember(saved);
          pending.current.delete(id);
        } else if (latest) {
          const next = { ...latest, version: saved.version };
          rows.current.set(id, next);
          // Revisit this draft if changes arrived while the previous version was in flight.
          pending.current.delete(id);
          pending.current.set(id, next);
        }
      }
      setStatus("saved");
    } catch {
      if (!signal.aborted) setStatus(conflict.current ? "conflict" : navigator.onLine ? "unavailable" : "offline");
    } finally {
      busy.current = false;
      if (retryAfterSave.current) {
        retryAfterSave.current = false;
        if (!signal.aborted) void flush();
      }
    }
  }

  function queue(row: WorkspaceQuote) {
    remember(row, row.version === 0);
    pending.current.set(row.id, row);
    if (conflict.current) return;
    clearTimeout(timer.current);
    if (!navigator.onLine) {
      setStatus("offline");
      return;
    }
    setStatus("saving");
    timer.current = setTimeout(() => { void flush(); }, 420);
  }

  function create(quote: Quote) {
    const row = {
      id: crypto.randomUUID(), draft: quote, version: 0, resumeAt: null,
      contactId: null, siteId: null, dealId: null,
    };
    queue(row);
    return row.id;
  }

  function update(id: string, edit: (quote: Quote) => Partial<Quote>, resumeAt?: string) {
    const row = rows.current.get(id);
    if (!row || connected?.workspace.role === "viewer") return;
    const patch = edit(row.draft);
    const contactId = "clientId" in patch ? patch.clientId ?? null : row.contactId;
    const retainLinks = contactId === row.contactId;
    queue({
      ...row, contactId, siteId: retainLinks ? row.siteId : null, dealId: retainLinks ? row.dealId : null,
      draft: { ...row.draft, ...patch }, resumeAt: resumeAt ?? row.resumeAt,
    });
  }

  async function open(id: string) {
    if (!connected || pending.current.has(id)) return;
    const signal = scope.current.signal;
    const row = await connected.api.open(connected.workspace.id, id, signal);
    signal.throwIfAborted();
    if (!pending.current.has(id)) remember(row);
  }

  async function loadMore() {
    if (!connected || !cursor || loadingMore) return;
    const signal = scope.current.signal;
    setLoadingMore(true);
    setListFailed(false);
    try {
      const page = await connected.api.page(connected.workspace.id, cursor, signal);
      if (signal.aborted) return;
      setDrafts((current) => {
        const ids = new Set(current.map(({ id }) => id));
        return [...current, ...summarize(page).filter(({ id }) => !ids.has(id))];
      });
      setCursor(page.nextCursor);
    } catch {
      if (!signal.aborted) setListFailed(true);
    } finally {
      if (!signal.aborted) setLoadingMore(false);
    }
  }

  async function copyConflict() {
    const id = conflict.current;
    if (!connected || !id || busy.current) return;
    const signal = scope.current.signal;
    busy.current = true;
    try {
      const fresh = await connected.api.open(connected.workspace.id, id, signal);
      signal.throwIfAborted();
      const changed = pending.current.get(id);
      if (!changed) return;
      remember(fresh);
      pending.current.delete(id);
      conflict.current = undefined;
      const copy = { ...changed, id: crypto.randomUUID(), version: 0 };
      queue(copy);
      return { id: copy.id, original: id };
    } finally {
      busy.current = false;
    }
  }

  return {
    drafts, status, cursor, loadingMore, listFailed, create, update, open, loadMore, copyConflict, flush,
    hasPending: () => pending.current.size > 0,
    isPersisted: (id: string) => (rows.current.get(id)?.version ?? 0) > 0,
    resumeAt: (id: string) => rows.current.get(id)?.resumeAt ?? undefined,
  };
}
