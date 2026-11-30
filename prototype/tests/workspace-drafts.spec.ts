import { expect, test, type Page } from "@playwright/test";
import { draftKey, exampleQuote, newQuote } from "../src/quote-drafts";
import type { WorkspaceQuote } from "../src/workspace-api";

const activityA = "aaaaaaaa-0000-4000-8000-000000000001";
const activityB = "bbbbbbbb-0000-4000-8000-000000000002";
const activityC = "cccccccc-0000-4000-8000-000000000003";
const id = "40000000-0000-4000-8000-000000000001";
const alice = { id: "alice", email: "alice@example.test" };
const bob = { id: "bob", email: "bob@example.test" };
const viewer = { id: "viewer", email: "viewer@example.test" };

async function fixture(page: Page, origin: string | undefined, account: typeof alice | null = null) {
  const memberships = {
    [alice.id]: [
      { id: activityA, name: "Finiture Alba", role: "owner" },
      { id: activityC, name: "Laboratorio Alba", role: "editor" },
    ],
    [bob.id]: [{ id: activityB, name: "Bottega Bruno", role: "owner" }],
    [viewer.id]: [{ id: activityB, name: "Bottega Bruno", role: "viewer" }],
  };
  const atelier = new Map<string, WorkspaceQuote>();
  const bottega = new Map<string, WorkspaceQuote>([[id, {
    id, version: 1, resumeAt: null, contactId: null, siteId: null, dealId: null,
    draft: { ...newQuote("corpo"), title: "Facciata di Bruno", client: "Cliente Bruno", amount: "380" },
  }]]);
  const activityDrafts = { [activityA]: atelier, [activityB]: bottega, [activityC]: new Map<string, WorkspaceQuote>() };
  const exp = Math.floor(Date.now() / 1000) + 900;
  const token = (actor: typeof alice) => `e30.${Buffer.from(JSON.stringify({ sub: actor.id, exp })).toString("base64url")}.test`;
  const headers = {
    "Access-Control-Allow-Origin": origin ?? "http://127.0.0.1:4177",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-neon-client-info",
    "Access-Control-Expose-Headers": "set-auth-jwt",
  };

  await page.route("https://auth.myllo.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/").at(-1);
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path === "sign-out") {
      account = null;
      return route.fulfill({ json: { success: true }, headers });
    }
    if (path === "email") {
      const { email } = route.request().postDataJSON();
      account = [alice, bob, viewer].find((item) => item.email === email) ?? null;
      return route.fulfill({ json: account ? { user: account, token: "session-test" } : null, headers });
    }
    if (path === "get-session") {
      return route.fulfill({
        json: account ? { user: account, session: {
          userId: account.id, token: "session-test", expiresAt: new Date(exp * 1000).toISOString(),
        } } : null,
        headers: account ? { ...headers, "set-auth-jwt": token(account) } : headers,
      });
    }
    return route.fulfill({ status: 401, headers, json: { message: "Sessione assente" } });
  });

  await page.route(/\/api\/workspaces(?:\/|\?|$)/, async (route) => {
    if (!account || route.request().headers().authorization !== `Bearer ${token(account)}`) {
      return route.fulfill({ status: 401, json: { error: "unauthorized" } });
    }
    const workspaces = memberships[account.id];
    const [, , , workspace, , quoteId] = new URL(route.request().url()).pathname.split("/");
    if (!workspace) return route.fulfill({ json: { workspaces } });
    const membership = workspaces.find((item) => item.id === workspace);
    if (!membership) return route.fulfill({ status: 404, json: { error: "not_found" } });
    const rows = activityDrafts[workspace];
    if (!quoteId) return route.fulfill({ json: {
      quotes: [...rows.values()].reverse().map(({ id, draft }) => ({
        id, title: draft.title, client: draft.client, kind: draft.kind, site: draft.site ?? "",
      })),
      nextCursor: null,
    } });
    const previous = rows.get(quoteId);
    if (route.request().method() === "GET") {
      return previous ? route.fulfill({ json: { quote: previous } }) : route.fulfill({ status: 404, json: { error: "not_found" } });
    }
    if (membership.role === "viewer") return route.fulfill({ status: 403, json: { error: "read_only" } });
    const { expectedVersion, draft, resumeAt, contactId, siteId, dealId } = route.request().postDataJSON();
    if ((previous?.version ?? 0) !== expectedVersion) return route.fulfill({ status: 409, json: { error: "version_conflict" } });
    const quote = { id: quoteId, version: expectedVersion + 1, draft, resumeAt, contactId, siteId, dealId };
    rows.set(quoteId, quote);
    return route.fulfill({ status: previous ? 200 : 201, json: { quote } });
  });
  return { atelier, bottega };
}

