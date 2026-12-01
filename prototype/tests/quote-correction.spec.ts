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

for (const device of ["iPhone", "Pixel 10"]) {
  test(`corregge una misura con tastiera e messaggio leggibile su ${device}`, async ({ page }) => {
    test.setTimeout(35_000);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/");
    if (device === "Pixel 10") {
      await page.getByTestId("device-picker").click();
      await page.getByTestId("device-option-pixel-10").click();
    }
    await page.getByRole("button", { name: /Tinteggiatura appartamento.*Riprendi bozza/ }).click();
    const openings = page.getByRole("textbox", { name: "Aperture da sottrarre (m²)" });
    const preview = page.getByRole("button", { name: "Apri anteprima" });
    await openings.fill("60");
    await openings.press("Tab");
    await preview.click();

    await expect(openings).toBeFocused();
    await expect(openings).toHaveAccessibleName("Aperture da sottrarre (m²)");
    await expect(openings).toHaveAttribute("inputmode", "decimal");
    await expect(openings).toHaveAccessibleDescription("Le aperture devono essere inferiori a 48,60 m² di pareti lorde.");
    // The device frame is scaled to fit, which can introduce subpixel rounding.
    await expect(openings).toBeInViewport({ ratio: 0.999 });
    const error = page.getByText("Le aperture devono essere inferiori a 48,60 m² di pareti lorde.");
    await expect(error).toBeInViewport({ ratio: 0.999 });
    expect(await openings.evaluate((input) => input.offsetHeight)).toBeGreaterThanOrEqual(44);
    const backTarget = await page.getByRole("button", { name: "Indietro" }).evaluate((button) => (
      Math.min(button.offsetWidth, button.offsetHeight)
    ));
    expect(backTarget).toBeGreaterThanOrEqual(44);
    const contrast = await error.evaluate((label) => {
      function luminance(color: string) {
        const channels = color.match(/\d+/g)?.slice(0, 3).map((part) => {
          const value = Number(part) / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        }) ?? [];
        const [red, green, blue] = channels;
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      }

      const foreground = luminance(getComputedStyle(label).color);
      const background = luminance(getComputedStyle(label.closest(".myllo-room") ?? label).backgroundColor);
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    await openings.press("ControlOrMeta+a");
    await openings.pressSequentially("3,57");
    await expect(openings).toHaveValue("3,57");
    await expect(openings).not.toHaveAttribute("aria-invalid");
    await openings.press("Tab");
    await preview.click();
    await expect(page.getByRole("article", { name: "Documento per il cliente" })).toContainText("562,88 €");
  });
}
