import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(new URL("../../prototype/package.json", import.meta.url));
const { chromium, expect } = require("@playwright/test");
const endpoint = "http://127.0.0.1:9223";
await expect.poll(async () => {
  try {
    const response = await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(1_000) });
    return response.ok && Boolean((await response.json()).webSocketDebuggerUrl);
  } catch {
    return false;
  }
}, { message: "Attesa dell’avvio del WebView2", timeout: 30_000 }).toBe(true);
const browser = await chromium.connectOverCDP(endpoint, { timeout: 15_000 });

try {
  const [context] = browser.contexts();
  const page = context.pages()[0] ?? await context.waitForEvent("page", { timeout: 15_000 });
  await expect(page).toHaveURL(/^https?:\/\/tauri\.localhost\//);
  await expect(page).toHaveTitle("Myllo · Preventivi");

  await page.getByRole("button", { name: /^A corpo / }).click();
  const title = page.getByRole("textbox", { name: "Nome del lavoro" });
  const amount = page.getByRole("textbox", { name: "Importo a corpo (€)" });
  await title.fill("Ripresa disimpegno");
  await page.getByRole("textbox", { name: "Cliente", exact: true }).fill("Cliente di prova");
  await page.getByRole("textbox", { name: "Note interne" }).fill("Campione da provare a luce naturale");
  await amount.fill("325,50");
  await amount.press("Tab");
  await expect(page.getByRole("status")).toHaveText("Bozza salvata su questo dispositivo");

  await context.setOffline(true);
  await title.fill("Ripresa disimpegno offline");
  await title.press("Tab");
  await expect(page.getByRole("status")).toHaveText("Bozza salvata su questo dispositivo. Sei offline.");
  await context.setOffline(false);
  await page.reload();
  await page.getByRole("button", { name: /Ripresa disimpegno offline.*Riprendi bozza/ }).click();
  await expect(amount).toHaveValue("325,50");
  await page.getByRole("button", { name: "Apri anteprima" }).click();
  await expect(page.getByRole("article", { name: "Documento per il cliente" })).toContainText("325,50 €");
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 12_000 }),
    page.getByRole("button", { name: "Scarica PDF" }).click(),
  ]);
  const pdf = await readFile(await download.path(), "latin1");
  expect(pdf).toMatch(/^%PDF-/);
  expect(pdf).toContain("325,50");
  expect(pdf).not.toContain("Campione da provare a luce naturale");
  console.log("WebView2: caricamento, salvataggio offline, riapertura e download del PDF da 325,50 € verificati.");
} finally {
  await browser.close();
}
