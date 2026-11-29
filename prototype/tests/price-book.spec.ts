import { expect, test, type Page } from "@playwright/test";

async function saveWallsRate(page: Page, rate: string) {
  await page.getByRole("button", { name: "Listino", exact: true }).click();
  await page.getByRole("button", { name: /^Tinteggiatura pareti / }).click();
  const price = page.getByRole("textbox", { name: "Prezzo unitario (€)" });
  await price.fill(rate);
  await price.press("Tab");
  await page.getByRole("button", { name: "Salva nel listino" }).click();
  await expect(page.getByRole("heading", { name: "Listino", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Indietro" }).click();
}

test("riusa il prezzo del listino e mantiene il prezzo della bozza dopo un aggiornamento", async ({ page }) => {
  test.setTimeout(30_000);
  await page.goto("/");
  await saveWallsRate(page, "13,50");

  const resume = page.getByRole("button", { name: /Tinteggiatura appartamento.*Riprendi bozza/ });
  const room = page.getByRole("group", { name: "Ambiente 1" });
  await resume.click();
  await room.getByRole("button", { name: "Dal listino per le pareti" }).click();
  await page.getByRole("button", { name: /^Tinteggiatura pareti .*13,50/ }).click();
  await expect(room.getByRole("textbox", { name: "Prezzo pareti (€/m²)" })).toHaveValue("13,50");
  await page.getByRole("button", { name: "Indietro" }).click();
  await saveWallsRate(page, "14,00");

  await page.reload();
  await resume.click();
  await expect(room.getByRole("textbox", { name: "Prezzo pareti (€/m²)" })).toHaveValue("13,50");
  await page.getByRole("button", { name: "Apri anteprima" }).click();
  await expect(page.getByRole("article", { name: "Documento per il cliente" })).toContainText("607,91 €");
});