async function signIn(page: Page, email: string) {
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByLabel("Password").fill("password-di-prova");
  await page.getByLabel("Password").press("Enter");
  await expect(page.getByRole("heading", { name: "Le tue attività" })).toBeVisible();
}

test("salva nell’attività, recupera un conflitto come copia e cambia account", async ({ page, baseURL }) => {
  test.setTimeout(45_000);
  const { atelier, bottega } = await fixture(page, baseURL);
  await page.addInitScript(({ key, quote }) => {
    localStorage.setItem(key, JSON.stringify([{ id: "bozza-demo", quote }]));
  }, { key: draftKey, quote: { ...exampleQuote(), title: "Bozza locale privata" } });
  await page.goto("/");
  await signIn(page, alice.email);
  await expect(page.getByRole("button", { name: "Bottega Bruno" })).toHaveCount(0);
  await page.getByRole("button", { name: "Finiture Alba" }).click();
  await expect(page.getByText("Nessuna bozza salvata.")).toBeVisible();
  await expect(page.getByText("Bozza locale privata")).toHaveCount(0);
  await page.getByRole("button", { name: /^A corpo / }).click();
  const title = page.getByRole("textbox", { name: "Nome del lavoro" });
  await title.fill("Verniciatura di Alba");
  await title.press("Tab");
  await expect(page.getByText("Bozza salvata nell’attività", { exact: true })).toBeVisible();
  const [original] = atelier.values();
  expect(original.draft.title).toBe("Verniciatura di Alba");
  expect(original.resumeAt).toBe("dati");
  const concurrent = { ...original, version: original.version + 1, draft: { ...original.draft, title: "Titolo dell’altro artigiano" } };
  atelier.set(original.id, concurrent);
  await title.fill("Mia modifica");
  await title.press("Tab");
  await page.getByRole("button", { name: /Salva come copia/ }).click();
  await expect(page.getByText("Bozza salvata nell’attività", { exact: true })).toBeVisible();
  expect(atelier.get(original.id)).toEqual(concurrent);
  expect([...atelier.values()].map(({ draft }) => draft.title)).toContain("Mia modifica");
  expect(bottega.size).toBe(1);

  await page.reload();
  await page.getByRole("button", { name: "Finiture Alba" }).click();
  await page.getByRole("button", { name: /Mia modifica.*A corpo/ }).click();
  await expect(title).toHaveValue("Mia modifica");
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "[]").map(({ id }) => id), draftKey)).toEqual(["bozza-demo"]);
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: "Cambia attività" }).click();
  await page.getByRole("button", { name: "Laboratorio Alba" }).click();
  await expect(page.getByText("Nessuna bozza salvata.")).toBeVisible();
  await expect(page.getByText("Mia modifica")).toHaveCount(0);
  await page.getByRole("button", { name: "Cambia attività" }).click();
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await signIn(page, bob.email);
  await expect(page.getByRole("button", { name: "Finiture Alba" })).toHaveCount(0);
  await page.getByRole("button", { name: "Bottega Bruno" }).click();
  await expect(page.getByRole("button", { name: /Facciata di Bruno/ })).toBeVisible();
  await expect(page.getByText("Mia modifica")).toHaveCount(0);
});

test("chi ha accesso in sola lettura può consultare una bozza senza modificarla", async ({ page, baseURL }) => {
  await fixture(page, baseURL, viewer);
  await page.goto("/");
  await page.getByRole("button", { name: "Bottega Bruno · Sola lettura" }).click();
  await expect(page.getByRole("button", { name: /^A corpo / })).toHaveCount(0);
  await page.getByRole("button", { name: /Facciata di Bruno/ }).click();
  await expect(page.getByRole("textbox", { name: "Nome del lavoro" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Apri anteprima" })).toBeEnabled();
});
