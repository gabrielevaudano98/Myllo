export function hundredths(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,6}([,.]\d{0,2})?$/.test(trimmed)) return null;
  const [integer, decimals = ""] = trimmed.split(/[,.]/);
  return Number(integer) * 100 + Number(decimals.padEnd(2, "0"));
}

export function priceInCents(quantity: number, rate: number): number {
  // Both inputs are in hundredths. Round the line amount once, at the cent.
  return Number((BigInt(quantity) * BigInt(rate) + 50n) / 100n);
}

const money = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });

export function formatMoney(cents: number) {
  return money.format(cents / 100);
}
