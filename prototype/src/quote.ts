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
type QuoteLine = { title: string; details?: string[]; cents: number };

function priceSurface(area: number, rate: number): SurfaceEstimate {
  return { area, rate, cents: priceInCents(area, rate) };
}

function calculateWalls(room: Room, width: number, length: number): WallsEstimate | null {
  const height = hundredths(room.height);
  const openings = hundredths(room.openings || "0");
  const rate = hundredths(room.rate);
  if (!height || height > 10_000 || openings === null || rate === null) return null;

  const gross = Math.round(2 * (width + length) * height / 100);
  const area = gross - openings;
  if (area <= 0) return null;
  return { ...priceSurface(area, rate), gross, openings };
}

function calculateCeiling(room: Room, width: number, length: number): SurfaceEstimate | null {
  const rate = hundredths(room.ceilingRate ?? "");
  const area = Math.round(width * length / 100);
  if (area <= 0 || rate === null) return null;
  return priceSurface(area, rate);
}

export function roomSurface(room: Room): RoomSurface {
  return room.surface === "soffitto" || room.surface === "entrambi" ? room.surface : "pareti";
}

export function calculateRoom(room: Room): RoomEstimate | null {
  const width = hundredths(room.width);
  const length = hundredths(room.length);
  if (!width || !length || width > 100_000 || length > 100_000) return null;

  const surface = roomSurface(room);
  const walls = surface === "soffitto" ? null : calculateWalls(room, width, length);
  const ceiling = surface === "pareti" ? null : calculateCeiling(room, width, length);
  if ((surface !== "soffitto" && !walls) || (surface !== "pareti" && !ceiling)) return null;

  return { walls, ceiling, total: (walls?.cents ?? 0) + (ceiling?.cents ?? 0) };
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

export function calculateWorkItem(item: WorkItem) {
  const rate = hundredths(item.rate);
  const quantity = item.unit === "corpo" ? 100 : hundredths(item.quantity);
  if (!quantity || rate === null || (item.unit === "pz" && quantity % 100 !== 0)) return null;
  return { rate, quantity, cents: priceInCents(quantity, rate) };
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

export function validateQuote(quote: Quote): string | null {
  if (!quote.title.trim()) return "Inserisci il nome del lavoro.";
  if (!quote.client.trim()) return "Inserisci il nome del cliente.";
  let total = 0;
  if (quote.kind === "corpo") {
    total = hundredths(quote.amount) ?? 0;
    if (!total) return "Inserisci un importo maggiore di zero.";
  } else {
    if (!quote.rooms.length) return "Aggiungi almeno un ambiente.";
    for (const [index, room] of quote.rooms.entries()) {
      const name = room.name.trim();
      if (!name) return `Inserisci il nome dell’ambiente ${index + 1}.`;
      const result = calculateRoom(room);
      if (!result) return `${name}: controlla misure, detrazioni e prezzi delle superfici selezionate.`;
      total += result.total;
    }
  }
  for (const item of quote.workItems ?? []) {
    const result = calculateWorkItem(item);
    if (!result) return `${item.name}: controlla quantità e prezzo.`;
    total += result.cents;
  }
  return Number.isSafeInteger(total) ? null : "L’importo complessivo supera il limite di calcolo.";
}

export function formatArea(hundredthsOfSquareMetre: number) {
  return `${new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2 }).format(hundredthsOfSquareMetre / 100)} m²`;
}
