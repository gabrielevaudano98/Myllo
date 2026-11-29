import type { Quote, QuoteKind, Room } from "./quote";

export type Draft = { id: string; quote: Quote };

export const draftKey = "myllo-prototype-draft-v1";

export function newRoom(number: number): Room {
  return {
    id: crypto.randomUUID(),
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
      ...newRoom(1),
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

export function loadDrafts(): Draft[] {
  try {
    const saved = localStorage.getItem(draftKey);
    if (saved) {
      const value: Draft[] = JSON.parse(saved);
      if (
        Array.isArray(value) && value.length
        && value.every(({ id, quote }) => (
          typeof id === "string" && quote
          && (quote.kind === "misura" || quote.kind === "corpo")
          && Array.isArray(quote.rooms) && typeof quote.title === "string"
        ))
      ) return value;
    }
  } catch {
    // The sample remains available when local storage cannot be opened.
  }
  return [{ id: crypto.randomUUID(), quote: exampleQuote() }];
}
