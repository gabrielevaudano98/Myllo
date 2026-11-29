import { expect, test, type Page } from "@playwright/test";

async function addFixedLine(page: Page, name: string, amount: string, saveForLater: boolean) {
  await page.getByRole("button", { name: "Crea una voce" }).click();
  await page.getByRole("textbox", { name: "Nome della lavorazione" }).fill(name);
  await page.getByRole("combobox", { name: "Unità di misura" }).selectOption("corpo");
  const price = page.getByRole("textbox", { name: "Importo a corpo (€)" });
  await price.fill(amount);
  await price.press("Tab");
  const save = page.getByRole("checkbox", { name: "Salva anche nel listino" });
  await expect(save).not.toBeChecked();
  if (saveForLater) await save.check();
  await page.getByRole("button", { name: "Aggiungi al preventivo" }).click();
  await expect(page.getByRole("group", { name, exact: true })).toBeVisible();
}

test("crea due voci nel preventivo e salva nel listino solo quella scelta", async ({ page }) => {
  test.setTimeout(40_000);
  await page.goto("/");
  await page.getByRole("button", { name: /^A corpo / }).click();
  await page.getByRole("textbox", { name: "Nome del lavoro" }).fill("Piccola ripresa");
  await page.getByRole("textbox", { name: "Cliente", exact: true }).fill("Cliente prova");
  const basePrice = page.getByRole("textbox", { name: "Importo a corpo (€)" });
  await basePrice.fill("200");
  await basePrice.press("Tab");

  await addFixedLine(page, "Ritocco una tantum", "25,50", false);
  await addFixedLine(page, "Scarico attrezzatura", "15", true);
  await page.getByRole("button", { name: "Apri anteprima" }).click();
  const document = page.getByRole("article", { name: "Documento per il cliente" });
  await expect(document).toContainText("Ritocco una tantum");
  await expect(document).toContainText("Scarico attrezzatura");
  await expect(document).toContainText("240,50 €");

  await page.reload();
  await page.getByRole("button", { name: "Listino", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Scarico attrezzatura .*15,00/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Ritocco una tantum / })).toHaveCount(0);
});
