import { expect, test, type Page } from "@playwright/test";
import { clientKey } from "../src/quote-clients";

async function downloadFormats(page: Page, slug: string, total: string) {
  const document = page.getByRole("article", { name: "Documento per il cliente" });
  for (const [label, format] of [["Dettagliato", "dettagliato"], ["Sintetico", "sintetico"]]) {
    const choice = page.getByRole("button", { name: label, exact: true });
    await choice.click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(format === "sintetico"
      ? "Riepiloga le lavorazioni e gli importi."
      : "Mostra il calcolo delle voci con misure o quantità.")).toBeVisible();
    await expect(document).toContainText(total);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 10_000 }),
      page.getByRole("button", { name: "Scarica PDF" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`preventivo-${slug}-${format}.pdf`);
    await expect(page.getByText("PDF pronto per il download.")).toBeVisible();
  }
}

test("collega un nuovo cliente e ritrova il preventivo per cantiere dopo averlo riaperto", async ({ page }) => {
  test.setTimeout(55_000);
  await page.goto("/");
  await page.getByRole("button", { name: /^A corpo / }).click();
  await page.getByRole("textbox", { name: "Nome del lavoro" }).fill("Finitura dello studio");
  await page.getByRole("button", { name: "Scegli o aggiungi cliente" }).click();
  const name = page.getByRole("textbox", { name: "Nome o ragione sociale" });
  await name.fill("Élodie Bianchi");
  await name.press("Tab");
  await page.getByRole("button", { name: "Aggiungi cliente" }).click();

  const client = page.getByRole("button", { name: "Scheda cliente: Élodie Bianchi" });
  const site = page.getByRole("textbox", { name: "Cantiere (facoltativo)" });
  const back = page.getByRole("button", { name: "Indietro" });
  await expect(client).toBeFocused();
  await site.fill("Via dei Tigli 12");
  await site.press("Tab");
  const amount = page.getByRole("textbox", { name: "Importo a corpo (€)" });
  await amount.fill("480,50");
  await amount.press("Tab");
  await page.getByRole("button", { name: "Note di lavoro" }).click();
  const notes = page.getByRole("textbox", { name: "Note interne" });
  await expect(notes).toBeFocused();
  await expect(notes).toBeInViewport({ ratio: 1 });
  await notes.fill("Rivedere il campione con luce naturale.");
  await notes.press("Tab");
  await page.getByRole("button", { name: "Apri anteprima" }).click();
  const document = page.getByRole("article", { name: "Documento per il cliente" });
  await expect(document).toContainText("Élodie Bianchi");
  await expect(document).not.toContainText("Rivedere il campione");
  await downloadFormats(page, "finitura-dello-studio", "480,50 €");
  await back.click();
  await back.click();

  await page.reload();
  await page.getByRole("button", { name: "Tutti i preventivi" }).click();
  const search = page.getByRole("textbox", { name: "Cerca preventivi" });
  await search.fill("elodie tigli");
  await search.press("Tab");
  await page.getByRole("button", { name: "Pronte", exact: true }).click();
  const result = page.getByRole("button", { name: /^Finitura dello studio/ });
  await expect(result).toContainText("Via dei Tigli 12");
  await result.click();
  await expect(notes).toBeInViewport();
  await expect(notes).toHaveValue("Rivedere il campione con luce naturale.");
  await client.click();
  await expect(page.getByRole("heading", { name: "Élodie Bianchi" })).toBeVisible();
  await expect(page.getByRole("listitem")).toContainText("Via dei Tigli 12");
  await back.click();
  await expect(client).toBeFocused();
  await expect(site).toHaveValue("Via dei Tigli 12");
  await expect(amount).toHaveValue("480,50");
  await back.click();
  await expect(search).toHaveValue("elodie tigli");
});

test("riusa un cliente e porta superfici, aperture e una voce aggiuntiva nei due PDF", async ({ page }) => {
  test.setTimeout(55_000);
  await page.addInitScript(({ key, clients }) => {
    localStorage.setItem(key, JSON.stringify(clients));
  }, { key: clientKey, clients: [{ id: "demo-client", name: "Impresa Masi" }] });

  await page.goto("/");
  await page.getByRole("button", { name: /^A misura / }).click();
  await page.getByRole("textbox", { name: "Nome del lavoro" }).fill("Tinteggiatura cucina");
  await page.getByRole("button", { name: "Scegli o aggiungi cliente" }).click();
  await page.getByRole("button", { name: "Impresa Masi", exact: true }).click();
  await expect(page.getByRole("button", { name: "Scheda cliente: Impresa Masi" })).toBeVisible();

  for (const [label, value] of [
    ["Larghezza (m)", "4,20"],
    ["Lunghezza (m)", "5"],
    ["Altezza (m)", "2,70"],
    ["Aperture da sottrarre (m²)", "3,68"],
    ["Prezzo pareti (€/m²)", "12,50"],
  ]) {
    await page.getByRole("textbox", { name: label, exact: true }).fill(value);
  }
  await page.getByRole("textbox", { name: "Prezzo pareti (€/m²)" }).press("Tab");
  await expect(page.getByText("46,00 m²", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Crea una voce" }).click();
  await page.getByRole("textbox", { name: "Nome della lavorazione" }).fill("Protezione degli arredi");
  await page.getByRole("combobox", { name: "Unità di misura" }).selectOption("corpo");
  const additionalPrice = page.getByRole("textbox", { name: "Importo a corpo (€)" });
  await additionalPrice.fill("25");
  await additionalPrice.press("Tab");
  await page.getByRole("button", { name: "Aggiungi al preventivo" }).click();
  await page.getByRole("button", { name: "Apri anteprima" }).click();

  const document = page.getByRole("article", { name: "Documento per il cliente" });
  await expect(document).toContainText("Protezione degli arredi");
  await expect(document).toContainText("46,00 m²");
  await downloadFormats(page, "tinteggiatura-cucina", "600,00 €");
  await expect(document).not.toContainText("46,00 m²");
});
