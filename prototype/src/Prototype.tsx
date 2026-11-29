import "@fontsource/work-sans/latin-400.css";
import "@fontsource/work-sans/latin-600.css";
import "@fontsource/newsreader/latin-500.css";
import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { IconArrowLeft, IconChevronRight, IconFileDownload, IconFileText, IconLock, IconPlus, IconRulerMeasure, IconTag } from "@tabler/icons-react";
import { FlowStack, KeyboardInput, KeyboardTextarea, MobileScroll, useFlow, useKeyboard, type FlowControls, type FlowScreen } from "./mobile";
import {
  calculateRoom, calculateWorkItem, formatArea, quoteDocument, roomSurface, workItemFromPrice,
  validateQuote, type PdfFormat, type Quote, type QuoteKind, type Room, type WorkItem,
} from "./quote";
import { draftKey, loadDrafts, newQuote, newRoom, saveDraftChange, type Draft, type DraftChange } from "./quote-drafts";
import { loadPriceBook, priceCategories, priceUnits, savePriceEntry, type PriceCategory, type PriceEntry, type PriceUnit } from "./price-book";
import { formatMoney, hundredths } from "./pricing";

type QuoteState = {
  drafts: Draft[];
  active: Quote;
  storageStatus: "saved" | "saving" | "unavailable";
  priceBook: PriceEntry[];
  savePrice: (entry: PriceEntry) => void;
  create: (kind: QuoteKind) => void;
  open: (id: string) => void;
  update: (changes: Partial<Quote> | ((quote: Quote) => Partial<Quote>)) => void;
};

const QuoteContext = createContext<QuoteState | null>(null);

function useQuote() {
  const state = useContext(QuoteContext);
  if (!state) throw new Error("Quote screens must be inside the quote context.");
  return state;
}

function Toolbar({ onBack }: { onBack?: () => void }) {
  return (
    <div className="myllo-toolbar">
      {onBack && (
        <button className="myllo-back" type="button" aria-label="Indietro" onClick={onBack}>
          <IconArrowLeft size={19} stroke={1.8} aria-hidden="true" />
        </button>
      )}
      <span className="myllo-wordmark">Myllo</span>
    </div>
  );
}

function toolbar(flow: FlowControls) {
  return <Toolbar onBack={() => flow.canGoBack ? flow.pop() : flow.replace(homeScreen)} />;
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

function DraftButton({ draft }: { draft: Draft }) {
  const flow = useFlow();
  const { open } = useQuote();
  return (
    <button className="myllo-draft" type="button" onClick={() => { open(draft.id); flow.push(editorScreen); }}>
      <span className="myllo-icon-tile"><IconFileText size={21} stroke={1.65} aria-hidden="true" /></span>
      <span><strong>{draftTitle(draft.quote)}</strong><small>Riprendi bozza</small></span>
      <IconChevronRight size={18} stroke={1.7} aria-hidden="true" />
    </button>
  );
}

function Start() {
  const flow = useFlow();
  const { create, drafts } = useQuote();
  const choices = [
    { kind: "misura", label: "A misura", description: "Calcola il prezzo dalle superfici", Icon: IconRulerMeasure },
    { kind: "corpo", label: "A corpo", description: "Imposta un prezzo per il lavoro", Icon: IconTag },
  ] as const;

  return (
    <Screen id="start" className="myllo-start">
      <div className="myllo-cover"><h1>Nuovo preventivo</h1></div>
      <div className="myllo-choices">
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
      </div>
      {drafts[0] && <section className="myllo-recent" aria-label="Ultima bozza"><DraftButton draft={drafts[0]} /></section>}
      <PriceBookLink />
    </Screen>
  );
}

function Home() {
  const flow = useFlow();
  const { drafts } = useQuote();
  return (
    <Screen id="home" className="myllo-inner">
      <h1>Preventivi</h1>
      <button className="myllo-primary" type="button" onClick={() => flow.replace(startScreen)}>Nuovo preventivo</button>
      <PriceBookLink />
      <h2>Bozze</h2>
      {drafts.map((draft) => <DraftButton key={draft.id} draft={draft} />)}
    </Screen>
  );
}

function Field({
  label, value, onChange, numeric = false, multiline = false, placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  numeric?: boolean;
  multiline?: boolean;
  placeholder?: string;
}) {
  const keyboard = useKeyboard();
  const blur = (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!event.relatedTarget?.matches("input, textarea")) keyboard.hide();
  };

  return (
    <label className="myllo-field">
      <span>{label}</span>
      {multiline ? (
        <KeyboardTextarea value={value} placeholder={placeholder} rows={3} onBlur={blur} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <KeyboardInput value={value} placeholder={placeholder} inputMode={numeric ? "decimal" : "text"} onBlur={blur} onChange={(event) => onChange(event.target.value)} />
      )}
    </label>
  );
}

