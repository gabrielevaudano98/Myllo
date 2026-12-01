import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { draftKey, exampleQuote, newQuote } from "../src/quote-drafts";
import { priceKey, type PriceEntry } from "../src/price-book";
import type { QuoteClient } from "../src/quote-clients";
import type { BusinessLogo, BusinessProfile, PhotoAttachment, Workspace, WorkspaceQuote } from "../src/workspace-api";

const activityA = "aaaaaaaa-0000-4000-8000-000000000001";
const activityB = "bbbbbbbb-0000-4000-8000-000000000002";
const activityC = "cccccccc-0000-4000-8000-000000000003";
const activityD = "dddddddd-0000-4000-8000-000000000004";
const id = "40000000-0000-4000-8000-000000000001";
const alice = { id: "alice", email: "alice@example.test", emailVerified: true };
const bob = { id: "bob", email: "bob@example.test", emailVerified: true };
const viewer = { id: "viewer", email: "viewer@example.test", emailVerified: true };
const newOwner = { id: "new-owner", email: "nuovo@example.test", emailVerified: true };
const logoSample = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");

async function fixture(page: Page, origin: string | undefined, account: typeof alice | null = null) {
  const memberships: Record<string, Workspace[]> = {
    [alice.id]: [
      { id: activityA, name: "Finiture Alba", role: "owner" },
      { id: activityC, name: "Laboratorio Alba", role: "editor" },
    ],
    [bob.id]: [{ id: activityB, name: "Bottega Bruno", role: "owner" }],
    [viewer.id]: [{ id: activityB, name: "Bottega Bruno", role: "viewer" }],
    [newOwner.id]: [],
  };
  const atelier = new Map<string, WorkspaceQuote>();
  const bottega = new Map<string, WorkspaceQuote>([[id, {
    id, version: 1, resumeAt: null, contactId: null, siteId: null, dealId: null,
    draft: { ...newQuote("corpo"), title: "Facciata di Bruno", client: "Cliente Bruno", amount: "380" },
  }]]);
  const newDrafts = new Map<string, WorkspaceQuote>();
  const activityDrafts = { [activityA]: atelier, [activityB]: bottega, [activityC]: new Map<string, WorkspaceQuote>(), [activityD]: newDrafts };
  const contacts: Record<string, QuoteClient[]> = {
    [activityA]: [],
    [activityB]: [{ id: randomUUID(), name: "Cliente Bruno" }],
    [activityC]: [],
    [activityD]: [],
  };
  const prices: Record<string, PriceEntry[]> = { [activityA]: [], [activityB]: [], [activityC]: [], [activityD]: [] };
  const profiles = new Map<string, BusinessProfile>();
  const logos = new Map<string, { logo: BusinessLogo; bytes: Buffer | null }>([[activityB, {
    logo: { version: 1, present: true, available: true, cleanupPending: false }, bytes: logoSample,
  }]]);
  const photos = new Map<string, PhotoAttachment & { bytes: Buffer }>();
  let photoInterrupted = false;
  let logoInterrupted = false;
  let saveInterruption: Promise<void> | undefined;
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
      account = [alice, bob, viewer, newOwner].find((item) => item.email === email) ?? null;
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
    const url = new URL(route.request().url());
    const [, , , workspace, resource, quoteId, subresource, photoId] = url.pathname.split("/");
    const method = route.request().method();
    if (!workspace) {
      if (method === "GET") return route.fulfill({ json: { workspaces } });
      if (workspaces.length) return route.fulfill({ status: 409, json: { error: "workspace_exists" } });
      const { name } = route.request().postDataJSON();
      const created = { id: activityD, name, role: "owner" } as const;
      workspaces.push(created);
      return route.fulfill({ status: 201, json: { workspace: created } });
    }
    const membership = workspaces.find((item) => item.id === workspace);
    if (!membership) return route.fulfill({ status: 404, json: { error: "not_found" } });
    if (resource === "profile" && quoteId === "logo") {
      const current = logos.get(workspace);
      if (method === "GET") {
        if (subresource === "content") return current?.bytes
          ? route.fulfill({ contentType: "image/png", body: current.bytes })
          : route.fulfill({ status: 404, json: { error: "not_found" } });
        return route.fulfill({ json: {
          logo: current?.logo ?? { version: 0, present: false, available: true, cleanupPending: false },
        } });
      }
      if (membership.role !== "owner") return route.fulfill({ status: 403, json: { error: "owner_required" } });
      if (method === "PUT" && logoInterrupted) {
        logoInterrupted = false;
        return route.fulfill({ status: 503, json: { error: "logo_storage_unavailable" } });
      }
      const version = current?.logo.version ?? 0;
      if (route.request().headers()["x-myllo-logo-version"] !== String(version)) {
        return route.fulfill({ status: 409, json: { error: "logo_conflict" } });
      }
      const bytes = route.request().postDataBuffer();
      const logo = { version: version + 1, present: method === "PUT", available: true, cleanupPending: false };
      logos.set(workspace, { logo, bytes });
      return route.fulfill({ json: { logo } });
    }
    if (resource === "profile") {
      const current = profiles.get(workspace) ?? { id: workspace, name: membership.name, email: "", phone: "", address: "", taxNumber: "", version: 1 };
      if (method === "GET") return route.fulfill({ json: { profile: current } });
      if (membership.role !== "owner") return route.fulfill({ status: 403, json: { error: "owner_required" } });
      const { expectedVersion, ...changes } = route.request().postDataJSON();
      if (expectedVersion !== current.version) return route.fulfill({ status: 409, json: { error: "profile_conflict" } });
      const profile = { ...current, ...changes, version: current.version + 1 };
      profiles.set(workspace, profile);
      membership.name = profile.name;
      return route.fulfill({ json: { profile } });
    }
    if (method !== "GET" && membership.role === "viewer") {
      return route.fulfill({ status: 403, json: { error: "read_only" } });
    }
    if (resource === "contacts") {
      if (method === "GET") return route.fulfill({ json: { contacts: contacts[workspace] } });
      const { name, email, phone } = route.request().postDataJSON();
      const contact = { id: quoteId ?? randomUUID(), name, email, phone };
      contacts[workspace] = [...contacts[workspace].filter(({ id }) => id !== contact.id), contact];
      return route.fulfill({ json: { contact } });
    }
    if (resource === "price-entries") {
      if (method === "GET") return route.fulfill({ json: { entries: prices[workspace] } });
      if (quoteId === "import") {
        const { entries } = route.request().postDataJSON() as { entries: Omit<PriceEntry, "id">[] };
        const additions = entries.filter((entry) => !prices[workspace].some((item) => priceKey(entry) === priceKey(item)));
        prices[workspace].push(...additions.map((entry) => ({ ...entry, id: randomUUID() })));
        return route.fulfill({ json: { count: additions.length, entries: prices[workspace] } });
      }
      const { entry } = route.request().postDataJSON();
      prices[workspace] = [...prices[workspace].filter(({ id }) => id !== entry.id), entry];
      return route.fulfill({ json: { entry } });
    }
    const rows = activityDrafts[workspace];
    if (subresource === "attachments") {
      if (!rows.has(quoteId)) return route.fulfill({ status: 404, json: { error: "not_found" } });
      const prefix = `${workspace}/${quoteId}/`;
      const key = prefix + photoId;
      if (!photoId) return route.fulfill({ json: {
        attachments: [...photos.entries()].filter(([key]) => key.startsWith(prefix)).map(([, { bytes: _bytes, ...photo }]) => photo),
      } });
      if (method === "PUT") {
        const bytes = route.request().postDataBuffer()!;
        const fileName = decodeURIComponent(route.request().headers()["x-myllo-file-name"]);
        const attachment = { id: photoId, fileName, mediaType: "image/png", byteSize: bytes.length, state: "ready" } as const;
        if (photoInterrupted) {
          photoInterrupted = false;
          photos.set(key, { ...attachment, state: "pending", bytes });
          return route.fulfill({ status: 503, json: { error: "photo_storage_unavailable" } });
        }
        photos.set(key, { ...attachment, bytes });
        return route.fulfill({ json: { attachment } });
      }
      if (method === "DELETE") {
        photos.delete(key);
        return route.fulfill({ json: { id: photoId } });
      }
      const photo = photos.get(key);
      return photo?.state === "ready" ? route.fulfill({ contentType: photo.mediaType, body: photo.bytes }) :
        route.fulfill({ status: 404, json: { error: "not_found" } });
    }
    if (!quoteId) return route.fulfill({ json: {
      quotes: [...rows.values()].reverse()
        .filter(({ contactId }) => !url.searchParams.has("contactId") || url.searchParams.get("contactId") === contactId)
        .map(({ id, draft, contactId }) => ({ id, title: draft.title, client: draft.client, kind: draft.kind, site: draft.site ?? "", contactId })),
      nextCursor: null,
    } });
    const previous = rows.get(quoteId);
    if (method === "GET") {
      return previous ? route.fulfill({ json: { quote: previous } }) : route.fulfill({ status: 404, json: { error: "not_found" } });
    }
    if (saveInterruption) {
      const interruption = saveInterruption;
      saveInterruption = undefined;
      await interruption;
      return route.fulfill({ status: 503, json: { error: "server_unavailable" } });
    }
    const { expectedVersion, draft, resumeAt, contactId, siteId, dealId } = route.request().postDataJSON();
    if ((previous?.version ?? 0) !== expectedVersion) return route.fulfill({ status: 409, json: { error: "version_conflict" } });
    const quote = { id: quoteId, version: expectedVersion + 1, draft, resumeAt, contactId, siteId, dealId };
    rows.set(quoteId, quote);
    return route.fulfill({ status: previous ? 200 : 201, json: { quote } });
  });
  return {
    atelier, bottega, contacts, prices, photos, profiles, logos, newDrafts,
    interruptPhoto: () => { photoInterrupted = true; },
    interruptLogo: () => { logoInterrupted = true; },
    interruptSave: (until = Promise.resolve()) => { saveInterruption = until; },
  };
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
  await expect(page.getByRole("button", { name: "Bottega Bruno", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Finiture Alba", exact: true }).click();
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
  await page.getByRole("button", { name: "Finiture Alba", exact: true }).click();
  await page.getByRole("button", { name: /Mia modifica.*A corpo/ }).click();
  await expect(title).toHaveValue("Mia modifica");
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "[]").map(({ id }) => id), draftKey)).toEqual(["bozza-demo"]);
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: "Cambia attività" }).click();
  await page.getByRole("button", { name: "Laboratorio Alba", exact: true }).click();
  await expect(page.getByText("Nessuna bozza salvata.")).toBeVisible();
  await expect(page.getByText("Mia modifica")).toHaveCount(0);
  await page.getByRole("button", { name: "Cambia attività" }).click();
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await signIn(page, bob.email);
  await expect(page.getByRole("button", { name: "Finiture Alba", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Bottega Bruno", exact: true }).click();
  await expect(page.getByRole("button", { name: /Facciata di Bruno/ })).toBeVisible();
  await expect(page.getByText("Mia modifica")).toHaveCount(0);
});

test("chi ha accesso in sola lettura può consultare una bozza senza modificarla", async ({ page, baseURL }) => {
  await fixture(page, baseURL, viewer);
  await page.goto("/");
  await page.getByRole("button", { name: "Dati attività Bottega Bruno", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Nome dell’attività" })).toHaveAttribute("readonly", "");
  await expect(page.getByRole("button", { name: "Salva dati attività" })).toHaveCount(0);
  const logo = page.getByRole("region", { name: "Logo dell’attività" });
  await expect(logo.getByRole("img", { name: "Logo aziendale" })).toHaveJSProperty("naturalWidth", 1);
  await expect(logo.getByRole("button")).toHaveCount(0);
  await page.getByRole("button", { name: "Torna alle attività" }).click();
  await page.getByRole("button", { name: "Bottega Bruno · Sola lettura", exact: true }).click();
  await expect(page.getByRole("button", { name: /^A corpo / })).toHaveCount(0);
  await page.getByRole("button", { name: /Facciata di Bruno/ }).click();
  await expect(page.getByRole("textbox", { name: "Nome del lavoro" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Apri anteprima" })).toBeEnabled();
});

test("distingue modifiche offline, sincronizzazione e riprova nell’attività", async ({ page, context, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 375, height: 667 });
  const { atelier, interruptSave } = await fixture(page, baseURL, alice);
  await page.goto("/");
  await page.getByRole("button", { name: "Finiture Alba", exact: true }).click();
  const announcement = page.getByTestId("flow-fixed-header").locator('[aria-live="polite"]');
  await expect(announcement).toBeEmpty();
  await page.getByRole("button", { name: "Tutti i preventivi" }).click();
  await expect(page.getByRole("status")).toHaveText("Nessuna bozza salvata.");
  await expect(announcement).toBeEmpty();
  await page.getByRole("button", { name: "Nuovo preventivo" }).click();
  await page.getByRole("button", { name: /^A corpo / }).click();
  const title = page.getByRole("textbox", { name: "Nome del lavoro" });
  const status = page.getByRole("status");
  await title.fill("Finitura in soggiorno");
  await title.press("Tab");
  await expect(status).toHaveText("Bozza salvata nell’attività");
  const [original] = atelier.values();
  expect(original.draft.title).toBe("Finitura in soggiorno");
  await context.setOffline(true);
  await title.fill("Finitura dopo il sopralluogo");
  await title.press("Tab");
  await expect(status).toContainText("Sei offline. Le modifiche restano in questa scheda.");
  await expect(status).toBeVisible();
  await expect(page.getByText("Bozza da sincronizzare", { exact: true })).toBeVisible();
  expect(atelier.get(original.id)?.draft.title).toBe("Finitura in soggiorno");
  await page.getByRole("button", { name: "Indietro" }).click();
  await expect(announcement).toContainText("Sei offline.");
  await context.setOffline(false);
  await expect(announcement).toHaveText("Bozza salvata nell’attività");
  expect(atelier.get(original.id)?.draft.title).toBe("Finitura dopo il sopralluogo");
  await page.getByRole("button", { name: /Finitura dopo il sopralluogo/ }).click();
  await expect(title).toHaveValue("Finitura dopo il sopralluogo");

  const delayedFailure = Promise.withResolvers<void>();
  interruptSave(delayedFailure.promise);
  const request = page.waitForRequest((request) => request.method() === "PUT" && request.url().endsWith(`/quotes/${original.id}`));
  await title.fill("Finitura con nuova misura");
  await title.press("Tab");
  await request;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  delayedFailure.resolve();
  await expect(status).toHaveText("Bozza salvata nell’attività");
  expect(atelier.get(original.id)?.draft.title).toBe("Finitura con nuova misura");

  interruptSave();
  await title.fill("Finitura pronta");
  await title.press("Tab");
  await expect(status).toContainText("Il salvataggio non è riuscito.");
  expect(atelier.get(original.id)?.draft.title).toBe("Finitura con nuova misura");
  const retry = page.getByRole("button", { name: "Bozza non salvata Riprova" });
  expect(await retry.evaluate((button) => button.offsetHeight)).toBeGreaterThanOrEqual(44);
  await retry.click();
  await expect(status).toHaveText("Bozza salvata nell’attività");
  expect(atelier.get(original.id)?.draft.title).toBe("Finitura pronta");
  await page.reload();
  await page.getByRole("button", { name: "Finiture Alba", exact: true }).click();
  await page.getByRole("button", { name: /Finitura pronta/ }).click();
  await expect(title).toHaveValue("Finitura pronta");
});

test("crea la prima attività, salva un preventivo e completa i dati aziendali", async ({ page, baseURL }) => {
  test.setTimeout(45_000);
  const { profiles, newDrafts } = await fixture(page, baseURL, newOwner);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Crea la tua prima attività" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Crea attività" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Nome dell’attività" }).fill("Studio Pareti");
  await page.getByRole("button", { name: "Crea attività" }).click();
  await page.getByRole("button", { name: /^A corpo / }).click();
  await page.getByRole("textbox", { name: "Nome del lavoro" }).fill("Prima finitura");
  await expect(page.getByText("Bozza salvata nell’attività", { exact: true })).toBeVisible();
  expect([...newDrafts.values()].map(({ draft }) => draft.title)).toEqual(["Prima finitura"]);
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: "Cambia attività" }).click();
  await page.getByRole("button", { name: "Dati attività Studio Pareti", exact: true }).click();
  await page.getByRole("textbox", { name: "Nome dell’attività" }).fill("Studio Pareti Alba");
  await page.getByRole("textbox", { name: "Email dell’attività" }).fill("studio@example.test");
  await page.getByRole("textbox", { name: "Partita IVA o codice fiscale" }).fill("12345678901");
  await page.getByRole("button", { name: "Salva dati attività" }).click();
  await expect(page.getByText("Dati dell’attività salvati.", { exact: true })).toBeVisible();
  expect(profiles.get(activityD)).toMatchObject({ name: "Studio Pareti Alba", email: "studio@example.test", version: 2 });
  await page.getByRole("button", { name: "Torna alle attività" }).click();
  await page.getByRole("button", { name: "Studio Pareti Alba", exact: true }).click();
  await expect(page.getByRole("button", { name: /Prima finitura/ })).toBeVisible();
});

test("il titolare carica, sostituisce e rimuove il logo dell’attività", async ({ page, baseURL }) => {
  const { logos, interruptLogo } = await fixture(page, baseURL, alice);
  await page.goto("/");
  const profile = page.getByRole("button", { name: "Dati attività Finiture Alba", exact: true });
  await profile.click();
  const logo = page.getByRole("region", { name: "Logo dell’attività" });
  const picker = logo.locator('input[type="file"]');
  await expect(logo.getByRole("button", { name: "Carica logo" })).toBeVisible();
  await picker.setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") });
  await expect(logo.getByRole("alert")).toContainText("PNG, JPG o WebP");
  expect(logos.has(activityA)).toBe(false);
  await picker.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logoSample });
  await expect(logo.getByText("Logo salvato.")).toBeVisible();
  const image = logo.getByRole("img", { name: "Logo aziendale" });
  await expect(image).toHaveJSProperty("naturalWidth", 1);
  const replacement = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWNgYPj/HwADAgH/xCAAOgAAAABJRU5ErkJggg==", "base64");
  const previous = await image.getAttribute("src");
  interruptLogo();
  await picker.setInputFiles({ name: "nuovo-logo.png", mimeType: "image/png", buffer: replacement });
  await expect(logo.getByRole("alert")).toHaveText("Impossibile salvare il logo. Riprova.");
  expect(await image.getAttribute("src")).toBe(previous);
  expect(logos.get(activityA)?.logo.version).toBe(1);
  const fileChooser = page.waitForEvent("filechooser");
  await logo.getByRole("button", { name: "Sostituisci logo" }).click();
  await (await fileChooser).setFiles({ name: "nuovo-logo.png", mimeType: "image/png", buffer: replacement });
  await expect(logo.getByText("Logo salvato.")).toBeVisible();
  expect(logos.get(activityA)).toMatchObject({ logo: { version: 2, present: true }, bytes: replacement });
  await page.getByRole("button", { name: "Torna alle attività" }).click();
  await profile.click();
  await expect(image).toHaveJSProperty("naturalWidth", 1);
  await logo.getByRole("button", { name: "Rimuovi logo" }).click();
  await logo.getByRole("button", { name: "Annulla" }).click();
  await expect(image).toBeVisible();
  await logo.getByRole("button", { name: "Rimuovi logo" }).click();
  await logo.getByRole("button", { name: "Conferma rimozione" }).click();
  await expect(logo.getByText("Logo rimosso.")).toBeVisible();
  await expect(image).toHaveCount(0);
  expect(logos.get(activityA)).toMatchObject({ logo: { version: 3, present: false }, bytes: null });
});

test("collega un cliente e conserva il prezzo scelto quando cambia il listino", async ({ page, baseURL }) => {
  test.setTimeout(45_000);
  const { atelier, contacts, prices } = await fixture(page, baseURL, alice);
  await page.goto("/");
  await page.getByRole("button", { name: "Finiture Alba", exact: true }).click();
  await page.getByRole("button", { name: "Listino", exact: true }).click();
  await page.getByRole("button", { name: "Nuova lavorazione" }).click();
  await page.getByRole("textbox", { name: "Nome della lavorazione" }).fill("Finitura portone");
  await page.getByLabel("Unità di misura").selectOption("corpo");
  await page.getByRole("textbox", { name: "Importo a corpo (€)" }).fill("410,50");
  await page.getByRole("button", { name: "Salva nel listino" }).click();
  await expect(page.getByRole("button", { name: /^Finitura portone/ })).toBeVisible();
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: /^A corpo / }).click();
  await page.getByRole("textbox", { name: "Nome del lavoro" }).fill("Restauro portone");
  await page.getByRole("button", { name: "Scegli o aggiungi cliente" }).click();
  await page.getByRole("textbox", { name: "Nome o ragione sociale" }).fill("Cliente Portone");
  await page.getByRole("button", { name: "Aggiungi cliente" }).click();
  await expect(page.getByRole("button", { name: "Scheda cliente: Cliente Portone" })).toBeVisible();
  await page.getByRole("button", { name: "Dal listino per il lavoro a corpo" }).click();
  await page.getByRole("button", { name: /^Finitura portone/ }).click();
  await expect(page.getByText("Bozza salvata nell’attività", { exact: true })).toBeVisible();
  const [saved] = atelier.values();
  expect(saved.contactId).toBe(contacts[activityA][0].id);
  expect(saved.draft.amount).toBe("410,50");

  await page.getByRole("button", { name: "Scheda cliente: Cliente Portone" }).click();
  await expect(page.getByTestId("flow-current").getByText("Restauro portone", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Modifica cliente" }).click();
  await page.getByRole("textbox", { name: "Email", exact: true }).fill("portone@example.test");
  await page.getByRole("button", { name: "Salva cliente" }).click();
  await expect(page.getByText("portone@example.test", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: "Indietro" }).click();

  await page.getByRole("button", { name: "Listino", exact: true }).click();
  await page.getByRole("button", { name: /^Finitura portone/ }).click();
  await page.getByRole("textbox", { name: "Importo a corpo (€)" }).fill("520");
  await page.getByRole("button", { name: "Salva nel listino" }).click();
  await expect(page.getByRole("button", { name: /Finitura portone.*520,00/ })).toBeVisible();
  expect(prices[activityA][0].rate).toBe("520");
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: /Restauro portone.*Cliente Portone/ }).click();
  await expect(page.getByRole("textbox", { name: "Importo a corpo (€)" })).toHaveValue("410,50");
});

