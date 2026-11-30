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

function isDraft(value: unknown): value is Omit<Draft, "resumeAt"> & { resumeAt?: unknown } {
  if (!value || typeof value !== "object") return false;
  const { id, quote } = value as Partial<Draft>;
  return typeof id === "string" && !!quote && typeof quote === "object"
    && (quote.kind === "misura" || quote.kind === "corpo")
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

export function loadDrafts(): Draft[] {
  try {
    const saved = localStorage.getItem(draftKey);
    if (saved) {
      const value: unknown = JSON.parse(saved);
      const drafts = Array.isArray(value) ? value.filter(isDraft) : [];
      if (drafts.length) return drafts.map(({ id, quote, resumeAt }) => ({
        id,
        quote,
        resumeAt: typeof resumeAt === "string" ? resumeAt : undefined,
      }));
    }
  } catch {
    // The sample remains available when local storage cannot be opened.
  }
  return [{ id: "myllo-example-quote", quote: exampleQuote() }];
}

export async function saveDraftChange(change: DraftChange): Promise<void> {
  function save() {
    const drafts = change(loadDrafts());
    localStorage.setItem(draftKey, JSON.stringify(drafts));
  }

  // Serialize the read and write across tabs that share the same storage.
  return navigator.locks ? navigator.locks.request(draftKey, save) : save();
}