function PriceBookLink() {
  const flow = useFlow();
  return <button className="myllo-quiet-button" type="button" onClick={() => flow.push(priceBookScreen)}>
    <IconTag size={18} stroke={1.7} aria-hidden="true" /> Listino
  </button>;
}

const unitLabels: Record<PriceUnit, string> = { "m²": "Metro quadro (m²)", m: "Metro lineare (m)", pz: "Pezzo (pz)", corpo: "A corpo" };

function PriceBook({ onPick, unit }: { onPick?: (entry: PriceEntry) => void; unit?: PriceUnit }) {
  const flow = useFlow();
  const { priceBook } = useQuote();
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase("it-IT");
  const entries = priceBook.filter((entry) => (
    (!onPick || entry.rate !== "") && (!unit || entry.unit === unit)
    && `${entry.name} ${entry.category} ${unitLabels[entry.unit]}`.toLocaleLowerCase("it-IT").includes(search)
  ));

  return (
    <Screen id={onPick ? "price-picker" : "price-book"} className="myllo-inner myllo-price-book">
      <div className="myllo-price-heading">
        <h1>{onPick ? "Scegli dal listino" : "Listino"}</h1>
        {!onPick && <button className="myllo-quiet-button" type="button" onClick={() => flow.push(editPriceScreen())}>
          <IconPlus size={18} stroke={1.8} aria-hidden="true" /> Nuova lavorazione
        </button>}
      </div>
      <Field label="Cerca una lavorazione" value={query} placeholder="Es. battiscopa" onChange={setQuery} />
      {!entries.length && <p className="myllo-subtle">
        {search ? "Nessuna lavorazione trovata." : "Imposta un prezzo nel listino per usare la lavorazione nel preventivo."}
      </p>}
      {priceCategories.map((category) => {
        const group = entries.filter((entry) => entry.category === category);
        if (!group.length) return null;
        return <section className="myllo-price-group" key={category}>
          <h2>{category}</h2>
          <ul>
            {group.map((entry) => {
              const rate = hundredths(entry.rate);
              return <li key={entry.id}>
                <button className="myllo-price-row" type="button" onClick={() => {
                  if (onPick) {
                    onPick(entry);
                    flow.pop();
                  } else flow.push(editPriceScreen(entry));
                }}>
                  <span><strong>{entry.name}</strong><small>{unitLabels[entry.unit]}</small></span>
                  <span>{rate === null ? "Imposta prezzo" : formatMoney(rate)}</span>
                  <IconChevronRight size={16} stroke={1.7} aria-hidden="true" />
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
  const [name, setName] = useState(entry?.name ?? "");
  const [category, setCategory] = useState<PriceCategory>(entry?.category ?? "Tinteggiatura");
  const [unit, setUnit] = useState<PriceUnit>(entry?.unit ?? "m²");
  const [rate, setRate] = useState(entry?.rate ?? "");
  const [saveForLater, setSaveForLater] = useState(false);
  const [error, setError] = useState("");
  const categoryField = <label className="myllo-field">
    <span>Categoria</span>
    <select value={category} onChange={(event) => setCategory(event.target.value as PriceCategory)}>
      {priceCategories.map((item) => <option key={item}>{item}</option>)}
    </select>
  </label>;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return setError("Inserisci il nome della lavorazione.");
    if (hundredths(rate) === null) return setError("Inserisci un prezzo con al massimo due decimali.");
    const value = { id: entry?.id ?? crypto.randomUUID(), name: name.trim(), category, unit, rate: rate.trim() };
    if (!onAdd || saveForLater) {
      try {
        savePrice(value);
      } catch {
        setError("Impossibile salvare il listino su questo dispositivo. Riprova.");
        return;
      }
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
        <button className="myllo-primary" type="submit">{onAdd ? "Aggiungi al preventivo" : "Salva nel listino"}</button>
      </form>
    </Screen>
  );
}

function PriceField({ label, actionLabel, value, unit, onChange }: {
  label: string; actionLabel: string; value: string; unit: PriceUnit; onChange: (rate: string) => void;
}) {
  const flow = useFlow();
  return <div className="myllo-price-field">
    <Field numeric label={label} value={value} placeholder="0,00" onChange={onChange} />
    <button className="myllo-quiet-button" type="button" aria-label={actionLabel}
      onClick={() => flow.push(pickPriceScreen((entry) => onChange(entry.rate), unit))}>Dal listino</button>
  </div>;
}

function RoomEditor({ room, index, onUpdate, onRemove }: { room: Room; index: number; onUpdate: (changes: Partial<Room>) => void; onRemove?: () => void }) {
  const keyboard = useKeyboard();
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
    <fieldset className="myllo-room">
      <legend>Ambiente {index + 1}</legend>
      <Field label="Nome ambiente" value={room.name} onChange={(name) => onUpdate({ name })} />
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
        <Field numeric label="Larghezza (m)" value={room.width} placeholder="0,00" onChange={(width) => onUpdate({ width })} />
        <Field numeric label="Lunghezza (m)" value={room.length} placeholder="0,00" onChange={(length) => onUpdate({ length })} />
        {hasWalls && <Field numeric label="Altezza (m)" value={room.height} placeholder="0,00" onChange={(height) => onUpdate({ height })} />}
      </div>
      {hasWalls && (
        <div className="myllo-fields-grid myllo-wall-pricing">
          <Field numeric label="Aperture da sottrarre (m²)" value={room.openings} placeholder="0,00" onChange={(openings) => onUpdate({ openings })} />
          <PriceField label="Prezzo pareti (€/m²)" actionLabel="Dal listino per le pareti" value={room.rate} unit="m²" onChange={(rate) => onUpdate({ rate })} />
        </div>
      )}
      {hasCeiling && <PriceField label="Prezzo soffitto (€/m²)" actionLabel="Dal listino per il soffitto" value={room.ceilingRate ?? ""} unit="m²" onChange={(ceilingRate) => onUpdate({ ceilingRate })} />}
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
  return (
    <fieldset className="myllo-work-item">
      <legend>{item.name}</legend>
      <div className={item.unit === "corpo" ? undefined : "myllo-fields-grid"}>
        {item.unit !== "corpo" && <Field numeric label={`Quantità (${item.unit})`} value={item.quantity} onChange={(quantity) => onUpdate({ quantity })} />}
        <Field numeric label={item.unit === "corpo" ? "Importo voce a corpo (€)" : "Prezzo unitario (€)"} value={item.rate} onChange={(rate) => onUpdate({ rate })} />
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
    <section className="myllo-editor-section" aria-label="Lavorazioni aggiuntive">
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

function Editor() {
  const flow = useFlow();
  const { active, update, storageStatus } = useQuote();
  const [error, setError] = useState("");
  const quote = active;
  const storageMessage = {
    saved: "Bozza salvata su questo dispositivo",
    saving: "Salvataggio in corso…",
    unavailable: "Salvataggio locale non disponibile",
  }[storageStatus];

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = validateQuote(quote);
    setError(message || "");
    if (!message) flow.push(previewScreen);
  }

  return (
    <Screen id="editor" className="myllo-inner">
      <h1>{quote.kind === "misura" ? "Preventivo a misura" : "Preventivo a corpo"}</h1>
      <p className="myllo-subtle">{storageMessage}</p>
      <form className="myllo-form" onSubmit={preview} noValidate>
        <div className="myllo-project-fields">
          <Field label="Nome del lavoro" value={quote.title} placeholder="Tinteggiatura appartamento" onChange={(title) => update({ title })} />
          <Field label="Cliente" value={quote.client} placeholder="Nome o ragione sociale" onChange={(client) => update({ client })} />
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
            <button className="myllo-secondary" type="button" onClick={() => {
              const id = crypto.randomUUID();
              update((saved) => ({ rooms: [...saved.rooms, newRoom(saved.rooms.length + 1, id)] }));
            }}>
              <IconPlus size={19} stroke={1.8} aria-hidden="true" /> Aggiungi ambiente
            </button>
          </>
        ) : (
          <PriceField label="Importo a corpo (€)" actionLabel="Dal listino per il lavoro a corpo" value={quote.amount} unit="corpo" onChange={(amount) => update({ amount })} />
        )}
        <WorkItems />
        <section className="myllo-editor-section" aria-label="Descrizione per il cliente">
          <h2>Descrizione per il cliente</h2>
          <Field multiline label="Lavorazioni incluse" value={quote.includes} onChange={(includes) => update({ includes })} />
          <Field multiline label="Esclusioni" value={quote.excludes} onChange={(excludes) => update({ excludes })} />
        </section>
        <section className="myllo-editor-section myllo-private" aria-label="Note di lavoro">
          <p><IconLock size={17} stroke={1.8} aria-hidden="true" /> Visibili solo a te</p>
          <Field multiline label="Note interne" value={quote.notes} placeholder="Supporto, tinta o campione" onChange={(notes) => update({ notes })} />
        </section>
        {error && <p className="myllo-error" role="alert">{error}</p>}
        <button className="myllo-primary" type="submit">Apri anteprima</button>
      </form>
    </Screen>
  );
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
const homeScreen: FlowScreen = { id: "home", header: () => <Toolbar />, headerHeight, render: () => <Home /> };
const editorScreen: FlowScreen = { id: "editor", header: toolbar, headerHeight, render: () => <Editor /> };
const previewScreen: FlowScreen = { id: "preview", header: toolbar, headerHeight, render: () => <Preview /> };
const priceBookScreen: FlowScreen = { id: "price-book", header: toolbar, headerHeight, render: () => <PriceBook /> };

function pickPriceScreen(onPick: (entry: PriceEntry) => void, unit?: PriceUnit): FlowScreen {
  return { id: "price-picker", header: toolbar, headerHeight, render: () => <PriceBook onPick={onPick} unit={unit} /> };
}

function editPriceScreen(entry?: PriceEntry, onAdd?: (entry: PriceEntry) => void): FlowScreen {
  return { id: "edit-price", header: toolbar, headerHeight, render: () => <EditPrice entry={entry} onAdd={onAdd} /> };
}

export default function Prototype() {
  const [drafts, setDrafts] = useState(loadDrafts);
  const [activeId, setActiveId] = useState(drafts[0].id);
  const [storageStatus, setStorageStatus] = useState<QuoteState["storageStatus"]>("saved");
  const [priceBook, setPriceBook] = useState(loadPriceBook);
  const pendingChanges = useRef<DraftChange[]>([]);
  const saving = useRef(false);
  const active = drafts.find((draft) => draft.id === activeId) ?? drafts[0];

  useEffect(() => {
    function syncDrafts(event: StorageEvent) {
      if (event.key === draftKey && !pendingChanges.current.length) setDrafts(loadDrafts());
    }
    window.addEventListener("storage", syncDrafts);
    return () => window.removeEventListener("storage", syncDrafts);
  }, []);

  function changeDrafts(change: DraftChange) {
    setDrafts(change);
    setStorageStatus("saving");
    pendingChanges.current.push(change);
    if (!saving.current) void flushDraftChanges();
  }

  async function flushDraftChanges() {
    saving.current = true;
    try {
      while (pendingChanges.current.length) {
        const batch = pendingChanges.current.slice();
        await saveDraftChange((drafts) => batch.reduce((current, applyChange) => applyChange(current), drafts));
        pendingChanges.current.splice(0, batch.length);
      }
      setDrafts(loadDrafts());
      setStorageStatus("saved");
    } catch {
      setStorageStatus("unavailable");
    } finally {
      saving.current = false;
    }
  }

  const state: QuoteState = {
    drafts,
    active: active.quote,
    storageStatus,
    priceBook,
    savePrice: (entry) => setPriceBook(savePriceEntry(entry)),
    create: (kind) => {
      const draft = { id: crypto.randomUUID(), quote: newQuote(kind) };
      changeDrafts((current) => [draft, ...current]);
      setActiveId(draft.id);
    },
    open: (id) => {
      setActiveId(id);
      changeDrafts((current) => {
        const draft = current.find((item) => item.id === id);
        return draft ? [draft, ...current.filter((item) => item.id !== id)] : current;
      });
    },
    update: (changes) => changeDrafts((current) => {
      const previous = current.find((draft) => draft.id === activeId);
      if (!previous) return current;
      const patch = typeof changes === "function" ? changes(previous.quote) : changes;
      return [
        { ...previous, quote: { ...previous.quote, ...patch } },
        ...current.filter((draft) => draft.id !== activeId),
      ];
    }),
  };

  return <QuoteContext.Provider value={state}><FlowStack initial={startScreen} /></QuoteContext.Provider>;
}
