import { createRequire } from "node:module";

const require = createRequire(new URL("../../prototype/package.json", import.meta.url));
const { _android: android, expect } = require("@playwright/test");
const device = (await android.devices()).find((item) => item.serial() === "emulator-5554");
if (!device) throw new Error("Android test emulator unavailable");

try {
  const webview = await device.webView({ pkg: "it.myllo.tauriprobe" }, { timeout: 45_000 });
  const page = await webview.page();
  page.on("pageerror", (error) => console.error("Myllo Android WebView:", error.message));
  await expect(page).toHaveURL(/^https:\/\/tauri\.localhost\//);
  await expect(page).toHaveTitle("Myllo · Preventivi");
  expect(await page.evaluate(() => window.isSecureContext && typeof crypto.randomUUID === "function"))
    .toBe(true);

  // Keyboard activation avoids waiting for animation frames from the headless WebView.
  await page.getByRole("button", { name: /^A corpo / }).press("Enter");
  const title = page.getByRole("textbox", { name: "Nome del lavoro" });
  const amount = page.getByRole("textbox", { name: "Importo a corpo (€)" });
  await title.fill("Ripresa disimpegno");
  await page.getByRole("textbox", { name: "Cliente", exact: true }).fill("Cliente di prova");
  await page.getByRole("textbox", { name: "Note interne" }).fill("Campione da provare a luce naturale");
  await amount.fill("325,50");
  await amount.press("Tab");
  await expect(page.getByRole("status")).toHaveText("Bozza salvata su questo dispositivo");

  await page.context().setOffline(true);
  await title.fill("Ripresa disimpegno offline");
  await title.press("Tab");
  await expect(page.getByRole("status")).toHaveText("Bozza salvata su questo dispositivo. Sei offline.");
  await page.context().setOffline(false);
  await page.reload();
  await page.getByRole("button", { name: /Ripresa disimpegno offline.*Riprendi bozza/ }).press("Enter");
  await expect(amount).toHaveValue("325,50");
  await page.getByRole("button", { name: "Apri anteprima" }).press("Enter");
  const document = page.getByRole("article", { name: "Documento per il cliente" });
  await expect(document).toContainText("325,50 €");
  await expect(document).not.toContainText("Campione da provare a luce naturale");
  console.log("Android WebView: caricamento, salvataggio offline, riapertura e anteprima da 325,50 € verificati.");
} finally {
  await device.close();
}
