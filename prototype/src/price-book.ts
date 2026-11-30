import { hundredths } from "./pricing.ts";

export const priceCategories = ["Tinteggiatura", "Preparazione", "Protezione", "Finiture"] as const;
export const priceUnits = ["m²", "m", "pz", "corpo"] as const;

export type PriceCategory = typeof priceCategories[number];
export type PriceUnit = typeof priceUnits[number];
export type PriceEntry = { id: string; name: string; category: string; unit: PriceUnit; rate: string };

export const maxConnectedImport = 500;

export function priceKey({ name, unit }: Pick<PriceEntry, "name" | "unit">) {
  return `${name.trim().replace(/\s+/g, " ").normalize("NFKC").toLocaleLowerCase("it-IT")}|${unit}`;
}

const seeds: Omit<PriceEntry, "rate">[] = [
  { id: "pareti", name: "Tinteggiatura pareti", category: "Tinteggiatura", unit: "m²" },
  { id: "soffitto", name: "Tinteggiatura soffitto", category: "Tinteggiatura", unit: "m²" },
  { id: "ritocchi", name: "Intervento di ritocco", category: "Tinteggiatura", unit: "corpo" },
  { id: "rasatura", name: "Rasatura localizzata", category: "Preparazione", unit: "m²" },
  { id: "protezioni", name: "Protezione pavimento", category: "Protezione", unit: "m²" },
  { id: "battiscopa", name: "Verniciatura battiscopa", category: "Finiture", unit: "m" },
  { id: "porte", name: "Verniciatura porta", category: "Finiture", unit: "pz" },
];

export const priceBookKey = "myllo-prototype-price-book-v1";

function isPriceEntry(value: unknown): value is PriceEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<PriceEntry>;
  return typeof entry.id === "string" && typeof entry.name === "string" && !!entry.name.trim()
    && priceCategories.some((category) => category === entry.category)
    && priceUnits.some((unit) => unit === entry.unit)
    && typeof entry.rate === "string" && (entry.rate === "" || hundredths(entry.rate) !== null);
}

export function loadPriceBook(): PriceEntry[] {
  try {
    const saved = localStorage.getItem(priceBookKey);
    if (saved !== null) {
      const entries: unknown = JSON.parse(saved);
      if (Array.isArray(entries) && entries.every(isPriceEntry)) return entries;
    }
  } catch {
    // Suggestions still work when no local list can be read.
  }
  return seeds.map((entry) => ({ ...entry, rate: "" }));
}

export async function changePriceBook<Result>(change: (current: PriceEntry[]) => { entries: PriceEntry[]; result: Result }) {
  function save() {
    const { entries, result } = change(loadPriceBook());
    localStorage.setItem(priceBookKey, JSON.stringify(entries));
    return result;
  }

  return navigator.locks ? navigator.locks.request(priceBookKey, save) : save();
}

export function savePriceEntry(entry: PriceEntry) {
  return changePriceBook((entries) => {
    const index = entries.findIndex((item) => item.id === entry.id);
    if (index < 0) entries.push(entry);
    else entries[index] = entry;
    return { entries, result: undefined };
  });
}
