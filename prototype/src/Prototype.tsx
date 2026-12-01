import "@fontsource/work-sans/latin-400.css";
import "@fontsource/work-sans/latin-600.css";
import "@fontsource/newsreader/latin-500.css";
import { createContext, lazy, Suspense, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type SyntheticEvent } from "react";
import { IconArrowLeft, IconChevronRight, IconFileDownload, IconFileText, IconLock, IconPhoto, IconPlus, IconRulerMeasure, IconTag, IconUpload, IconUser } from "@tabler/icons-react";
import { FlowStack, KeyboardInput, KeyboardTextarea, MobileScroll, useFlow, useKeyboard, type FlowControls, type FlowScreen } from "./mobile";
import {
  calculateRoom, calculateWorkItem, formatArea, quoteDocument, roomSurface, workItemFromPrice,
  validateQuote, type PdfFormat, type Quote, type QuoteIssue, type QuoteKind, type Room, type WorkItem,
} from "./quote";
import { draftKey, loadDrafts, newQuote, newRoom, saveDraftChange, type Draft, type DraftChange } from "./quote-drafts";
import { clientKey, loadClients, sameClientName, saveClient, type QuoteClient } from "./quote-clients";
import { loadPriceBook, maxConnectedImport, priceBookKey, priceCategories, priceUnits, savePriceEntry, type PriceCategory, type PriceEntry, type PriceUnit } from "./price-book";
import {
  applyPriceImport, openPriceWorkbook, priceHeaderIndex, priceImportColumns, reviewPriceImport, suggestPriceMapping, validPriceMapping,
  type PriceImportField, type PriceImportMapping, type PriceSheet,
} from "./price-import";
import { formatMoney, hundredths } from "./pricing";
import { revisedInterior } from "../fixtures/quote-cases";
import { useWorkspaceDrafts, type ConnectedDrafts, type StorageStatus } from "./use-workspace-drafts";
import { useWorkspaceCatalog } from "./use-workspace-catalog";
import { ApiError, type PhotoAttachment, type QuotePage } from "./workspace-api";
import { maxPhotoBytes } from "./attachment-limits";

type QuoteState = {
  drafts: Draft[];
  clients: QuoteClient[];
  active: Quote;
  activeId: string;
  attachmentReady: boolean;
  resumeAt?: string;
  storageStatus: StorageStatus;
  online: boolean;
  retryDraftSave: () => void;
  connected?: ConnectedDrafts;
  readOnly: boolean;
  leaveWorkspace?: () => void;
  loadMore?: () => void;
  loadingMore: boolean;
  listFailed: boolean;
  copyConflict: () => Promise<void>;
  priceBook: PriceEntry[];
  catalog?: Pick<ReturnType<typeof useWorkspaceCatalog>, "status" | "reload" | "updateContact">;
  savePrice: (entry: PriceEntry, expected: PriceEntry | null) => Promise<void>;
  importPrices: typeof applyPriceImport;
  addClient: (name: string) => Promise<QuoteClient>;
  create: (kind: QuoteKind) => void;
  createExample: () => void;
  open: (id: string) => Promise<boolean>;
  rememberSection: (section: string) => void;
  update: (changes: Partial<Quote> | ((quote: Quote) => Partial<Quote>)) => void;
};

const QuoteContext = createContext<QuoteState | null>(null);
const QuoteIssueContext = createContext<QuoteIssue | null>(null);

function useQuote() {
  const state = useContext(QuoteContext);
  if (!state) throw new Error("Quote screens must be inside the quote context.");
  return state;
}

function Toolbar({ onBack, announceDraftStatus }: { onBack?: () => void; announceDraftStatus: boolean }) {
  const state = useQuote();
  const { storageStatus, retryDraftSave, copyConflict, connected, readOnly } = state;
  const announce = announceDraftStatus && connected && !readOnly;
  const [copying, setCopying] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  async function copy() {
    setCopying(true);
    setCopyFailed(false);
    try {
      await copyConflict();
    } catch {
      setCopyFailed(true);
    } finally {
      setCopying(false);
    }
  }

  return (
    <div className="myllo-toolbar">
      {onBack && (
        <button className="myllo-back" type="button" aria-label="Indietro" onClick={onBack}>
          <IconArrowLeft size={19} stroke={1.8} aria-hidden="true" />
        </button>
      )}
      <span className="myllo-wordmark">Myllo</span>
      <span className="myllo-visually-hidden" aria-live={announce ? "polite" : "off"} aria-atomic="true">
        {announce ? draftSaveMessage(state) : ""}
      </span>
      {storageStatus === "offline" && (
        <span className="myllo-storage-offline" aria-hidden="true">Bozza da sincronizzare</span>
      )}
      {storageStatus === "unavailable" && (
        <button className="myllo-storage-retry" type="button" onClick={retryDraftSave}>
          <span>Bozza non salvata</span>
          <strong>Riprova</strong>
        </button>
      )}
      {storageStatus === "conflict" && (
        <button className="myllo-storage-retry" type="button" disabled={copying} onClick={() => { void copy(); }}>
          <span>{copyFailed ? "Copia non riuscita" : "Bozza aggiornata altrove"}</span>
          <strong>{copying ? "Attendi…" : "Salva come copia"}</strong>
        </button>
      )}
    </div>
  );
}

function toolbar(flow: FlowControls) {
  return <Toolbar onBack={flow.canGoBack ? flow.pop : undefined} announceDraftStatus={flow.current.id !== "editor"} />;
}

function Screen({ id, className = "", children }: { id: string; className?: string; children: ReactNode }) {
  const { current } = useFlow();
  const inactive = current.id !== id;
  return (
    <MobileScroll className="app-screen myllo-screen">
      <main className={`myllo-main ${className}`} inert={inactive} aria-hidden={inactive || undefined}>
        {children}
      </main>
    </MobileScroll>
  );
}

function draftTitle(quote: Quote) {
  return quote.title.trim() || `Preventivo a ${quote.kind}`;
}

function draftContext(quote: Quote) {
  return [quote.client.trim() || "Cliente da aggiungere", quote.site?.trim(), `A ${quote.kind}`].filter(Boolean).join(" · ");
}

function DraftButton({ draft, ready }: { draft: Draft; ready?: boolean }) {
  const flow = useFlow();
  const { open, connected } = useQuote();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);

  async function openDraft(button: HTMLButtonElement) {
    setOpening(true);
    setError(false);
    try {
      const screen = button.closest("main");
      if (await open(draft.id) && screen?.isConnected && !screen.inert) flow.push(editorScreen);
    } catch {
      setError(true);
    } finally {
      setOpening(false);
    }
  }

  return (
    <button className="myllo-draft" type="button" disabled={opening} onClick={(event) => { void openDraft(event.currentTarget); }}>
      <span className="myllo-icon-tile"><IconFileText size={21} stroke={1.65} aria-hidden="true" /></span>
      <span>
        <strong>{draftTitle(draft.quote)}</strong>
        {error ? <small role="alert">Apertura non riuscita. Riprova.</small> : opening ? <small>Apertura…</small> : ready === undefined ? <small>{connected ? draftContext(draft.quote) : "Riprendi bozza"}</small> : <>
          <small>{draftContext(draft.quote)}</small>
          <span className="myllo-draft-status">{ready ? "Pronta per l’anteprima" : "Da completare"}</span>
        </>}
      </span>
      <IconChevronRight size={18} stroke={1.7} aria-hidden="true" />
    </button>
  );
}

function Start() {
  const flow = useFlow();
  const { create, createExample, drafts, connected, readOnly, leaveWorkspace } = useQuote();
  const showExample = !connected && new URLSearchParams(window.location.search).get("esempio") === "interni";
  const choices = [
    { kind: "misura", label: "A misura", description: "Superfici e prezzi unitari", Icon: IconRulerMeasure },
    { kind: "corpo", label: "A corpo", description: "Un importo per l’intervento", Icon: IconTag },
  ] as const;

  return (
    <Screen id="start" className="myllo-start">
      {connected && <div className="myllo-drafts-heading">
        <strong>{connected.workspace.name}</strong>
        <button className="myllo-quiet-button" type="button" onClick={leaveWorkspace}>Cambia attività</button>
      </div>}
      <div className="myllo-cover"><h1>{readOnly ? "Preventivi" : "Nuovo preventivo"}</h1></div>
      {readOnly && <p>Sola lettura</p>}
      {showExample && (
        <button className="myllo-secondary" type="button" onClick={() => { createExample(); flow.push(editorScreen); }}>
          <IconFileText size={18} stroke={1.8} aria-hidden="true" /> Apri la bozza di esempio
        </button>
      )}
      {!readOnly && <div className="myllo-choices">
        {choices.map(({ kind, label, description, Icon }) => (
          <button
            key={kind}
            className="myllo-choice"
            type="button"
            onClick={() => { create(kind); flow.push(editorScreen); }}
          >
            <span className="myllo-icon-tile"><Icon size={23} stroke={1.65} aria-hidden="true" /></span>
            <span><strong>{label}</strong><small>{description}</small></span>
            <IconChevronRight size={18} stroke={1.7} aria-hidden="true" />
          </button>
        ))}
      </div>}
      <section className="myllo-recent" aria-label="Preventivi salvati">
        <div className="myllo-drafts-heading">
          <h2>Ultima bozza</h2>
          <button className="myllo-quiet-button" type="button" onClick={() => flow.push(homeScreen)}>Tutti i preventivi</button>
        </div>
        {drafts[0] && <DraftButton draft={drafts[0]} />}
        {connected && !drafts.length && <p className="myllo-subtle">Nessuna bozza salvata.</p>}
      </section>
      <PriceBookLink />
      {connected && <button className="myllo-quiet-button" type="button" onClick={() => flow.push(clientsScreen)}>
        <IconUser size={18} stroke={1.7} aria-hidden="true" /> Clienti
      </button>}
    </Screen>
  );
}

