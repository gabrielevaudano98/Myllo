import { expect, test } from "@playwright/test";
import { draftKey, exampleQuote } from "../src/quote-drafts";

test("trova una bozza, conserva la ricerca e riapre l’ultima sezione modificata", async ({ page }) => {
  test.setTimeout(40_000);
  const quote = exampleQuote();
  await page.addInitScript(({ key, saved }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(saved));
  }, {
    key: draftKey,
    saved: [
      { id: "incomplete", quote: { ...quote, title: "Scale condominio", client: "" } },
      { id: "ready", quote: { ...quote, title: "Pareti della cucina", client: "Élodie Bianchi" } },
    ],
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Tutti i preventivi" }).click();
  const results = page.getByRole("list", { name: "Bozze recenti" });
  const incomplete = results.getByRole("button", { name: /^Scale condominio/ });
  const ready = results.getByRole("button", { name: /^Pareti della cucina/ });
  await page.getByRole("button", { name: "Da completare", exact: true }).click();
  await expect(incomplete).toBeVisible();
  await expect(ready).toHaveCount(0);
  await page.getByRole("button", { name: "Pronte", exact: true }).click();
  await expect(ready).toBeVisible();
  await expect(incomplete).toHaveCount(0);

  const search = page.getByRole("textbox", { name: "Cerca preventivi" });
  await search.fill("cantiere inesistente");
  await search.press("Tab");
  await expect(page.getByRole("status")).toHaveText("Nessuna bozza corrisponde alla ricerca.");
  await page.getByRole("button", { name: "Azzera ricerca e filtri" }).click();
  await expect(search).toHaveValue("");
  await expect(incomplete).toBeVisible();
  await expect(ready).toBeVisible();

  await search.fill("elodie cucina");
  await search.press("Tab");
  await expect(ready).toHaveText(/Élodie Bianchi.*Pronta per l’anteprima/);
  await ready.click();
  const notes = page.getByRole("textbox", { name: "Note interne" });
  await notes.fill("Controllare il colore accanto alla finestra.");
  await expect(page.getByText("Bozza salvata su questo dispositivo")).toBeVisible();

  await page.getByRole("button", { name: "Indietro" }).click();
  await expect(search).toHaveValue("elodie cucina");
  await ready.click();
  await expect(notes).toHaveValue("Controllare il colore accanto alla finestra.");
  await expect(notes).toBeInViewport();

  await page.reload();
  await page.getByRole("button", { name: /Pareti della cucina.*Riprendi bozza/ }).click();
  await expect(notes).toHaveValue("Controllare il colore accanto alla finestra.");
  await expect(notes).toBeInViewport();
  await expect(page.getByTestId("device-screen")).toHaveJSProperty("scrollTop", 0);
});
