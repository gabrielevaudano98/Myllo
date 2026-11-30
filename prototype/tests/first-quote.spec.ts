import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const listino = fileURLToPath(new URL("./fixtures/listino.xlsx", import.meta.url));

async function mapColumns(page: Page) {
  await page.getByRole("combobox", { name: "Descrizione", exact: true }).selectOption("0");
  await page.getByRole("combobox", { name: "Unità di misura", exact: true }).selectOption("1");
  await page.getByRole("combobox", { name: "Prezzo unitario", exact: true }).selectOption("2");
}

test("indica il primo prezzo dal preventivo e conserva la bozza con il listino ancora vuoto", async ({ page }) => {
  test.setTimeout(45_000);
  await page.goto("/");
  await page.getByRole("button", { name: /^A misura / }).click();
  await page.getByRole("textbox", { name: "Nome del lavoro" }).fill("Pareti del soggiorno");
  await page.getByRole("button", { name: "Dal listino per le pareti" }).click();
  const query = page.getByRole("textbox", { name: "Cerca una lavorazione" });
  await query.fill("non esiste");
  await expect(page.getByRole("status").filter({ hasText: "Nessuna lavorazione trovata." })).toBeVisible();
  await query.fill("pareti");
  await query.press("Tab");
  await page.getByRole("button", { name: /^Tinteggiatura pareti .*Imposta prezzo/ }).click();
  const price = page.getByRole("textbox", { name: "Prezzo unitario (€)" });
  await price.fill("12,345");
  await price.press("Tab");
  await page.getByRole("button", { name: "Usa nel preventivo" }).click();
  await expect(page.getByRole("alert")).toContainText("al massimo due decimali");
  await price.fill("12,40");
  await price.press("Tab");
  await expect(page.getByRole("checkbox", { name: "Salva anche nel listino" })).not.toBeChecked();
  await page.getByRole("button", { name: "Usa nel preventivo" }).click();
  await expect(page.getByRole("textbox", { name: "Prezzo pareti (€/m²)" })).toHaveValue("12,40");
  await expect(page.getByText("Bozza salvata su questo dispositivo")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: /Pareti del soggiorno.*Riprendi bozza/ }).click();
  await expect(page.getByRole("textbox", { name: "Prezzo pareti (€/m²)" })).toHaveValue("12,40");
  await page.getByRole("button", { name: "Dal listino per le pareti" }).click();
  await expect(page.getByRole("button", { name: /^Tinteggiatura pareti .*Imposta prezzo/ })).toBeVisible();
});

test("importa un Excel nel primo forfait, segnala righe scartate e impedisce una seconda copia", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await page.getByRole("button", { name: /^A corpo / }).click();
  await page.getByRole("textbox", { name: "Nome del lavoro" }).fill("Ripresa in facciata");
  await page.getByRole("button", { name: "Scegli o aggiungi cliente" }).click();
  const client = page.getByRole("textbox", { name: "Nome o ragione sociale" });
  await client.fill("Cliente di prova");
  await client.press("Tab");
  await page.getByRole("button", { name: "Aggiungi cliente" }).click();
  await page.getByRole("button", { name: "Dal listino per il lavoro a corpo" }).click();
  await page.getByRole("button", { name: "Importa Excel" }).click();

  const file = page.locator('input[type="file"]');
  await file.setInputFiles({ name: "corrotto.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from("File di prova") });
  await expect(page.getByRole("alert")).toContainText("Impossibile leggere il file Excel");
  await file.setInputFiles(listino);
  const sheet = page.getByRole("combobox", { name: "Foglio" });
  await expect(sheet).toHaveValue("1");
  await sheet.selectOption("0");
  await expect(page.getByRole("status").filter({ hasText: "Il foglio selezionato è vuoto." })).toBeVisible();
  await sheet.selectOption("1");
  await mapColumns(page);
  const review = page.getByRole("list", { name: "Righe del foglio" });
  await expect(review).toContainText("Unità mancante o non riconosciuta.");
  await expect(review).toContainText("Prezzo mancante o non valido.");
  await expect(review).toContainText("Duplicato nel foglio.");
  await expect(review).toContainText("Aggiunge il prezzo alla voce esistente");
  await expect(review).toContainText(/1\.?234,56/);
  await page.getByRole("button", { name: "Importa 3 voci" }).click();
  await expect(page.getByRole("status").filter({ hasText: "3 voci salvate nel listino." })).toBeVisible();

  await file.setInputFiles(listino);
  await mapColumns(page);
  await expect(review.getByText("Già nel listino.")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Importa 0 voci" })).toBeDisabled();
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: /^Ripresa facciata .*320,50/ }).click();
  await expect(page.getByRole("textbox", { name: "Importo a corpo (€)" })).toHaveValue("320,5");
  await page.getByRole("button", { name: "Apri anteprima" }).click();
  await expect(page.getByRole("article", { name: "Documento per il cliente" })).toContainText("320,50 €");
});
