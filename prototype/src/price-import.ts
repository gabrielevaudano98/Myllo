import type { CellValue, Row, Sheet, SheetData } from "read-excel-file/browser";
import { changePriceBook, type PriceCategory, type PriceEntry, type PriceUnit } from "./price-book.ts";
import { hundredths } from "./pricing.ts";

export const priceImportColumns = { name: "Descrizione", unit: "Unità di misura", rate: "Prezzo unitario" } as const;
export type PriceImportField = keyof typeof priceImportColumns;
export type PriceImportMapping = Record<PriceImportField, number>;
export type PriceSheet = Sheet;
type DraftPrice = Pick<PriceEntry, "name" | "unit" | "rate">;
type PriceImportRow = {
  row: number;
  name: string;
} & (
  | { status: "new" | "fill"; price: DraftPrice; existing?: PriceEntry }
  | { status: "duplicate" | "invalid"; reason: string }
);

const aliases: Record<PriceImportField, string[]> = {
  name: ["descrizione", "lavorazione", "nome", "articolo", "voce"],
  unit: ["unita", "unitadimisura", "um", "udm"],
  rate: ["prezzo", "prezzounitario", "costounitario", "tariffa", "importo"],
};

const unitAliases: Record<PriceUnit, string[]> = {
  "m²": ["m2", "mq", "metroquadro", "metriquadri", "metroquadrato", "metriquadrati"],
  m: ["m", "ml", "metro", "metri", "metrolineare", "metrilineari"],
  pz: ["pz", "pzi", "pezzo", "pezzi"],
  corpo: ["corpo", "acorpo", "forfait"],
};

function normalized(value: string) {
  return value.normalize("NFKD").toLocaleLowerCase("it-IT").replace(/[^a-z0-9]/g, "");
}

function priceKey({ name, unit }: Pick<PriceEntry, "name" | "unit">) {
  return `${name.trim().replace(/\s+/g, " ").normalize("NFKC").toLocaleLowerCase("it-IT")}|${unit}`;
}

function isBlank(cell?: CellValue | null) {
  return cell == null || (typeof cell === "string" && !cell.trim());
}

export function priceHeaderIndex(rows: SheetData) {
  return rows.findIndex((row) => row.some((cell) => !isBlank(cell)));
}

export function suggestPriceMapping(header: Row): PriceImportMapping {
  const names = header.map((cell) => normalized(String(cell ?? "")));
  return {
    name: names.findIndex((name) => aliases.name.includes(name)),
    unit: names.findIndex((name) => aliases.unit.includes(name)),
    rate: names.findIndex((name) => aliases.rate.includes(name)),
  };
}

export function validPriceMapping(mapping: PriceImportMapping) {
  return Object.values(mapping).every((index) => index >= 0) && new Set(Object.values(mapping)).size === 3;
}

function parseUnit(cell?: CellValue | null) {
  return typeof cell === "string"
    ? (Object.keys(unitAliases) as PriceUnit[]).find((unit) => unitAliases[unit].includes(normalized(cell)))
    : undefined;
}

function parseRate(cell?: CellValue | null) {
  if (typeof cell !== "number" && typeof cell !== "string") return null;
  const trimmed = String(cell).trim().replace(/(?:^€\s*|\s*€$)/gu, "");
  const amount = /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(trimmed) ? trimmed.replace(/\./g, "") : trimmed;
  return hundredths(amount) === null ? null : amount.replace(".", ",");
}

export function reviewPriceImport(rows: SheetData, mapping: PriceImportMapping, current: PriceEntry[]): PriceImportRow[] {
  if (!validPriceMapping(mapping)) return [];
  const header = priceHeaderIndex(rows);
  const saved = new Map<string, PriceEntry>();
  for (const entry of current) {
    const key = priceKey(entry);
    if (!saved.has(key) || entry.rate !== "") saved.set(key, entry);
  }
  const seen = new Set<string>();
  return rows.slice(header + 1).flatMap((cells, index): PriceImportRow[] => {
    if (cells.every(isBlank)) return [];
    const row = header + index + 2;
    const rawName = cells[mapping.name];
    const name = typeof rawName === "string" ? rawName.trim() : "";
    if (!name) return [{ row, name, status: "invalid", reason: "Descrizione mancante." }];
    const unit = parseUnit(cells[mapping.unit]);
    if (!unit) return [{ row, name, status: "invalid", reason: "Unità mancante o non riconosciuta." }];
    const rate = parseRate(cells[mapping.rate]);
    if (rate === null) return [{ row, name, status: "invalid", reason: "Prezzo mancante o non valido." }];

    const price = { name, unit, rate };
    const key = priceKey(price);
    if (seen.has(key)) return [{ row, name, status: "duplicate", reason: "Duplicato nel foglio." }];
    seen.add(key);
    const existing = saved.get(key);
    if (existing && existing.rate !== "") return [{ row, name, status: "duplicate", reason: "Già nel listino." }];
    return [{ row, name, price, existing, status: existing ? "fill" : "new" }];
  });
}

export function applyPriceImport(rows: SheetData, mapping: PriceImportMapping, category: PriceCategory) {
  return changePriceBook((current) => {
    const review = reviewPriceImport(rows, mapping, current);
    const updated = new Map<string, string>();
    const newEntries: PriceEntry[] = [];
    for (const entry of review) {
      if (entry.status === "fill" && entry.existing) updated.set(entry.existing.id, entry.price.rate);
      if (entry.status === "new") newEntries.push({ ...entry.price, category, id: crypto.randomUUID() });
    }
    return {
      entries: [...current.map((entry) => {
        const rate = updated.get(entry.id);
        return rate === undefined ? entry : { ...entry, rate };
      }), ...newEntries],
      result: newEntries.length + updated.size,
    };
  });
}

export async function openPriceWorkbook(file: File): Promise<PriceSheet[]> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Scegli un file Excel in formato .xlsx.");
  if (file.size > 5_000_000) throw new Error("Scegli un file Excel da 5 MB o meno.");
  if (!file.size) throw new Error("Il file è vuoto. Scegli un altro file.");
  try {
    const { default: readWorkbook } = await import("read-excel-file/browser");
    const sheets = await readWorkbook(file);
    if (!sheets.some(({ data }) => priceHeaderIndex(data) >= 0)) throw new Error();
    return sheets;
  } catch {
    throw new Error("Impossibile leggere il file Excel. Controlla che contenga un foglio con i dati e riprova.");
  }
}