function searchText(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("it-IT");
}

const draftFilters = [
  { value: "tutte", label: "Tutte" },
  { value: "incomplete", label: "Da completare" },
  { value: "pronte", label: "Pronte" },
] as const;

function Home() {
  const flow = useFlow();
  const { drafts, connected, readOnly, loadMore, loadingMore, listFailed } = useQuote();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<typeof draftFilters[number]["value"]>("tutte");
  const terms = searchText(query).trim().split(/\s+/).filter(Boolean);
  const results = drafts.flatMap((draft) => {
    const haystack = searchText(`${draftTitle(draft.quote)} ${draft.quote.client} ${draft.quote.site ?? ""}`);
    if (!terms.every((term) => haystack.includes(term))) return [];
    const ready = connected ? undefined : validateQuote(draft.quote) === null;
    return filter === "tutte" || ready === (filter === "pronte") ? [{ draft, ready }] : [];
  });

  return (
    <Screen id="home" className="myllo-inner myllo-drafts">
      <div className="myllo-drafts-heading">
        <h1>Preventivi</h1>
        {!readOnly && <button className="myllo-quiet-button" type="button" onClick={flow.pop}>
          <IconPlus size={18} stroke={1.8} aria-hidden="true" /> Nuovo preventivo
        </button>}
      </div>
      <Field label="Cerca preventivi" value={query} placeholder="Cliente, cantiere o lavoro" onChange={setQuery} />
      {!connected && <div className="myllo-formats myllo-draft-filters" role="group" aria-label="Stato del preventivo">
        {draftFilters.map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
        ))}
      </div>}
      {results.length ? <ul className="myllo-draft-list" aria-label="Bozze recenti">
        {results.map(({ draft, ready }) => <li key={draft.id}><DraftButton draft={draft} ready={ready} /></li>)}
      </ul> : <div className="myllo-draft-empty">
        <p role="status">{terms.length ? (loadMore ? "Nessun risultato nelle bozze caricate." : "Nessuna bozza corrisponde alla ricerca.") : connected ? "Nessuna bozza salvata." : "Nessuna bozza con questo stato."}</p>
        {(!connected || !!terms.length) && <button className="myllo-quiet-button" type="button" onClick={() => { setQuery(""); setFilter("tutte"); }}>
          {terms.length ? "Azzera ricerca e filtri" : "Mostra tutte le bozze"}
        </button>}
      </div>}
      {listFailed && <p className="myllo-error" role="alert">Impossibile caricare le altre bozze.</p>}
      {loadMore && <button type="button" className="myllo-secondary" disabled={loadingMore} onClick={loadMore}>
        {loadingMore ? "Caricamento…" : listFailed ? "Riprova" : "Carica altre bozze"}
      </button>}
    </Screen>
  );
}

