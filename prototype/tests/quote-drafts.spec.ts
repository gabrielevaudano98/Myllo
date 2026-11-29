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
