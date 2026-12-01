import { expect, test, type Page } from "@playwright/test";
import { draftKey, exampleQuote } from "../src/quote-drafts";

function resumeExample(page: Page) {
  return page.getByRole("button", { name: /Tinteggiatura appartamento.*Riprendi bozza/ }).click();
}

test("conserva modifiche a campi diversi da due schede dello stesso browser", async ({ page, context }) => {
  const second = await context.newPage();
  await Promise.all([page.goto("/"), second.goto("/")]);
  await Promise.all([resumeExample(page), resumeExample(second)]);

  await Promise.all([
    page.getByRole("textbox", { name: "Nome del lavoro" }).fill("Preventivo di prova"),
    second.getByRole("textbox", { name: "Cliente", exact: true }).fill("Cliente di prova"),
  ]);
  await expect(page.getByRole("textbox", { name: "Cliente", exact: true })).toHaveValue("Cliente di prova");
  await expect(second.getByRole("textbox", { name: "Nome del lavoro" })).toHaveValue("Preventivo di prova");

  await second.reload();
  await second.getByRole("button", { name: /Preventivo di prova.*Riprendi bozza/ }).click();
  await expect(second.getByRole("textbox", { name: "Cliente", exact: true })).toHaveValue("Cliente di prova");
});

test("ignora la bozza danneggiata e riapre quelle valide", async ({ page }) => {
  const quote = exampleQuote();
  await page.addInitScript(({ key, drafts }) => localStorage.setItem(key, JSON.stringify(drafts)), {
    key: draftKey,
    drafts: [
      { id: "corrotta", quote: { ...quote, title: "Bozza danneggiata", rooms: [null] } },
      { id: "valida", quote: { ...quote, title: "Bozza recuperabile" } },
    ],
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Bozza recuperabile.*Riprendi bozza/ }).click();
  await expect(page.getByRole("textbox", { name: "Nome ambiente" })).toHaveValue("Soggiorno");
});

test("mantiene le modifiche aperte dopo un errore e le salva al nuovo tentativo", async ({ page }) => {
  test.setTimeout(40_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.addInitScript((key) => {
    const write = Storage.prototype.setItem;
    let canWrite = false;
    window.addEventListener("test:storage-available", () => { canWrite = true; });
    Storage.prototype.setItem = function (name, value) {
      if (name === key && !canWrite) throw new DOMException("Conservazione inibita per la prova", "QuotaExceededError");
      return write.call(this, name, value);
    };
  }, draftKey);

  await page.goto("/");
  await page.getByRole("button", { name: /^A corpo / }).click();
  const title = page.getByRole("textbox", { name: "Nome del lavoro" });
  const retry = page.getByRole("button", { name: "Bozza non salvata Riprova" });
  await title.fill("Ripresa laboratorio");
  await title.press("Tab");
  await expect(page.getByRole("status")).toContainText("Le modifiche sono ancora in questa scheda.");
  // The simulated phone uses a fractional scale on this viewport.
  await expect(retry).toBeInViewport({ ratio: 0.999 });
  expect(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);
  await retry.click();
  await expect(retry).toBeVisible();
  await expect(title).toHaveValue("Ripresa laboratorio");

  await page.getByRole("button", { name: "Indietro" }).click();
  await expect(page.getByRole("button", { name: /Ripresa laboratorio.*Riprendi bozza/ })).toBeVisible();
  const announcement = page.getByTestId("flow-fixed-header").locator('[aria-live="polite"]');
  await expect(announcement).toContainText("Il salvataggio non è riuscito.");
  await page.evaluate(() => window.dispatchEvent(new Event("test:storage-available")));
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(announcement).toHaveText("Bozza salvata su questo dispositivo");
  await expect.poll(() => page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: /Ripresa laboratorio.*Riprendi bozza/ }).click();
  await expect(title).toHaveValue("Ripresa laboratorio");
});

test("ritenta dopo un errore di lettura senza sovrascrivere le bozze precedenti", async ({ page }) => {
  await page.addInitScript(({ key, draft }) => {
    const read = Storage.prototype.getItem;
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([draft]));
    let canRead = false;
    window.addEventListener("test:storage-available", () => { canRead = true; });
    Storage.prototype.getItem = function (name) {
      if (name === key && !canRead) throw new DOMException("Lettura inibita per la prova", "SecurityError");
      return read.call(this, name);
    };
  }, { key: draftKey, draft: { id: "preesistente", quote: { ...exampleQuote(), title: "Scala condominiale" } } });

  await page.goto("/");
  await resumeExample(page);
  const title = page.getByRole("textbox", { name: "Nome del lavoro" });
  await title.fill("Strato di finitura");
  await title.press("Tab");
  const retry = page.getByRole("button", { name: "Bozza non salvata Riprova" });
  await expect(retry).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("test:storage-available")));
  await retry.click();
  await expect(title).toHaveValue("Strato di finitura");
  await expect(page.getByRole("status")).toContainText("Bozza salvata");
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: "Tutti i preventivi" }).click();
  await expect(page.getByRole("button", { name: /^Strato di finitura/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Scala condominiale/ })).toBeVisible();
});

test("salva una misura offline nell’app aperta e la riprende dopo il ritorno della rete", async ({ page, context }) => {
  await page.goto("/");
  await resumeExample(page);
  await context.setOffline(true);
  const width = page.getByRole("textbox", { name: "Larghezza (m)" });
  await width.fill("4,75");
  await width.press("Tab");
  await expect(page.getByRole("status")).toHaveText("Bozza salvata su questo dispositivo. Sei offline.");

  await context.setOffline(false);
  await expect(page.getByRole("status")).toHaveText("Bozza salvata su questo dispositivo");
  await page.reload();
  await resumeExample(page);
  await expect(width).toHaveValue("4,75");
});
