import type { PriceEntry } from "./price-book.ts";
import { formatMoney, hundredths, priceInCents } from "./pricing.ts";

export type QuoteKind = "misura" | "corpo";
export type PdfFormat = "sintetico" | "dettagliato";
export type RoomSurface = "pareti" | "soffitto" | "entrambi";

export type Room = {
  id: string;
  name: string;
  width: string;
  length: string;
  height: string;
  openings: string;
  rate: string;
  surface?: RoomSurface;
  ceilingRate?: string;
};

export type Quote = {
  kind: QuoteKind;
  title: string;
  client: string;
  clientId?: string;
  site?: string;
  rooms: Room[];
  amount: string;
  includes: string;
  excludes: string;
  notes: string;
  workItems?: WorkItem[];
};

export type WorkItem = Pick<PriceEntry, "name" | "unit" | "rate"> & { id: string; quantity: string };

type SurfaceEstimate = { area: number; rate: number; cents: number };
type WallsEstimate = SurfaceEstimate & { gross: number; openings: number };
type RoomEstimate = { walls: WallsEstimate | null; ceiling: SurfaceEstimate | null; total: number };
type WorkItemEstimate = { rate: number; quantity: number; cents: number };
type QuoteLine = { title: string; details?: string[]; cents: number };
type FieldError = { field: string; message: string };
export type QuoteIssue = { field?: string; message: string };

const invalidPrice = "Inserisci un prezzo con al massimo due decimali.";

function priceSurface(area: number, rate: number): SurfaceEstimate {
  return { area, rate, cents: priceInCents(area, rate) };
}

function estimateWalls(room: Room, width: number, length: number): WallsEstimate | FieldError {
  const height = hundredths(room.height);
  if (!height || height > 10_000) return { field: "height", message: "Inserisci un’altezza da 0,01 a 100 m." };

  const openings = hundredths(room.openings || "0");
  if (openings === null) return { field: "openings", message: "Inserisci i m² da sottrarre, con al massimo due decimali." };

  const gross = Math.round(2 * (width + length) * height / 100);
  if (gross <= 0) return { field: "height", message: "Le misure devono dare almeno 0,01 m² di pareti." };
  const area = gross - openings;
  if (area <= 0) return { field: "openings", message: `Le aperture devono essere inferiori a ${formatArea(gross)} di pareti lorde.` };

  const rate = hundredths(room.rate);
  if (rate === null) return { field: "rate", message: invalidPrice };
  return { ...priceSurface(area, rate), gross, openings };
}

function estimateCeiling(room: Room, width: number, length: number): SurfaceEstimate | FieldError {
  const area = Math.round(width * length / 100);
  if (area <= 0) return { field: "length", message: "Le misure devono dare almeno 0,01 m² di soffitto." };

  const rate = hundredths(room.ceilingRate ?? "");
  if (rate === null) return { field: "ceilingRate", message: invalidPrice };
  return priceSurface(area, rate);
}

export function roomSurface(room: Room): RoomSurface {
  return room.surface === "soffitto" || room.surface === "entrambi" ? room.surface : "pareti";
}

function estimateRoom(room: Room): RoomEstimate | FieldError {
  const width = hundredths(room.width);
  if (!width || width > 100_000) return { field: "width", message: "Inserisci una larghezza da 0,01 a 1000 m." };
  const length = hundredths(room.length);
  if (!length || length > 100_000) return { field: "length", message: "Inserisci una lunghezza da 0,01 a 1000 m." };

  const surface = roomSurface(room);
  const walls = surface === "soffitto" ? null : estimateWalls(room, width, length);
  if (walls && "field" in walls) return walls;
  const ceiling = surface === "pareti" ? null : estimateCeiling(room, width, length);
  if (ceiling && "field" in ceiling) return ceiling;

  return { walls, ceiling, total: (walls?.cents ?? 0) + (ceiling?.cents ?? 0) };
}

export function calculateRoom(room: Room): RoomEstimate | null {
  const result = estimateRoom(room);
  return "field" in result ? null : result;
}

function describeSurface(label: string, estimate: SurfaceEstimate) {
  return `${label}: ${formatArea(estimate.area)} × ${formatMoney(estimate.rate)}/m² = ${formatMoney(estimate.cents)}`;
}

