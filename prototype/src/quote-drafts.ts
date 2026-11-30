import type { Quote, QuoteKind, Room } from "./quote";

export type Draft = { id: string; quote: Quote; resumeAt?: string };
export type DraftChange = (drafts: Draft[]) => Draft[];

export const draftKey = "myllo-prototype-draft-v1";

export function newRoom(number: number, id: string = crypto.randomUUID()): Room {
  return {
    id,
    name: `Ambiente ${number}`,
    width: "",
    length: "",
    height: "",
    openings: "0",
    rate: "",
  };
}

export function newQuote(kind: QuoteKind): Quote {
  return {
    kind,
    title: "",
    client: "",
    rooms: kind === "misura" ? [newRoom(1)] : [],
    amount: "",
    includes: "",
    excludes: "",
    notes: "",
  };
}

export function exampleQuote(): Quote {
  return {
    kind: "misura",
    title: "Tinteggiatura appartamento",
    client: "Giulia Rossi",
    rooms: [{
      ...newRoom(1, "myllo-example-living-room"),
      name: "Soggiorno",
      width: "4",
      length: "5",
      height: "2,70",
      openings: "3,57",
      rate: "12,50",
    }],
    amount: "",
    includes: "Protezione del pavimento e tinteggiatura delle pareti con due mani.",
    excludes: "Rasatura completa delle pareti.",
    notes: "Verificare il campione colore con la luce del pomeriggio.",
  };
}

function hasStrings(value: object, keys: string[]) {
  return keys.every((key) => typeof (value as Record<string, unknown>)[key] === "string");
}

export function isQuoteDraft(value: unknown): value is Quote {
  if (!value || typeof value !== "object") return false;
  const quote = value as Partial<Quote>;
  return (quote.kind === "misura" || quote.kind === "corpo")
    && hasStrings(quote, ["title", "client", "amount", "includes", "excludes", "notes"])
    && (quote.clientId === undefined || typeof quote.clientId === "string")
    && (quote.site === undefined || typeof quote.site === "string")
    && Array.isArray(quote.rooms) && quote.rooms.every((room) => (
      room && typeof room === "object"
      && hasStrings(room, ["id", "name", "width", "length", "height", "openings", "rate"])
      && (room.ceilingRate === undefined || typeof room.ceilingRate === "string")
    )) && (quote.workItems === undefined || (
      Array.isArray(quote.workItems) && quote.workItems.every((item) => (
        item && typeof item === "object" && hasStrings(item, ["id", "name", "unit", "rate", "quantity"])
      ))
    ));
}

function isDraft(value: unknown): value is Omit<Draft, "resumeAt"> & { resumeAt?: unknown } {
  if (!value || typeof value !== "object") return false;
  const { id, quote } = value as Partial<Draft>;
  return typeof id === "string" && isQuoteDraft(quote);
}

function sampleDrafts(): Draft[] {
  return [{ id: "myllo-example-quote", quote: exampleQuote() }];
}

function readDrafts(): Draft[] {
  const saved = localStorage.getItem(draftKey);
  if (saved === null) return sampleDrafts();

  const value: unknown = JSON.parse(saved);
  if (!Array.isArray(value)) throw new Error("Invalid draft storage");
  if (!value.length) return sampleDrafts();

  const drafts = value.filter(isDraft);
  if (!drafts.length) throw new Error("No readable drafts in storage");
  return drafts.map(({ id, quote, resumeAt }) => ({
    id,
    quote,
    resumeAt: typeof resumeAt === "string" ? resumeAt : undefined,
  }));
}

export function loadDrafts(fallback?: Draft[]): Draft[] {
  try {
    return readDrafts();
  } catch {
    return fallback ?? sampleDrafts();
  }
}

export async function saveDraftChange(change: DraftChange): Promise<Draft[]> {
  function save() {
    const drafts = change(readDrafts());
    localStorage.setItem(draftKey, JSON.stringify(drafts));
    return drafts;
  }

  // Serialize the read and write across tabs that share the same storage.
  return navigator.locks ? navigator.locks.request(draftKey, save) : save();
}
