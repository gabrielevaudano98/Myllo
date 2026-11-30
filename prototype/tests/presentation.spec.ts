import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { revisedInterior } from "../fixtures/quote-cases";
import { formatMoney } from "../src/pricing";

test("la home mobile porta allo stesso caso nell’editor e nel PDF scaricabile", async ({ page }) => {
  test.setTimeout(50_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const { quote, expectedTotal } = revisedInterior;
  const amount = formatMoney(expectedTotal);

  await page.goto("/presentazione/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Preventivi per imbianchini e decoratori.");
  await expect(page.getByRole("link", { name: "Apri il preventivatore" }).first()).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await page.getByRole("link", { name: "Esempio", exact: true }).click();
  const sample = page.getByRole("article", { name: "Preventivo di esempio" });
  await expect(sample).toContainText(quote.title);
  await expect(sample).toContainText(amount);
  await sample.getByText("Misure, inclusioni ed esclusioni").click();
  await expect(sample.getByText("Aperture sottratte 2,00 m²")).toBeVisible();
  await expect(sample).toContainText(quote.excludes);
  await expect(sample).not.toContainText(quote.notes);

  const [pdf] = await Promise.all([
    page.waitForEvent("download", { timeout: 12_000 }),
    page.getByRole("button", { name: "Scarica il PDF di esempio" }).click(),
  ]);
  expect(pdf.suggestedFilename()).toBe("preventivo-tinteggiatura-appartamento-dettagliato.pdf");
  const file = await readFile(await pdf.path(), "latin1");
  expect(file).toMatch(/^%PDF-/);
  expect(file).toContain(amount.replace(/[\s€]/g, ""));
  expect(file).not.toContain("Promemoria interno");

  await page.getByRole("link", { name: "Prova il caso in Myllo" }).click();
  await expect(page).toHaveURL(/\?esempio=interni$/);
  await page.getByRole("button", { name: "Apri la bozza di esempio" }).click();
  await expect(page.getByRole("group", { name: "Ambiente 2" })).toContainText("Importo ambiente");
  await page.getByRole("button", { name: "Apri anteprima" }).click();
  const preview = page.getByRole("article", { name: "Documento per il cliente" });
  await expect(preview).toContainText(amount);
  await expect(preview).toContainText("Protezione pavimento");
  await expect(preview).not.toContainText(quote.notes);
});
