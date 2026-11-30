import { expect, test, type Page } from "@playwright/test";

const email = "alba@example.test";
const password = "password-di-prova";
const expired = "Il link è scaduto o è già stato usato.";

async function authFixture(page: Page, baseURL: string) {
  const requests = { registrations: 0, confirmations: 0, acceptedConfirmations: 0, recoveries: 0, resets: 0 };
  const origin = new URL(baseURL).origin;
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-neon-client-info",
  };
  await page.route("https://auth.myllo.test/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(request.url()).pathname.replace("/neondb/auth", "");
    if (path === "/get-session") return route.fulfill({ json: null, headers });
    const body = request.postDataJSON();
    if (path === "/sign-up/email") {
      requests.registrations++;
      expect(body.callbackURL).toBe(origin + "/?accesso=conferma");
      expect(body.name).toBe("Alba");
      expect(body.email).toBe(email);
      return route.fulfill({ json: { user: { id: "alba", email, emailVerified: false }, token: null }, headers });
    }
    if (path === "/sign-in/email") {
      return route.fulfill({ status: 403, json: { code: "EMAIL_NOT_VERIFIED", message: "Verify email" }, headers });
    }
    if (path === "/send-verification-email") {
      requests.confirmations++;
      expect(body.callbackURL).toBe(origin + "/?accesso=conferma");
      if (requests.confirmations === 1) return route.fulfill({ status: 503, json: { message: "SMTP unavailable" }, headers });
      requests.acceptedConfirmations++;
      return route.fulfill({ json: { status: true }, headers });
    }
    if (path === "/request-password-reset") {
      requests.recoveries++;
      expect(body.redirectTo).toBe(origin + "/?accesso=nuova-password");
      return route.fulfill({ json: { status: true }, headers });
    }
    if (path === "/reset-password") {
      requests.resets++;
      expect(body.token).toBe("reset-fittizio");
      expect(body.newPassword).toBe(password);
      if (requests.resets > 1) return route.fulfill({ status: 400, json: { code: "INVALID_TOKEN", message: "Link reused" }, headers });
      return route.fulfill({ json: { status: true }, headers });
    }
    return route.fulfill({ status: 404, json: { message: "Unknown test route" }, headers });
  });
  return requests;
}

test("registra una volta e permette un solo ritentativo di conferma dopo un errore", async ({ page, baseURL }) => {
  const requests = await authFixture(page, baseURL!);
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Crea account", exact: true }).click();
  await page.getByRole("textbox", { name: "Nome", exact: true }).fill("Alba");
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Ripeti password").fill(password);
  await page.getByRole("button", { name: "Registrati" }).click();
  await expect(page.getByRole("heading", { name: "Conferma l’email" })).toBeVisible();
  expect(requests.registrations).toBe(1);
  const resend = page.getByRole("button", { name: "Invia link di conferma" });
  await expect(resend).toBeDisabled();
  await page.clock.fastForward(61_000);
  await resend.click();
  await expect(page.getByRole("alert")).toContainText("Invio non confermato.");
  await expect(resend).toBeDisabled();
  expect(requests.confirmations).toBe(1);
  await page.clock.fastForward(61_000);
  await resend.click();
  await expect(page.getByRole("status")).toContainText("riceverai un link");
  await expect(resend).toBeDisabled();
  expect(requests.confirmations).toBe(2);
  expect(requests.acceptedConfirmations).toBe(1);
});

test("rimuove i token dalla barra e gestisce un link di recupero scaduto o già usato", async ({ page, baseURL }) => {
  const requests = await authFixture(page, baseURL!);
  await page.goto("/?accesso=nuova-password&error=INVALID_TOKEN");
  await expect(page.getByRole("alert")).toContainText(expired);
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  await page.getByRole("button", { name: "Invia link di recupero" }).click();
  await expect(page.getByRole("status")).toContainText("Se l’indirizzo è associato a un account");
  expect(requests.recoveries).toBe(1);

  const link = "/?accesso=nuova-password&token=reset-fittizio";
  async function submitReset() {
    await page.goto(link);
    await expect(page.getByRole("heading", { name: "Imposta la nuova password" })).toBeVisible();
    await expect(page).toHaveURL(baseURL! + "/");
    await page.getByLabel("Nuova password", { exact: true }).fill(password);
    await page.getByLabel("Ripeti password").fill(password);
    await page.getByRole("button", { name: "Salva nuova password" }).click();
  }
  await submitReset();
  await expect(page.getByRole("status")).toContainText("Password aggiornata.");
  await submitReset();
  await expect(page.getByRole("heading", { name: "Recupera l’accesso" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(expired);
  expect(requests.resets).toBe(2);
});

test("guida all’invio di una nuova conferma dal login o da un link scaduto", async ({ page, baseURL }) => {
  await authFixture(page, baseURL!);
  await page.goto("/");
  await page.getByRole("textbox", { name: "Email", exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Conferma l’email" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Email", exact: true })).toHaveValue(email);
  await page.goto("/?accesso=conferma&error=TOKEN_EXPIRED");
  await expect(page.getByRole("heading", { name: "Conferma l’email" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(expired);
  await expect(page).toHaveURL(baseURL! + "/");
});