test("importa l’Excel nel listino dell’attività selezionata", async ({ page, baseURL }) => {
  test.setTimeout(35_000);
  const { prices } = await fixture(page, baseURL, alice);
  await page.goto("/");
  await page.getByRole("button", { name: "Finiture Alba", exact: true }).click();
  await page.getByRole("button", { name: "Listino", exact: true }).click();
  await page.getByRole("button", { name: "Importa Excel" }).click();
  await page.locator('input[type="file"]').setInputFiles(fileURLToPath(new URL("./fixtures/listino.xlsx", import.meta.url)));
  await page.getByRole("combobox", { name: "Descrizione" }).selectOption("0");
  await page.getByRole("combobox", { name: "Unità di misura" }).selectOption("1");
  await page.getByRole("combobox", { name: "Prezzo unitario" }).selectOption("2");
  await page.getByRole("button", { name: "Importa 3 voci" }).click();
  await expect(page.getByRole("status").filter({ hasText: "3 voci salvate nel listino." })).toBeVisible();
  expect(prices[activityA]).toHaveLength(3);
  expect(prices[activityC]).toHaveLength(0);
});

test("ritenta una foto nelle note interne e la lascia fuori dall’anteprima cliente", async ({ page, baseURL }) => {
  test.setTimeout(45_000);
  const { photos, interruptPhoto } = await fixture(page, baseURL, alice);
  await page.goto("/");
  await page.getByRole("button", { name: "Finiture Alba", exact: true }).click();
  await page.getByRole("button", { name: /^A corpo / }).click();
  await page.getByRole("textbox", { name: "Nome del lavoro" }).fill("Finitura soggiorno");
  await page.getByRole("textbox", { name: "Cliente", exact: true }).fill("Cliente di prova");
  const amount = page.getByRole("textbox", { name: "Importo a corpo (€)" });
  await amount.fill("380");
  await amount.press("Tab");
  await expect(page.getByText("Bozza salvata nell’attività", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Foto e campioni interni" }).click();
  await expect(page.getByRole("button", { name: "Aggiungi foto o campione" })).toBeVisible();
  interruptPhoto();
  await page.locator('input[type="file"]').setInputFiles({
    name: "campione.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==", "base64"),
  });
  await expect(page.getByRole("alert")).toContainText("Caricamento interrotto");
  await page.getByRole("button", { name: "Riprova invio" }).click();
  await page.getByRole("button", { name: "Apri campione.png" }).click();
  await expect(page.getByRole("img", { name: "campione.png" })).toBeVisible();
  expect([...photos.values()].map(({ state }) => state)).toEqual(["ready"]);
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: "Apri anteprima" }).click();
  await expect(page.getByRole("article", { name: "Documento per il cliente" })).toContainText("380,00");
  await expect(page.getByRole("article", { name: "Documento per il cliente" })).not.toContainText("campione.png");
  await page.getByRole("button", { name: "Indietro" }).click();
  await page.getByRole("button", { name: "Foto e campioni interni" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Rimuovi campione.png" }).click();
  await expect(page.getByText("Nessuna foto allegata.")).toBeVisible();
  expect(photos.size).toBe(0);
});