function Field({
  label, value, onChange, numeric = false, multiline = false, placeholder, quoteField,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  numeric?: boolean;
  multiline?: boolean;
  placeholder?: string;
  quoteField?: string;
}) {
  const keyboard = useKeyboard();
  const issue = useContext(QuoteIssueContext);
  const fieldId = useId();
  const error = quoteField && issue?.field === quoteField ? issue.message : undefined;
  const validation = {
    "data-quote-field": quoteField,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${fieldId}-error` : undefined,
    "aria-labelledby": error ? `${fieldId}-label` : undefined,
  };
  const blur = (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!event.relatedTarget?.matches("input, textarea")) keyboard.hide();
  };

  return (
    <label className="myllo-field">
      <span id={`${fieldId}-label`}>{label}</span>
      {multiline ? (
        <KeyboardTextarea {...validation} value={value} placeholder={placeholder} rows={3} onBlur={blur} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <KeyboardInput {...validation} value={value} placeholder={placeholder} inputMode={numeric ? "decimal" : "text"} onBlur={blur} onChange={(event) => onChange(event.target.value)} />
      )}
      {error && <span className="myllo-field-error" id={`${fieldId}-error`}>{error}</span>}
    </label>
  );
}

function CatalogStatus({ resource }: { resource: "contacts" | "prices" }) {
  const { catalog } = useQuote();
  const status = catalog?.status[resource];
  if (status === "loading") return <p role="status">Caricamento…</p>;
  if (status !== "unavailable") return null;
  return <div>
    <p className="myllo-error" role="alert">{resource === "contacts" ? "Impossibile caricare i clienti." : "Impossibile caricare il listino."}</p>
    <button className="myllo-quiet-button" type="button" onClick={() => { void catalog?.reload(resource); }}>Riprova</button>
  </div>;
}

function ClientPicker({ directory = false }: { directory?: boolean }) {
  const flow = useFlow();
  const { active, addClient, clients, update, catalog, readOnly } = useQuote();
  const [query, setQuery] = useState(directory ? "" : active.client);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const name = query.trim();
  const normalizedQuery = searchText(name);
  const results = clients.filter((client) => searchText(client.name).includes(normalizedQuery));
  const existing = results.find((client) => sameClientName(client.name, name));
  const ready = !catalog || catalog.status.contacts === "ready";

  function select(client: QuoteClient) {
    if (directory) {
      flow.push(clientDetailsScreen(client));
      return;
    }
    update({ client: client.name, clientId: client.id });
    flow.pop();
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name || saving || !ready || readOnly) return;
    if (existing) {
      select(existing);
      return;
    }

    const screen = event.currentTarget.closest("main");
    setSaving(true);
    setError("");
    try {
      const client = await addClient(name);
      if (screen?.isConnected && !screen.inert) select(client);
    } catch {
      setError("Impossibile salvare il cliente. Riprova.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen id={directory ? "clients" : "client-picker"} className="myllo-inner">
      <h1>{directory ? "Clienti" : "Scegli cliente"}</h1>
      <form className="myllo-compact-form" onSubmit={create}>
        <Field label="Nome o ragione sociale" value={query} onChange={setQuery} />
        <CatalogStatus resource="contacts" />
        {directory && ready && !results.length && <p className="myllo-subtle" role="status">Nessun cliente trovato.</p>}
        {results.length > 0 && (
          <ul className="myllo-draft-list" aria-label="Clienti trovati">
            {results.map((client) => <li key={client.id}>
              <button type="button" className="myllo-draft" disabled={saving} onClick={() => select(client)}>
                <span className="myllo-icon-tile"><IconUser size={21} stroke={1.65} aria-hidden="true" /></span>
                <strong>{client.name}</strong>
                <IconChevronRight size={18} stroke={1.7} aria-hidden="true" />
              </button>
            </li>)}
          </ul>
        )}
        {!existing && !readOnly && <button className="myllo-primary" type="submit" disabled={!name || saving || !ready}>
          <IconPlus size={18} stroke={1.8} aria-hidden="true" /> {saving ? "Salvataggio…" : "Aggiungi cliente"}
        </button>}
        {error && <p className="myllo-error" role="alert">{error}</p>}
      </form>
    </Screen>
  );
}

function ClientDetails({ client: initial }: { client: QuoteClient }) {
  const { clients, drafts, catalog, connected, readOnly } = useQuote();
  const client = clients.find((item) => item.id === initial.id) ?? initial;
  const [editing, setEditing] = useState(false);
  const quotes = drafts.filter((draft) => draft.quote.clientId === client.id);

  return (
    <Screen id="client-details" className="myllo-inner">
      <h1>{client.name}</h1>
      {editing && catalog ? <EditContact client={client} save={catalog.updateContact} close={() => setEditing(false)} /> : <>
        {client.email && <p>{client.email}</p>}
        {client.phone && <p>{client.phone}</p>}
        {catalog && !readOnly && <button className="myllo-quiet-button myllo-project-action" type="button" onClick={() => setEditing(true)}>Modifica cliente</button>}
      </>}
      <h2>Preventivi collegati</h2>
      {connected ? <ClientHistory connected={connected} contactId={client.id} /> : <ul className="myllo-client-quotes">
        {quotes.map(({ id, quote }) => (
          <li key={id}>
            <strong>{draftTitle(quote)}</strong>
            <small>{[quote.site?.trim(), `A ${quote.kind}`].filter(Boolean).join(" · ")}</small>
          </li>
        ))}
      </ul>}
    </Screen>
  );
}

function EditContact({ client, save, close }: {
  client: QuoteClient;
  save: NonNullable<QuoteState["catalog"]>["updateContact"];
  close: () => void;
}) {
  const [expected] = useState(client);
  const [value, setValue] = useState(client);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !value.name.trim()) return;
    setSaving(true);
    setError("");
    try {
      await save(value, expected);
      close();
    } catch (problem) {
      setError(problem instanceof ApiError && problem.status === 409
        ? "Il cliente è cambiato o il nome è già in rubrica. Controlla la scheda e riprova."
        : "Impossibile salvare il cliente. Riprova.");
    } finally {
      setSaving(false);
    }
  }

  return <form className="myllo-form" onSubmit={submit}>
    <Field label="Nome o ragione sociale" value={value.name} onChange={(name) => setValue({ ...value, name })} />
    <Field label="Email" value={value.email ?? ""} onChange={(email) => setValue({ ...value, email })} />
    <Field label="Telefono" value={value.phone ?? ""} onChange={(phone) => setValue({ ...value, phone })} />
    {error && <p className="myllo-error" role="alert">{error}</p>}
    <button className="myllo-primary" type="submit" disabled={saving || !value.name.trim()}>Salva cliente</button>
    <button className="myllo-quiet-button" type="button" disabled={saving} onClick={close}>Annulla</button>
  </form>;
}

function ClientHistory({ connected, contactId }: { connected: ConnectedDrafts; contactId: string }) {
  const [rows, setRows] = useState<QuotePage["quotes"]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [request, setRequest] = useState<{ after: string | null }>({ after: null });
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  useEffect(() => {
    const controller = new AbortController();
    connected.api.page(connected.workspace.id, request.after, controller.signal, contactId).then((page) => {
      if (controller.signal.aborted) return;
      setRows((current) => request.after ? [...current, ...page.quotes] : page.quotes);
      setNext(page.nextCursor);
      setStatus("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setStatus("unavailable");
    });
    return () => controller.abort();
  }, [connected, contactId, request]);

  function load(after: string | null) {
    setStatus("loading");
    setRequest({ after });
  }

  return <>
    {rows.length > 0 && <ul className="myllo-client-quotes">
      {rows.map(({ id, title, kind, site }) => <li key={id}>
        <strong>{title.trim() || `Preventivo a ${kind}`}</strong>
        <small>{[site.trim(), `A ${kind}`].filter(Boolean).join(" · ")}</small>
      </li>)}
    </ul>}
    {status === "loading" && <p role="status">Caricamento preventivi…</p>}
    {status === "unavailable" && <>
      <p className="myllo-error" role="alert">Impossibile caricare i preventivi del cliente.</p>
      <button className="myllo-quiet-button" type="button" onClick={() => load(request.after)}>Riprova</button>
    </>}
    {status === "ready" && !rows.length && <p className="myllo-subtle">Nessun preventivo collegato.</p>}
    {status === "ready" && next && <button className="myllo-quiet-button" type="button" onClick={() => load(next)}>Carica altri preventivi</button>}
  </>;
}

function PriceBookLink() {
  const flow = useFlow();
  return <button className="myllo-quiet-button" type="button" onClick={() => flow.push(priceBookScreen)}>
    <IconTag size={18} stroke={1.7} aria-hidden="true" /> Listino
  </button>;
}

const unitLabels: Record<PriceUnit, string> = { "m²": "Metro quadro (m²)", m: "Metro lineare (m)", pz: "Pezzo (pz)", corpo: "A corpo" };

function priceSaveError(problem: unknown) {
  return problem instanceof ApiError && problem.status === 409
    ? "La voce è cambiata. Riaprila dal listino per controllare il prezzo aggiornato."
    : "Impossibile salvare il listino. Riprova.";
}

function FirstPrice({ entry, onUse, onCancel }: { entry: PriceEntry; onUse: (entry: PriceEntry) => void; onCancel: () => void }) {
  const { savePrice } = useQuote();
  const [rate, setRate] = useState("");
  const [keep, setKeep] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);

  useLayoutEffect(() => {
    if (form.current) revealInEditor(form.current);
  }, []);

  async function usePrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (hundredths(rate) === null) {
      setError("Inserisci un prezzo con al massimo due decimali.");
      return;
    }
    const value = { ...entry, rate: rate.trim() };
    if (!keep) {
      onUse(value);
      return;
    }
    const screen = event.currentTarget.closest("main");
    setSaving(true);
    setError("");
    try {
      await savePrice(value, entry);
      if (screen?.isConnected && !screen.inert) onUse(value);
    } catch (problem) {
      setError(priceSaveError(problem));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={form} className="myllo-form" onSubmit={usePrice} noValidate>
      <div>
        <h2>{entry.name}</h2>
        <p className="myllo-subtle">{unitLabels[entry.unit]}</p>
      </div>
      <Field numeric label={entry.unit === "corpo" ? "Importo a corpo (€)" : "Prezzo unitario (€)"} value={rate} onChange={setRate} />
      <label className="myllo-save-option">
        <input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} />
        <span>Salva anche nel listino</span>
      </label>
      {error && <p className="myllo-error" role="alert">{error}</p>}
      <button className="myllo-primary" type="submit" disabled={saving}>{saving ? "Salvataggio…" : "Usa nel preventivo"}</button>
      <button className="myllo-quiet-button" type="button" disabled={saving} onClick={onCancel}>Altre lavorazioni</button>
    </form>
  );
}

function PriceBook({ onPick, unit }: { onPick?: (entry: PriceEntry) => void; unit?: PriceUnit }) {
  const flow = useFlow();
  const { priceBook, catalog, readOnly } = useQuote();
  const [query, setQuery] = useState("");
  const [pendingEntry, setPendingEntry] = useState<PriceEntry>();
  const search = searchText(query.trim());
  const entries = priceBook.filter((entry) => (
    (!unit || entry.unit === unit) && searchText(`${entry.name} ${entry.category} ${unitLabels[entry.unit]}`).includes(search)
  ));
  const categories = [...new Set([...priceCategories, ...entries.map(({ category }) => category)])];
  const ready = !catalog || catalog.status.prices === "ready";

  function select(entry: PriceEntry) {
    onPick?.(entry);
    flow.pop();
  }

  if (onPick && pendingEntry) return (
    <Screen id="price-picker" className="myllo-inner">
      <h1>Imposta prezzo</h1>
      <FirstPrice entry={pendingEntry} onUse={select} onCancel={() => setPendingEntry(undefined)} />
    </Screen>
  );

  return (
    <Screen id={onPick ? "price-picker" : "price-book"} className="myllo-inner myllo-price-book">
      <div className="myllo-price-heading">
        <h1>{onPick ? "Scegli dal listino" : "Listino"}</h1>
        {!onPick && !readOnly && <button className="myllo-quiet-button" type="button" disabled={!ready} onClick={() => flow.push(editPriceScreen())}>
          <IconPlus size={18} stroke={1.8} aria-hidden="true" /> Nuova lavorazione
        </button>}
      </div>
      {!readOnly && <button className="myllo-quiet-button myllo-project-action" type="button" disabled={!ready} onClick={() => flow.push(importPriceBookScreen)}>
        <IconUpload size={18} stroke={1.8} aria-hidden="true" /> Importa Excel
      </button>}
      <Field label="Cerca una lavorazione" value={query} placeholder="Es. battiscopa" onChange={setQuery} />
      <CatalogStatus resource="prices" />
      {ready && !entries.length && <p className="myllo-subtle" role="status">
        {search ? "Nessuna lavorazione trovata." : "Il listino non ha ancora lavorazioni per questa unità."}
      </p>}
      {categories.map((category) => {
        const group = entries.filter((entry) => entry.category === category);
        if (!group.length) return null;
        return <section className="myllo-price-group" key={category}>
          <h2>{category}</h2>
          <ul>
            {group.map((entry) => {
              const rate = hundredths(entry.rate);
              return <li key={entry.id}>
                <button className="myllo-price-row" type="button" disabled={readOnly} onClick={() => {
                  if (!onPick) flow.push(editPriceScreen(entry));
                  else if (rate === null) setPendingEntry(entry);
                  else select(entry);
                }}>
                  <span><strong>{entry.name}</strong><small>{unitLabels[entry.unit]}</small></span>
                  <span>{rate === null ? "Imposta prezzo" : formatMoney(rate)}</span>
                  {!readOnly && <IconChevronRight size={16} stroke={1.7} aria-hidden="true" />}
                </button>
              </li>;
            })}
          </ul>
        </section>;
      })}
      {onPick && <button className="myllo-secondary" type="button" onClick={() => flow.push(priceBookScreen)}>Gestisci listino</button>}
    </Screen>
  );
}

function EditPrice({ entry, onAdd }: { entry?: PriceEntry; onAdd?: (entry: PriceEntry) => void }) {
  const flow = useFlow();
  const { savePrice } = useQuote();
  const [id] = useState(() => entry?.id ?? crypto.randomUUID());
  const [name, setName] = useState(entry?.name ?? "");
  const [category, setCategory] = useState(entry?.category ?? "Tinteggiatura");
  const [unit, setUnit] = useState<PriceUnit>(entry?.unit ?? "m²");
  const [rate, setRate] = useState(entry?.rate ?? "");
  const [saveForLater, setSaveForLater] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const categoryField = <label className="myllo-field">
    <span>Categoria</span>
    <select value={category} onChange={(event) => setCategory(event.target.value)}>
      {[...new Set([...priceCategories, ...(entry ? [entry.category] : [])])].map((item) => <option key={item}>{item}</option>)}
    </select>
  </label>;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!name.trim()) return setError("Inserisci il nome della lavorazione.");
    if (hundredths(rate) === null) return setError("Inserisci un prezzo con al massimo due decimali.");
    const value = { id, name: name.trim(), category, unit, rate: rate.trim() };
    if (!onAdd || saveForLater) {
      const screen = event.currentTarget.closest("main");
      setSaving(true);
      try {
        await savePrice(value, entry ?? null);
      } catch (problem) {
        setError(priceSaveError(problem));
        return;
      } finally {
        setSaving(false);
      }
      if (!screen?.isConnected || screen.inert) return;
    }
    onAdd?.(value);
    flow.pop();
  }

  return (
    <Screen id="edit-price" className="myllo-inner">
      <h1>{entry ? "Modifica lavorazione" : "Nuova lavorazione"}</h1>
      <form className="myllo-form" onSubmit={save} noValidate>
        <Field label="Nome della lavorazione" value={name} onChange={setName} />
        {!onAdd && categoryField}
        <label className="myllo-field">
          <span>Unità di misura</span>
          <select value={unit} onChange={(event) => setUnit(event.target.value as PriceUnit)}>
            {priceUnits.map((item) => <option value={item} key={item}>{unitLabels[item]}</option>)}
          </select>
        </label>
        <Field numeric label={unit === "corpo" ? "Importo a corpo (€)" : "Prezzo unitario (€)"} value={rate} placeholder="0,00" onChange={setRate} />
        {onAdd && <label className="myllo-save-option">
          <input type="checkbox" checked={saveForLater} onChange={(event) => setSaveForLater(event.target.checked)} />
          <span>Salva anche nel listino</span>
        </label>}
        {onAdd && saveForLater && categoryField}
        {error && <p className="myllo-error" role="alert">{error}</p>}
        <button className="myllo-primary" type="submit" disabled={saving}>{saving ? "Salvataggio…" : onAdd ? "Aggiungi al preventivo" : "Salva nel listino"}</button>
      </form>
    </Screen>
  );
}

function ImportPriceBook() {
  const flow = useFlow();
  const { priceBook, importPrices, connected } = useQuote();
  const chooseFile = useRef<HTMLInputElement>(null);
  const [workbook, setWorkbook] = useState<{ name: string; sheets: PriceSheet[] }>();
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<PriceImportMapping>({ name: -1, unit: -1, rate: -1 });
  const [category, setCategory] = useState<PriceCategory>("Tinteggiatura");
  const [visibleRows, setVisibleRows] = useState(20);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [imported, setImported] = useState<number>();
  const rows = workbook?.sheets[sheetIndex]?.data;
  const header = rows?.[priceHeaderIndex(rows)] ?? [];
  const review = rows ? reviewPriceImport(rows, mapping, priceBook) : [];
  const ready = review.filter(({ status }) => status === "new" || status === "fill").length;
  const overLimit = Boolean(connected && ready > maxConnectedImport);

  function selectSheet(sheets: PriceSheet[], index: number) {
    const data = sheets[index].data;
    setSheetIndex(index);
    setMapping(suggestPriceMapping(data[priceHeaderIndex(data)] ?? []));
    setVisibleRows(20);
    setError("");
    setImported(undefined);
  }

  async function readFile(file: File) {
    setLoading(true);
    setError("");
    setImported(undefined);
    setWorkbook(undefined);
    try {
      const sheets = await openPriceWorkbook(file);
      setWorkbook({ name: file.name, sheets });
      selectSheet(sheets, sheets.findIndex(({ data }) => priceHeaderIndex(data) >= 0));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Impossibile leggere il file Excel.");
    } finally {
      setLoading(false);
    }
  }

  async function commit() {
    if (!rows || !ready || saving || overLimit) return;
    setSaving(true);
    setError("");
    try {
      setImported(await importPrices(rows, mapping, category));
    } catch (problem) {
      setError(priceSaveError(problem));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen id="import-price-book" className="myllo-inner">
      <h1>Importa listino Excel</h1>
      <div className="myllo-import-book">
        <p className="myllo-subtle">Usa un file .xlsx con le intestazioni nella prima riga dei dati.</p>
        <input type="file" accept=".xlsx" hidden ref={chooseFile} onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file && !loading && !saving) void readFile(file);
        }} />
        <button className="myllo-secondary" type="button" disabled={loading || saving} onClick={() => chooseFile.current?.click()}>
          <IconUpload size={18} stroke={1.8} aria-hidden="true" /> {workbook ? "Cambia file" : "Scegli file Excel"}
        </button>
        {loading && <p role="status">Lettura del file…</p>}
        {error && <p className="myllo-error" role="alert">{error}</p>}
        {imported !== undefined && (
          <>
            <p role="status">{imported === 1 ? "1 voce salvata nel listino." : `${imported} voci salvate nel listino.`}</p>
            <button className="myllo-primary" type="button" onClick={flow.pop}>Torna al listino</button>
          </>
        )}
        {workbook && imported === undefined && (
          <>
            <p className="myllo-file-name">{workbook.name}</p>
            {workbook.sheets.length > 1 && (
              <label className="myllo-field">
                <span>Foglio</span>
                <select value={sheetIndex} disabled={saving} onChange={(event) => selectSheet(workbook.sheets, Number(event.target.value))}>
                  {workbook.sheets.map(({ sheet }, index) => <option key={sheet} value={index}>{sheet}</option>)}
                </select>
              </label>
            )}
            {header.length ? (
              <>
                <fieldset className="myllo-import-columns" disabled={saving}>
                  <legend>Associa le colonne</legend>
                  {(Object.keys(priceImportColumns) as PriceImportField[]).map((field) => (
                    <label className="myllo-field" key={field}>
                      <span>{priceImportColumns[field]}</span>
                      <select value={mapping[field]} onChange={(event) => {
                        setMapping({ ...mapping, [field]: Number(event.target.value) });
                        setVisibleRows(20);
                      }}>
                        <option value={-1}>Seleziona colonna</option>
                        {header.map((cell, index) => <option value={index} key={index}>{index + 1} · {String(cell ?? "").trim() || "Senza intestazione"}</option>)}
                      </select>
                    </label>
                  ))}
                  <label className="myllo-field">
                    <span>Categoria delle nuove voci</span>
                    <select value={category} onChange={(event) => setCategory(event.target.value as PriceCategory)}>
                      {priceCategories.map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </label>
                </fieldset>
                {validPriceMapping(mapping) ? (
                  <>
                    <h2>Anteprima importazione</h2>
                    <p role="status">{ready} da importare · {review.length - ready} da saltare</p>
                    {overLimit && <p className="myllo-error" role="alert">Importa fino a {maxConnectedImport} nuove voci per foglio.</p>}
                    {review.length > 0 && (
                      <ul className="myllo-import-rows" aria-label="Righe del foglio">
                        {review.slice(0, visibleRows).map((entry) => (
                          <li key={entry.row}>
                            <strong>Riga {entry.row}{entry.name && ` · ${entry.name}`}</strong>
                            {"price" in entry ? (
                              <span>{formatMoney(hundredths(entry.price.rate) ?? 0)} · {entry.price.unit}{entry.status === "fill" ? " · Aggiunge il prezzo alla voce esistente" : ""}</span>
                            ) : (
                              <span className={entry.status === "invalid" ? "myllo-error" : undefined}>{entry.reason}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {visibleRows < review.length && <button className="myllo-quiet-button" type="button" onClick={() => setVisibleRows(visibleRows + 20)}>Mostra altre righe</button>}
                    <button className="myllo-primary" type="button" onClick={commit} disabled={!ready || saving || overLimit}>
                      {saving ? "Salvataggio…" : ready === 1 ? "Importa 1 voce" : `Importa ${ready} voci`}
                    </button>
                  </>
                ) : <p className="myllo-subtle">Scegli una colonna diversa per descrizione, unità e prezzo.</p>}
              </>
            ) : <p role="status">Il foglio selezionato è vuoto.</p>}
          </>
        )}
      </div>
    </Screen>
  );
}

function PriceField({ label, actionLabel, value, unit, onChange, quoteField }: {
  label: string; actionLabel: string; value: string; unit: PriceUnit; onChange: (rate: string) => void; quoteField: string;
}) {
  const flow = useFlow();
  return <div className="myllo-price-field">
    <Field numeric label={label} value={value} placeholder="0,00" onChange={onChange} quoteField={quoteField} />
    <button className="myllo-quiet-button" type="button" aria-label={actionLabel}
      onClick={() => flow.push(pickPriceScreen((entry) => onChange(entry.rate), unit))}>Dal listino</button>
  </div>;
}

function RoomEditor({ room, index, onUpdate, onRemove }: { room: Room; index: number; onUpdate: (changes: Partial<Room>) => void; onRemove?: () => void }) {
  const keyboard = useKeyboard();
  const section = `ambiente:${room.id}`;
  const result = calculateRoom(room);
  const surface = roomSurface(room);
  const hasWalls = surface !== "soffitto";
  const hasCeiling = surface !== "pareti";
  const surfaces = [
    { value: "pareti", label: "Pareti" },
    { value: "soffitto", label: "Soffitto" },
    { value: "entrambi", label: "Entrambi" },
  ] as const;

  return (
    <fieldset className="myllo-room" data-quote-section={section}>
      <legend>Ambiente {index + 1}</legend>
      <Field label="Nome ambiente" value={room.name} onChange={(name) => onUpdate({ name })} quoteField={`${section}:name`} />
      <div className="myllo-surface-field">
        <p>Superfici da tinteggiare</p>
        <div className="myllo-formats myllo-surfaces" role="group" aria-label="Superfici da tinteggiare">
          {surfaces.map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={surface === value} onClick={() => {
              keyboard.hide();
              onUpdate({ surface: value });
            }}>{label}</button>
          ))}
        </div>
      </div>
      <div className={hasWalls ? "myllo-fields-grid myllo-dimensions" : "myllo-fields-grid"}>
        <Field numeric label="Larghezza (m)" value={room.width} placeholder="0,00" onChange={(width) => onUpdate({ width })} quoteField={`${section}:width`} />
        <Field numeric label="Lunghezza (m)" value={room.length} placeholder="0,00" onChange={(length) => onUpdate({ length })} quoteField={`${section}:length`} />
        {hasWalls && <Field numeric label="Altezza (m)" value={room.height} placeholder="0,00" onChange={(height) => onUpdate({ height })} quoteField={`${section}:height`} />}
      </div>
      {hasWalls && (
        <div className="myllo-fields-grid myllo-wall-pricing">
          <Field numeric label="Aperture da sottrarre (m²)" value={room.openings} placeholder="0,00" onChange={(openings) => onUpdate({ openings })} quoteField={`${section}:openings`} />
          <PriceField label="Prezzo pareti (€/m²)" actionLabel="Dal listino per le pareti" value={room.rate} unit="m²" onChange={(rate) => onUpdate({ rate })} quoteField={`${section}:rate`} />
        </div>
      )}
      {hasCeiling && <PriceField label="Prezzo soffitto (€/m²)" actionLabel="Dal listino per il soffitto" value={room.ceilingRate ?? ""} unit="m²" onChange={(ceilingRate) => onUpdate({ ceilingRate })} quoteField={`${section}:ceilingRate`} />}
      {result && (
        <dl className="myllo-calculation">
          {result.walls && <>
            <div><dt>Pareti lorde</dt><dd>{formatArea(result.walls.gross)}</dd></div>
            <div><dt>Aperture sottratte</dt><dd>{formatArea(result.walls.openings)}</dd></div>
            <div><dt>Pareti quotate</dt><dd>{formatArea(result.walls.area)}</dd></div>
            {result.ceiling && <div><dt>Importo pareti</dt><dd>{formatMoney(result.walls.cents)}</dd></div>}
          </>}
          {result.ceiling && <>
            <div><dt>Soffitto quotato</dt><dd>{formatArea(result.ceiling.area)}</dd></div>
            {result.walls && <div><dt>Importo soffitto</dt><dd>{formatMoney(result.ceiling.cents)}</dd></div>}
          </>}
          <div className="myllo-room-total"><dt>Importo ambiente</dt><dd>{formatMoney(result.total)}</dd></div>
        </dl>
      )}
      {onRemove && <button className="myllo-text-button" type="button" onClick={onRemove}>Rimuovi ambiente {index + 1}</button>}
    </fieldset>
  );
}

function WorkItemEditor({ item, onUpdate, onRemove }: {
  item: WorkItem; onUpdate: (changes: Partial<WorkItem>) => void; onRemove: () => void;
}) {
  const result = calculateWorkItem(item);
  const fieldPrefix = `voce:${item.id}`;
  return (
    <fieldset className="myllo-work-item">
      <legend>{item.name}</legend>
      <div className={item.unit === "corpo" ? undefined : "myllo-fields-grid"}>
        {item.unit !== "corpo" && <Field numeric label={`Quantità (${item.unit})`} value={item.quantity} onChange={(quantity) => onUpdate({ quantity })} quoteField={`${fieldPrefix}:quantity`} />}
        <Field numeric label={item.unit === "corpo" ? "Importo voce a corpo (€)" : "Prezzo unitario (€)"} value={item.rate} onChange={(rate) => onUpdate({ rate })} quoteField={`${fieldPrefix}:rate`} />
      </div>
      <div className="myllo-work-total">
        <button className="myllo-quiet-button" type="button" onClick={onRemove} aria-label={`Rimuovi ${item.name}`}>Rimuovi</button>
        {result && <strong>{formatMoney(result.cents)}</strong>}
      </div>
    </fieldset>
  );
}

function WorkItems() {
  const flow = useFlow();
  const { active, update } = useQuote();

  function add(entry: PriceEntry) {
    const item = workItemFromPrice(entry, crypto.randomUUID());
    update((quote) => ({ workItems: [...(quote.workItems ?? []), item] }));
  }

  return (
    <section className="myllo-editor-section" aria-label="Lavorazioni aggiuntive" data-quote-section="lavorazioni">
      <h2>Lavorazioni aggiuntive</h2>
      {active.workItems?.map((item) => <WorkItemEditor key={item.id} item={item}
        onUpdate={(changes) => update((quote) => ({ workItems: quote.workItems?.map((saved) => saved.id === item.id ? { ...saved, ...changes } : saved) }))}
        onRemove={() => update((quote) => ({ workItems: quote.workItems?.filter((saved) => saved.id !== item.id) }))}
      />)}
      <div className="myllo-work-actions">
        <button className="myllo-secondary" type="button" onClick={() => flow.push(editPriceScreen(undefined, add))}>
          <IconPlus size={18} stroke={1.8} aria-hidden="true" /> Crea una voce
        </button>
        <button className="myllo-quiet-button" type="button" onClick={() => flow.push(pickPriceScreen(add))}>Aggiungi dal listino</button>
      </div>
    </section>
  );
}

function revealInEditor(target: HTMLElement) {
  const viewport = target.closest<HTMLElement>(".mobile-scroll");
  if (!viewport) return;

  const bounds = viewport.getBoundingClientRect();
  if (!bounds.height) return;
  // The phone preview can be scaled. Move only the editor's scroll area.
  const distance = target.getBoundingClientRect().top - bounds.top;
  viewport.scrollTop += distance * viewport.offsetHeight / bounds.height;
}

function focusInEditor(field: HTMLElement) {
  const target = field.closest<HTMLElement>(".myllo-field") ?? field;
  const viewport = field.closest<HTMLElement>(".mobile-scroll");
  revealInEditor(target);
  field.focus({ preventScroll: true });
  if (!viewport || document.activeElement !== field) return;

  // Keep the field visible while the keyboard shrinks the scroll area.
  const observer = new ResizeObserver(() => {
    if (document.activeElement === field) revealInEditor(target);
    else observer.disconnect();
  });
  observer.observe(viewport);
  field.addEventListener("blur", () => observer.disconnect(), { once: true });
}

function draftSaveMessage({ storageStatus, online, connected }: QuoteState) {
  return {
    saved: connected ? (online ? "Bozza salvata nell’attività" : "Bozza salvata nell’attività. Sei offline.") :
      (online ? "Bozza salvata su questo dispositivo" : "Bozza salvata su questo dispositivo. Sei offline."),
    saving: "Salvataggio della bozza in corso…",
    offline: "Sei offline. Le modifiche restano in questa scheda. Tienila aperta per sincronizzarle al ritorno della rete.",
    unavailable: "Il salvataggio non è riuscito. Le modifiche sono ancora in questa scheda. Riprova prima di chiuderla.",
    conflict: "Una bozza è stata aggiornata altrove. Salva una copia per conservare le tue modifiche.",
  }[storageStatus];
}

function DraftSaveStatus() {
  const state = useQuote();
  return <p className="myllo-save-status" data-state={state.storageStatus} role="status">
    {state.readOnly ? "Sola lettura" : draftSaveMessage(state)}
  </p>;
}

function Editor() {
  const flow = useFlow();
  const { active, clients, resumeAt, rememberSection, update, connected, readOnly, attachmentReady } = useQuote();
  const [initialSection] = useState(resumeAt);
  const form = useRef<HTMLFormElement>(null);
  const clientAction = useRef<HTMLButtonElement>(null);
  const returningFromClient = useRef(false);
  const [attempted, setAttempted] = useState(false);
  const quote = active;
  const client = clients.find((item) => item.id === quote.clientId);
  const issue = attempted ? validateQuote(quote) : null;

  useLayoutEffect(() => {
    if (!initialSection || initialSection === "dati") return;
    const sections = form.current?.querySelectorAll<HTMLElement>("[data-quote-section]");
    const target = Array.from(sections ?? []).find((section) => section.dataset.quoteSection === initialSection);
    if (target) revealInEditor(target);
  }, [initialSection]);

  useLayoutEffect(() => {
    if (flow.current.id === "editor" && returningFromClient.current) {
      returningFromClient.current = false;
      clientAction.current?.focus({ preventScroll: true });
    }
  }, [flow.current.id]);

  function openClient(screen: FlowScreen) {
    returningFromClient.current = true;
    flow.push(screen);
  }

  function goToNotes() {
    const field = form.current?.querySelector<HTMLTextAreaElement>('[data-quote-section="note"] textarea');
    if (field) focusInEditor(field);
  }

  function trackSection(event: SyntheticEvent) {
    if (!(event.target instanceof Element)) return;
    const section = event.target.closest<HTMLElement>("[data-quote-section]")?.dataset.quoteSection;
    if (section) rememberSection(section);
  }

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = validateQuote(quote);
    setAttempted(Boolean(problem));
    if (!problem) {
      flow.push(previewScreen);
      return;
    }

    const fieldKey = problem.field;
    if (fieldKey) requestAnimationFrame(() => {
      const field = form.current?.querySelector<HTMLElement>(`[data-quote-field="${CSS.escape(fieldKey)}"]`);
      if (field) focusInEditor(field);
    });
  }

  return (
    <Screen id="editor" className="myllo-inner">
      <h1>{quote.kind === "misura" ? "Preventivo a misura" : "Preventivo a corpo"}</h1>
      <DraftSaveStatus />
      <QuoteIssueContext.Provider value={issue}>
        <form ref={form} className="myllo-form" onClickCapture={trackSection} onChangeCapture={trackSection} onSubmit={preview} noValidate>
          <fieldset className="myllo-editor-content" disabled={readOnly}>
            <div className="myllo-project-fields" data-quote-section="dati">
              <Field label="Nome del lavoro" value={quote.title} placeholder="Tinteggiatura appartamento" onChange={(title) => update({ title })} quoteField="title" />
              {client ? (
                <div className="myllo-client-summary">
                  <button ref={clientAction} className="myllo-draft" type="button" aria-label={`Scheda cliente: ${quote.client || client.name}`} onClick={() => openClient(clientDetailsScreen(client))}>
                    <span className="myllo-icon-tile"><IconUser size={21} stroke={1.65} aria-hidden="true" /></span>
                    <span><small>Cliente</small><strong>{quote.client || client.name}</strong></span>
                    <IconChevronRight size={18} stroke={1.7} aria-hidden="true" />
                  </button>
                  <button className="myllo-quiet-button" type="button" onClick={() => openClient(clientPickerScreen)}>Cambia cliente</button>
                </div>
              ) : (
                <>
                  <Field label="Cliente" value={quote.client} placeholder="Nome o ragione sociale" onChange={(client) => update({ client, clientId: undefined })} quoteField="client" />
                  <button ref={clientAction} className="myllo-quiet-button myllo-project-action" type="button" onClick={() => openClient(clientPickerScreen)}>Scegli o aggiungi cliente</button>
                </>
              )}
              <Field label="Cantiere (facoltativo)" value={quote.site ?? ""} placeholder="Nome o indirizzo del cantiere" onChange={(site) => update({ site })} />
              <button className="myllo-quiet-button myllo-project-action" type="button" onClick={goToNotes}>
                <IconLock size={17} stroke={1.8} aria-hidden="true" /> Note di lavoro
              </button>
            </div>
            {quote.kind === "misura" ? (
              <>
                {quote.rooms.map((room, index) => (
                  <RoomEditor
                    key={room.id}
                    room={room}
                    index={index}
                    onUpdate={(changes) => update((saved) => ({ rooms: saved.rooms.map((item) => item.id === room.id ? { ...item, ...changes } : item) }))}
                    onRemove={quote.rooms.length > 1 ? () => update((saved) => ({ rooms: saved.rooms.filter((item) => item.id !== room.id) })) : undefined}
                  />
                ))}
                <button className="myllo-secondary" type="button" data-quote-section="aggiungi-ambiente" onClick={() => {
                  const id = crypto.randomUUID();
                  update((saved) => ({ rooms: [...saved.rooms, newRoom(saved.rooms.length + 1, id)] }));
                }}>
                  <IconPlus size={19} stroke={1.8} aria-hidden="true" /> Aggiungi ambiente
                </button>
              </>
            ) : (
              <div data-quote-section="importo">
                <PriceField label="Importo a corpo (€)" actionLabel="Dal listino per il lavoro a corpo" value={quote.amount} unit="corpo" onChange={(amount) => update({ amount })} quoteField="amount" />
              </div>
            )}
            <WorkItems />
            <section className="myllo-editor-section" aria-label="Descrizione per il cliente" data-quote-section="descrizione">
              <h2>Descrizione per il cliente</h2>
              <Field multiline label="Lavorazioni incluse" value={quote.includes} onChange={(includes) => update({ includes })} />
              <Field multiline label="Esclusioni" value={quote.excludes} onChange={(excludes) => update({ excludes })} />
            </section>
            <section className="myllo-editor-section myllo-private" aria-label="Note di lavoro" data-quote-section="note">
              <p><IconLock size={17} stroke={1.8} aria-hidden="true" /> {connected ? "Interne all’attività" : "Visibili solo a te"}</p>
              <Field multiline label="Note interne" value={quote.notes} placeholder="Supporto, tinta o campione" onChange={(notes) => update({ notes })} />
            </section>
          </fieldset>
          {connected && <button className="myllo-secondary" type="button" disabled={!attachmentReady} onClick={() => flow.push(attachmentsScreen)}>
            <IconPhoto size={19} stroke={1.75} aria-hidden="true" /> Foto e campioni interni
          </button>}
          {issue && !issue.field && <p className="myllo-error" role="alert">{issue.message}</p>}
          <button className="myllo-primary" type="submit">Apri anteprima</button>
        </form>
      </QuoteIssueContext.Provider>
    </Screen>
  );
}

type PhotoUpload = { id: string; file: File };

function photoError(problem: unknown, fallback: string) {
  if (!(problem instanceof ApiError)) return fallback;
  if (problem.status === 413) return "Scegli una foto da 12 MB o meno.";
  if (problem.status === 415) return "Scegli un’immagine JPEG, PNG, WebP o HEIC.";
  if (problem.status === 403) return "Puoi consultare le foto di questa attività in sola lettura.";
  if (problem.code === "invalid_photo_name") return "Rinomina il file con un nome breve e riprova.";
  if (problem.code === "photo_limit_reached") return "Hai raggiunto il limite di 20 foto per questa bozza.";
  if (problem.code === "attachment_conflict") return "Il file è cambiato o è stato rimosso. Ricarica l’elenco.";
  return fallback;
}

function QuoteAttachments() {
  const { connected, activeId, readOnly } = useQuote();
  const keyboard = useKeyboard();
  const chooseFile = useRef<HTMLInputElement>(null);
  const controller = useRef(new AbortController());
  const [items, setItems] = useState<PhotoAttachment[]>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [retry, setRetry] = useState<PhotoUpload>();
  const [preview, setPreview] = useState<{ file: PhotoAttachment; url: string }>();

  useEffect(() => {
    if (!connected) return;
    const scope = new AbortController();
    controller.current = scope;
    connected.api.attachments(connected.workspace.id, activeId, scope.signal).then((photos) => {
      if (!scope.signal.aborted) setItems(photos);
    }).catch(() => {
      if (!scope.signal.aborted) setError("Impossibile caricare le foto.");
    });
    return () => scope.abort();
  }, [connected, activeId, attempt]);

  useEffect(() => {
    const url = preview?.url;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [preview?.url]);

  function refresh() {
    setItems(undefined);
    setError("");
    setAttempt((value) => value + 1);
  }

  async function upload(value: PhotoUpload) {
    if (!connected || readOnly || busy) return;
    setRetry(undefined);
    if (!value.file.size || value.file.size > maxPhotoBytes) {
      setError(value.file.size ? "Scegli una foto da 12 MB o meno." : "Il file è vuoto.");
      return;
    }
    const signal = controller.current.signal;
    setError("");
    setBusy("Caricamento della foto…");
    try {
      const attachment = await connected.api.attach(connected.workspace.id, activeId, value.id, value.file, signal);
      if (!signal.aborted) setItems((current) => [...(current ?? []).filter(({ id }) => id !== attachment.id), attachment]);
    } catch (problem) {
      if (signal.aborted) return;
      setError(photoError(problem, "Caricamento interrotto. Riprova."));
      if (!(problem instanceof ApiError) || problem.status >= 500) setRetry(value);
    } finally {
      if (!signal.aborted) setBusy("");
    }
  }

  async function open(file: PhotoAttachment) {
    if (!connected || busy) return;
    const signal = controller.current.signal;
    setError("");
    setBusy("Apertura della foto…");
    try {
      const bytes = await connected.api.photo(connected.workspace.id, activeId, file.id, signal);
      if (!signal.aborted) setPreview({ file, url: URL.createObjectURL(bytes) });
    } catch (problem) {
      if (!signal.aborted) setError(photoError(problem, "Impossibile aprire la foto. Riprova."));
    } finally {
      if (!signal.aborted) setBusy("");
    }
  }

  async function remove(file: PhotoAttachment) {
    if (!connected || readOnly || busy) return;
    keyboard.hide();
    if (file.state !== "deleting" && !window.confirm(`Rimuovere «${file.fileName}» dalla bozza?`)) return;
    const signal = controller.current.signal;
    setError("");
    setBusy("Rimozione della foto…");
    try {
      await connected.api.removePhoto(connected.workspace.id, activeId, file.id, signal);
      if (signal.aborted) return;
      if (retry?.id === file.id) setRetry(undefined);
      if (preview?.file.id === file.id) setPreview(undefined);
      setItems((current) => current?.filter(({ id }) => id !== file.id));
    } catch {
      if (!signal.aborted) {
        setItems((current) => current?.map((item) => item.id === file.id ? { ...item, state: "deleting" } : item));
        if (preview?.file.id === file.id) setPreview(undefined);
        setError("Rimozione interrotta. Riprova dalla foto.");
      }
    } finally {
      if (!signal.aborted) setBusy("");
    }
  }

  return <Screen id="attachments" className="myllo-inner myllo-attachments">
    <h1>Foto e campioni</h1>
    <p className="myllo-subtle">Visibili nell’attività. Restano nelle note di lavoro.</p>
    {items && !readOnly && <>
      <input type="file" accept=".jpg,.jpeg,.png,.webp,.heic,.heif" hidden ref={chooseFile} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void upload({ id: crypto.randomUUID(), file });
      }} />
      <button className="myllo-secondary" type="button" disabled={!!busy} onClick={() => chooseFile.current?.click()}>
        <IconPlus size={19} stroke={1.7} aria-hidden="true" /> Aggiungi foto o campione
      </button>
    </>}
    {busy && <p role="status">{busy}</p>}
    {!items && !error && <p role="status">Caricamento delle foto…</p>}
    {items?.length === 0 && <p className="myllo-subtle">Nessuna foto allegata.</p>}
    {error && <p className="myllo-error" role="alert">{error}</p>}
    {!items && error && <button className="myllo-quiet-button" type="button" onClick={refresh}>Riprova</button>}
    {retry && <button className="myllo-quiet-button" type="button" disabled={!!busy} onClick={() => { void upload(retry); }}>Riprova invio</button>}
    {!!items?.length && <ul className="myllo-client-quotes" aria-label="Allegati interni">
      {items.map((item) => (
        <li key={item.id}>
          <strong>{item.fileName}</strong>
          {item.state !== "ready" && <small>{item.state === "pending" ? "Caricamento incompleto" : "Rimozione in sospeso"}</small>}
          <div className="myllo-attachment-actions">
            {item.state === "ready" && <button className="myllo-quiet-button" type="button" disabled={!!busy}
              aria-label={`Apri ${item.fileName}`} onClick={() => { void open(item); }}>Apri</button>}
            {!readOnly && <button className="myllo-quiet-button" type="button" disabled={!!busy}
              aria-label={`Rimuovi ${item.fileName}`} onClick={() => { void remove(item); }}>
              {item.state === "deleting" ? "Riprova rimozione" : "Rimuovi"}
            </button>}
          </div>
        </li>
      ))}
    </ul>}
    {preview && <section className="myllo-photo-preview" aria-label="Anteprima foto">
      {preview.file.mediaType === "image/heic"
        ? <p className="myllo-subtle">Scarica l’immagine HEIC per aprirla sul dispositivo.</p>
        : <img src={preview.url} alt={preview.file.fileName} draggable={false} />}
      <div className="myllo-attachment-actions">
        <a href={preview.url} download={preview.file.fileName}>Scarica</a>
        <button className="myllo-quiet-button" type="button" onClick={() => setPreview(undefined)}>Chiudi anteprima</button>
      </div>
    </section>}
  </Screen>;
}

function Preview() {
  const { active: quote } = useQuote();
  const [format, setFormat] = useState<PdfFormat>("dettagliato");
  const [downloading, setDownloading] = useState(false);
  const [message, setMessage] = useState("");
  const { title, client, includes, excludes, lines, total } = quoteDocument(quote, format);

  async function download() {
    setDownloading(true);
    setMessage("");
    try {
      const { downloadQuote } = await import("./quote-pdf");
      downloadQuote(quote, format);
      setMessage("PDF pronto per il download.");
    } catch {
      setMessage("Impossibile preparare il PDF. Riprova.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Screen id="preview" className="myllo-inner">
      <h1>Anteprima preventivo</h1>
      <div className="myllo-formats" role="group" aria-label="Formato PDF">
        {(["sintetico", "dettagliato"] as const).map((item) => (
          <button key={item} type="button" aria-pressed={format === item} onClick={() => { setFormat(item); setMessage(""); }}>
            {item === "sintetico" ? "Sintetico" : "Dettagliato"}
          </button>
        ))}
      </div>
      <p className="myllo-subtle myllo-format-help">{format === "sintetico"
        ? "Riepiloga le lavorazioni e gli importi."
        : "Mostra il calcolo delle voci con misure o quantità."}</p>
      <article className="myllo-document" aria-label="Documento per il cliente">
        <p className="myllo-document-brand">Myllo</p>
        <h2>{title}</h2>
        <p>{client}</p>
        <ul className="myllo-lines">
          {lines.map((line, index) => (
            <li key={index}>
              <div><strong>{line.title}</strong>{line.details?.map((detail) => <small key={detail}>{detail}</small>)}</div>
              <b>{formatMoney(line.cents)}</b>
            </li>
          ))}
        </ul>
        {includes.trim() && <section><h3>Lavorazioni incluse</h3><p>{includes}</p></section>}
        {excludes.trim() && <section><h3>Esclusioni</h3><p>{excludes}</p></section>}
        <p className="myllo-total"><span>Totale</span><strong>{formatMoney(total)}</strong></p>
      </article>
      <button className="myllo-primary" type="button" disabled={downloading} onClick={download}>
        <IconFileDownload size={19} stroke={1.8} aria-hidden="true" /> {downloading ? "Preparazione PDF" : "Scarica PDF"}
      </button>
      {message && <p className="myllo-subtle" role="status">{message}</p>}
    </Screen>
  );
}

const headerHeight = 54;
const startScreen: FlowScreen = { id: "start", header: toolbar, headerHeight, render: () => <Start /> };
const homeScreen: FlowScreen = { id: "home", header: toolbar, headerHeight, render: () => <Home /> };
const editorScreen: FlowScreen = { id: "editor", header: toolbar, headerHeight, render: () => <Editor /> };
const previewScreen: FlowScreen = { id: "preview", header: toolbar, headerHeight, render: () => <Preview /> };
const priceBookScreen: FlowScreen = { id: "price-book", header: toolbar, headerHeight, render: () => <PriceBook /> };
const importPriceBookScreen: FlowScreen = { id: "import-price-book", header: toolbar, headerHeight, render: () => <ImportPriceBook /> };
const clientPickerScreen: FlowScreen = { id: "client-picker", header: toolbar, headerHeight, render: () => <ClientPicker /> };
const attachmentsScreen: FlowScreen = { id: "attachments", header: toolbar, headerHeight, render: () => <QuoteAttachments /> };
const clientsScreen: FlowScreen = { id: "clients", header: toolbar, headerHeight, render: () => <ClientPicker directory /> };

function clientDetailsScreen(client: QuoteClient): FlowScreen {
  return { id: "client-details", header: toolbar, headerHeight, render: () => <ClientDetails client={client} /> };
}

function pickPriceScreen(onPick: (entry: PriceEntry) => void, unit?: PriceUnit): FlowScreen {
  return { id: "price-picker", header: toolbar, headerHeight, render: () => <PriceBook onPick={onPick} unit={unit} /> };
}

function editPriceScreen(entry?: PriceEntry, onAdd?: (entry: PriceEntry) => void): FlowScreen {
  return { id: "edit-price", header: toolbar, headerHeight, render: () => <EditPrice entry={entry} onAdd={onAdd} /> };
}

const WorkspaceAccess = lazy(() => import("./WorkspaceAccess"));
const emptyDraft = { id: "", quote: newQuote("corpo") };

export default function Prototype() {
  const authUrl = import.meta.env.VITE_NEON_AUTH_URL?.trim();
  if (!authUrl) return <QuoteEditor />;
  return <Suspense fallback={<p className="myllo-access-loading" role="status">Apertura di Myllo…</p>}>
    <WorkspaceAccess authUrl={authUrl}>
      {(connected, leave) => <QuoteEditor connected={connected} leave={leave} />}
    </WorkspaceAccess>
  </Suspense>;
}

function QuoteEditor({ connected, leave }: { connected?: ConnectedDrafts; leave?: () => void }) {
  const cloud = useWorkspaceDrafts(connected);
  const catalog = useWorkspaceCatalog(connected);
  const [localDrafts, setDrafts] = useState(() => connected ? [] : loadDrafts());
  const drafts = connected ? cloud.drafts : localDrafts;
  const [activeId, setActiveId] = useState(drafts[0]?.id ?? "");
  const [localStorageStatus, setStorageStatus] = useState<StorageStatus>("saved");
  const storageStatus = connected ? cloud.status : localStorageStatus;
  const readOnly = connected?.workspace.role === "viewer";
  const [online, setOnline] = useState(() => navigator.onLine);
  const [priceBook, setPriceBook] = useState(() => connected ? [] : loadPriceBook());
  const [clients, setClients] = useState(() => connected ? [] : loadClients());
  const pendingChanges = useRef<DraftChange[]>([]);
  const saving = useRef(false);
  const editedSection = useRef<string>(undefined);
  const opening = useRef(0);
  const active = drafts.find((draft) => draft.id === activeId) ?? drafts[0] ?? emptyDraft;

  useEffect(() => {
    if (connected) return;
    function syncDrafts(event: StorageEvent) {
      if (event.key === draftKey && !pendingChanges.current.length) setDrafts(loadDrafts());
      if (event.key === clientKey) setClients(loadClients());
      if (event.key === priceBookKey) setPriceBook(loadPriceBook());
    }
    window.addEventListener("storage", syncDrafts);
    return () => window.removeEventListener("storage", syncDrafts);
  }, [connected]);

  useEffect(() => {
    const updateConnection = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);

  useEffect(() => {
    if (connected || storageStatus === "saved") return;
    function protectDraft(event: BeforeUnloadEvent) {
      if (!pendingChanges.current.length) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", protectDraft);
    return () => window.removeEventListener("beforeunload", protectDraft);
  }, [connected, storageStatus]);

  function changeDrafts(change: DraftChange) {
    setDrafts(change);
    pendingChanges.current.push(change);
    void flushDraftChanges();
  }

  async function flushDraftChanges() {
    if (saving.current || !pendingChanges.current.length) return;
    saving.current = true;
    setStorageStatus("saving");
    try {
      let stored: Draft[];
      do {
        const batch = pendingChanges.current.slice();
        stored = await saveDraftChange((drafts) => batch.reduce((current, applyChange) => applyChange(current), drafts));
        pendingChanges.current.splice(0, batch.length);
      } while (pendingChanges.current.length);
      setDrafts(loadDrafts(stored));
      setStorageStatus("saved");
    } catch {
      setStorageStatus("unavailable");
    } finally {
      saving.current = false;
    }
  }

  function addDraft(quote: Quote) {
    if (readOnly) return;
    opening.current += 1;
    editedSection.current = undefined;
    if (connected) {
      setActiveId(cloud.create(quote));
      return;
    }
    const draft = { id: crypto.randomUUID(), quote };
    changeDrafts((current) => [draft, ...current]);
    setActiveId(draft.id);
  }

  const state: QuoteState = {
    drafts,
    clients: connected ? catalog.contacts : clients,
    active: active.quote,
    activeId: active.id,
    attachmentReady: cloud.isPersisted(active.id),
    resumeAt: active.resumeAt,
    storageStatus,
    online,
    connected,
    readOnly,
    leaveWorkspace: leave && (() => {
      if (!cloud.hasPending() || window.confirm("Ci sono bozze con modifiche ancora da salvare. Vuoi uscire dall’attività?")) leave();
    }),
    loadMore: cloud.cursor ? () => { void cloud.loadMore(); } : undefined,
    loadingMore: cloud.loadingMore,
    listFailed: cloud.listFailed,
    retryDraftSave: () => { void (connected ? cloud.flush() : flushDraftChanges()); },
    copyConflict: async () => {
      const copy = await cloud.copyConflict();
      if (copy) setActiveId((id) => id === copy.original ? copy.id : id);
    },
    priceBook: connected ? catalog.prices : priceBook,
    catalog: connected ? catalog : undefined,
    savePrice: async (entry, expected) => {
      if (connected) return catalog.savePrice(entry, expected);
      await savePriceEntry(entry);
      setPriceBook(loadPriceBook());
    },
    importPrices: async (rows, mapping, category) => {
      if (connected) {
        const proposed = reviewPriceImport(rows, mapping, catalog.prices).flatMap((entry) => (
          "price" in entry ? [{ ...entry.price, category }] : []
        ));
        return catalog.importPrices(proposed);
      }
      const count = await applyPriceImport(rows, mapping, category);
      setPriceBook(loadPriceBook());
      return count;
    },
    addClient: async (name) => {
      if (connected) return catalog.addContact(name);
      const client = await saveClient(name);
      setClients(loadClients());
      return client;
    },
    create: (kind) => addDraft(newQuote(kind)),
    createExample: () => addDraft(structuredClone(revisedInterior.quote)),
    open: async (id) => {
      if (connected) {
        const request = ++opening.current;
        await cloud.open(id);
        if (request !== opening.current) return false;
        editedSection.current = cloud.resumeAt(id);
        setActiveId(id);
        return true;
      }
      editedSection.current = drafts.find((draft) => draft.id === id)?.resumeAt;
      setActiveId(id);
      changeDrafts((current) => {
        const draft = current.find((item) => item.id === id);
        return draft ? [draft, ...current.filter((item) => item.id !== id)] : current;
      });
      return true;
    },
    rememberSection: (section) => { editedSection.current = section; },
    update: (changes) => {
      const resumeAt = editedSection.current;
      const edit = typeof changes === "function" ? changes : () => changes;
      if (connected) {
        cloud.update(active.id, edit, resumeAt);
        return;
      }
      changeDrafts((current) => {
        const previous = current.find((draft) => draft.id === active.id) ?? active;
        const patch = edit(previous.quote);
        return [
          { ...previous, resumeAt: resumeAt ?? previous.resumeAt, quote: { ...previous.quote, ...patch } },
          ...current.filter((draft) => draft.id !== active.id),
        ];
      });
    },
  };

  return <QuoteContext.Provider value={state}><FlowStack initial={startScreen} /></QuoteContext.Provider>;
}