function baseQuoteLines(quote: Quote): QuoteLine[] {
  if (quote.kind === "corpo") {
    const amount = hundredths(quote.amount);
    return amount === null ? [] : [{ title: quote.title || "Importo a corpo", cents: amount }];
  }

  return quote.rooms.flatMap((room) => {
    const result = calculateRoom(room);
    if (!result) return [];

    const details = [];
    if (result.walls) details.push(describeSurface("Pareti", result.walls));
    if (result.ceiling) details.push(describeSurface("Soffitto", result.ceiling));
    return [{ title: room.name || "Ambiente", details, cents: result.total }];
  });
}

export function workItemFromPrice(entry: PriceEntry, id: string): WorkItem {
  const quantity = entry.unit === "m²" || entry.unit === "m" ? "" : "1";
  return { id, name: entry.name, unit: entry.unit, rate: entry.rate, quantity };
}

function estimateWorkItem(item: WorkItem): WorkItemEstimate | FieldError {
  const quantity = item.unit === "corpo" ? 100 : hundredths(item.quantity);
  if (!quantity || (item.unit === "pz" && quantity % 100 !== 0)) {
    const message = item.unit === "pz" ? "Inserisci un numero intero di pezzi maggiore di zero." : "Inserisci una quantità maggiore di zero, con al massimo due decimali.";
    return { field: "quantity", message };
  }
  const rate = hundredths(item.rate);
  if (rate === null) return { field: "rate", message: invalidPrice };
  return { rate, quantity, cents: priceInCents(quantity, rate) };
}

export function calculateWorkItem(item: WorkItem) {
  const result = estimateWorkItem(item);
  return "field" in result ? null : result;
}

const quantityFormat = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });

export function quoteLines(quote: Quote): QuoteLine[] {
  const extras = (quote.workItems ?? []).flatMap((item) => {
    const result = calculateWorkItem(item);
    if (!result) return [];
    const detail = item.unit === "corpo"
      ? "A corpo"
      : `${quantityFormat.format(result.quantity / 100)} ${item.unit} × ${formatMoney(result.rate)}/${item.unit}`;
    return [{ title: item.name, details: [detail], cents: result.cents }];
  });
  return [...baseQuoteLines(quote), ...extras];
}

export function quoteDocument(quote: Quote, format: PdfFormat) {
  const lines = quoteLines(quote).map(({ title, cents, details }) => ({
    title,
    cents,
    details: format === "dettagliato" ? details : undefined,
  }));
  return {
    title: quote.title,
    client: quote.client,
    kind: quote.kind,
    includes: quote.includes,
    excludes: quote.excludes,
    lines,
    total: lines.reduce((sum, line) => sum + line.cents, 0),
  };
}

export function validateQuote(quote: Quote): QuoteIssue | null {
  if (!quote.title.trim()) return { field: "title", message: "Inserisci il nome del lavoro." };
  if (!quote.client.trim()) return { field: "client", message: "Inserisci il nome del cliente." };
  let total = 0;
  if (quote.kind === "corpo") {
    total = hundredths(quote.amount) ?? 0;
    if (!total) return { field: "amount", message: "Inserisci un importo maggiore di zero, con al massimo due decimali." };
  } else {
    if (!quote.rooms.length) return { message: "Aggiungi almeno un ambiente." };
    for (const [index, room] of quote.rooms.entries()) {
      const prefix = `ambiente:${room.id}`;
      if (!room.name.trim()) return { field: `${prefix}:name`, message: `Inserisci il nome dell’ambiente ${index + 1}.` };
      const result = estimateRoom(room);
      if ("field" in result) return { field: `${prefix}:${result.field}`, message: result.message };
      total += result.total;
    }
  }
  for (const item of quote.workItems ?? []) {
    const result = estimateWorkItem(item);
    if ("field" in result) return { field: `voce:${item.id}:${result.field}`, message: result.message };
    total += result.cents;
  }
  return Number.isSafeInteger(total) ? null : { message: "L’importo complessivo supera il limite di calcolo." };
}

export function formatArea(hundredthsOfSquareMetre: number) {
  return `${new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2 }).format(hundredthsOfSquareMetre / 100)} m²`;
}
