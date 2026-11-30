import { expect, test } from "@playwright/test";

test("corregge una bozza a corpo dopo averla riaperta", async ({ page }) => {
  test.setTimeout(40_000);
  await page.goto("/");
  await page.getByRole("button", { name: /^A corpo / }).click();

  const title = page.getByRole("textbox", { name: "Nome del lavoro" });
  const client = page.getByRole("textbox", { name: "Cliente", exact: true });
  const notes = page.getByRole("textbox", { name: "Note interne" });
  const preview = page.getByRole("button", { name: "Apri anteprima" });

  await title.fill("Finitura parete studio");
  await notes.fill("Confrontare il campione alla luce naturale.");
  await notes.press("Tab");
  await preview.click();
  await expect(client).toBeFocused();
  await expect(client).toHaveAttribute("aria-invalid", "true");
  await expect(client).toHaveAccessibleDescription("Inserisci il nome del cliente.");
  await expect(client).toBeInViewport();
  await expect(page.getByText("Bozza salvata su questo dispositivo")).toBeVisible();

  await page.getByRole("button", { name: "Indietro" }).click();
  await page.reload();
  await page.getByRole("button", { name: /Finitura parete studio.*Riprendi bozza/ }).click();
  await expect(title).toHaveValue("Finitura parete studio");
  await expect(notes).toHaveValue("Confrontare il campione alla luce naturale.");
  await expect(client).toHaveValue("");

  await client.fill("Cliente di prova");
  await client.press("Tab");
  await preview.click();
  const amount = page.getByRole("textbox", { name: "Importo a corpo (€)" });
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAccessibleDescription(/Inserisci un importo maggiore di zero/);
  await amount.fill("480");
  await expect(amount).not.toHaveAttribute("aria-invalid");
  await amount.press("Tab");
  await preview.click();
  const document = page.getByRole("article", { name: "Documento per il cliente" });
  await expect(document).toContainText("480,00 €");
  await expect(document).not.toContainText("Confrontare il campione");
});

test("indica quale misura correggere e mostra il limite delle aperture", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Tinteggiatura appartamento.*Riprendi bozza/ }).click();
  const openings = page.getByRole("textbox", { name: "Aperture da sottrarre (m²)" });
  const preview = page.getByRole("button", { name: "Apri anteprima" });
  await openings.fill("60");
  await openings.press("Tab");
  await preview.click();

  await expect(openings).toBeFocused();
  await expect(openings).toHaveAccessibleDescription("Le aperture devono essere inferiori a 48,60 m² di pareti lorde.");
  await openings.fill("3,57");
  await expect(openings).not.toHaveAttribute("aria-invalid");
  await openings.press("Tab");
  await preview.click();
  await expect(page.getByRole("article", { name: "Documento per il cliente" })).toContainText("562,88 €");
});
