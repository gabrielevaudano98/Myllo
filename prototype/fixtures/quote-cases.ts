import type { Quote } from "../src/quote.ts";

type QuoteCase = { name: string; quote: Quote; expectedLines: number[]; expectedTotal: number };

export const interior: QuoteCase = {
  name: "Appartamento con due stanze",
  quote: {
    kind: "misura",
    title: "Tinteggiatura appartamento",
    client: "Cliente dimostrativo - esempio fittizio",
    rooms: [
      { id: "soggiorno", name: "Soggiorno", width: "4", length: "5", height: "2,70", openings: "3,57", rate: "12,50", surface: "entrambi", ceilingRate: "8" },
      { id: "camera", name: "Camera", width: "3,20", length: "4", height: "2,70", openings: "1,89", rate: "10" },
    ],
    workItems: [{ id: "protezione", name: "Protezione pavimento", unit: "m²", quantity: "9", rate: "2,50" }],
    amount: "",
    includes: "Tinteggiatura a due mani negli ambienti indicati e protezione del pavimento nelle zone di intervento.",
    excludes: "Rasatura integrale delle pareti e tinteggiatura del soffitto della camera.",
    notes: "Promemoria interno: verificare il supporto prima di iniziare.",
  },
  expectedLines: [72288, 36990, 2250],
  expectedTotal: 111528,
};

export const revisedInterior: QuoteCase = {
  name: "Appartamento con detrazione corretta",
  quote: {
    ...interior.quote,
    rooms: interior.quote.rooms.map((room) => room.id === "soggiorno" ? { ...room, openings: "2,00" } : room),
  },
  expectedLines: [74250, 36990, 2250],
  expectedTotal: 113490,
};

export const fixed: QuoteCase = {
  name: "Ripresa del disimpegno a forfait",
  quote: {
    kind: "corpo",
    title: "Ripresa di un disimpegno",
    client: "Cliente dimostrativo - esempio fittizio",
    rooms: [],
    amount: "325,50",
    includes: "Stuccatura di piccoli fori e ripresa della tinteggiatura del disimpegno.",
    excludes: "Riparazione di infiltrazioni e tinteggiatura di altre stanze.",
    notes: "Promemoria interno: confermare l’orario con il cliente.",
  },
  expectedLines: [32550],
  expectedTotal: 32550,
};

export const decorative: QuoteCase = {
  name: "Parete decorativa con campione interno",
  quote: {
    kind: "corpo",
    title: "Preparazione del supporto",
    client: "Cliente dimostrativo - esempio fittizio",
    rooms: [],
    amount: "85",
    workItems: [{ id: "parete-accento", name: "Finitura decorativa a calce", unit: "m²", quantity: "10,80", rate: "32" }],
    includes: "Finitura a calce opaca ad effetto nuvolato sulla parete d’accento.",
    excludes: "Rasatura integrale e interventi sulle altre pareti.",
    notes: "CAMPIONE INTERNO L-07. Controllare la tinta con la luce del pomeriggio.",
  },
  expectedLines: [8500, 34560],
  expectedTotal: 43060,
};

export const exterior: QuoteCase = {
  name: "Facciata con due lati e protezione perimetrale",
  quote: {
    kind: "corpo",
    title: "Protezione perimetrale",
    client: "Cliente dimostrativo - esempio fittizio",
    rooms: [],
    amount: "210",
    workItems: [
      { id: "facciata-nord", name: "Tinteggiatura lato nord", unit: "m²", quantity: "56", rate: "18" },
      { id: "facciata-sud", name: "Tinteggiatura lato sud", unit: "m²", quantity: "46", rate: "18" },
    ],
    includes: "Protezione perimetrale e finitura esterna dei due lati indicati.",
    excludes: "Ponteggi, noleggio di piattaforme e ripristini del supporto.",
    notes: "Promemoria interno: verificare l’accesso sul lato nord.",
  },
  expectedLines: [21000, 100800, 82800],
  expectedTotal: 204600,
};

export const quoteCases = [interior, revisedInterior, decorative, exterior, fixed];
