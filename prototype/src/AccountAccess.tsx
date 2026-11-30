import { createAuthClient } from "@neon/auth";
import { BetterAuthReactAdapter } from "@neon/auth/react/adapters";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { KeyboardInput, MobileScroll, useKeyboard, useMobileDevice } from "./mobile";

type Mode = "sign-in" | "register" | "verify" | "recover" | "reset";
export type Account = { id: string; email: string; emailVerified?: boolean };
type ReturnLink = { kind: "confirm"; failed: boolean } | { kind: "reset"; token?: string };
const invalidLink = "Il link è scaduto o è già stato usato. Richiedine uno nuovo.";
const waitBeforeResend = 60_000;

export function createMylloAuth(url: string) {
  return createAuthClient(url, {
    adapter: BetterAuthReactAdapter({ fetchOptions: { credentials: "include" } }),
  });
}

type AuthClient = ReturnType<typeof createMylloAuth>;

export function AccessPanel({ title, children }: { title: string; children?: ReactNode }) {
  const { device } = useMobileDevice();
  return <MobileScroll className="app-screen myllo-screen myllo-access">
    <main className="myllo-main" style={{ paddingTop: device.geometry.safeArea.top + 26 }}>
      <span className="myllo-wordmark">Myllo</span>
      <h1>{title}</h1>
      {children}
    </main>
  </MobileScroll>;
}

export function accountReturnLink(): ReturnLink | undefined {
  const params = new URLSearchParams(window.location.search);
  if (params.get("accesso") === "conferma") return { kind: "confirm", failed: params.has("error") };
  if (params.get("accesso") !== "nuova-password") return;
  const token = params.get("token");
  return {
    kind: "reset",
    token: token && !params.has("error") && /^[a-z0-9._~-]{1,2048}$/i.test(token) ? token : undefined,
  };
}

export function removeAccountLinkFromAddress() {
  const url = new URL(window.location.href);
  for (const key of ["accesso", "token", "error", "error_description"]) url.searchParams.delete(key);
  window.history.replaceState(window.history.state, "", url);
}

function returnUrl(mode: "conferma" | "nuova-password") {
  const url = new URL("/", window.location.origin);
  url.searchParams.set("accesso", mode);
  return url.href;
}

function authError(problem: unknown) {
  if (!problem || typeof problem !== "object") return {};
  const error = problem as { code?: string; status?: number; statusCode?: number; error?: { code?: string; status?: number } };
  return { code: error.error?.code ?? error.code, status: error.error?.status ?? error.status ?? error.statusCode };
}

const forms = {
  "sign-in": { title: "Accedi a Myllo", action: "Accedi" },
  register: { title: "Crea il tuo account", action: "Registrati" },
  verify: { title: "Conferma l’email", action: "Invia link di conferma" },
  recover: { title: "Recupera l’accesso", action: "Invia link di recupero" },
  reset: { title: "Imposta la nuova password", action: "Salva nuova password" },
} satisfies Record<Mode, { title: string; action: string }>;

export default function AccountAccess({ auth, emailFlows, link, unverifiedEmail, onAccount }: {
  auth: AuthClient;
  emailFlows: boolean;
  link?: ReturnLink;
  unverifiedEmail?: string;
  onAccount: (account: Account) => void;
}) {
  const initialMode = link?.kind === "reset" ? (link.token ? "reset" : "recover")
    : unverifiedEmail || (link?.kind === "confirm" && link.failed) ? "verify" : "sign-in";
  const failedLink = link && (link.kind === "confirm" ? link.failed : !link.token);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [token, setToken] = useState(link?.kind === "reset" ? link.token : undefined);
  const [email, setEmail] = useState(unverifiedEmail ?? "");
  const [status, setStatus] = useState(link?.kind === "confirm" && !link.failed ? "Accedi per continuare dopo aver confermato l’email." : "");
  const [error, setError] = useState(failedLink ? invalidLink : "");
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inFlight = useRef(false);
  const keyboard = useKeyboard();
  const emailRequest = mode === "verify" || mode === "recover" || mode === "register";

  useEffect(() => () => clearTimeout(timer.current), []);

  function navigate(next: Mode) {
    keyboard.hide();
    setMode(next);
    setStatus("");
    setError("");
    if (mode === "reset") setToken(undefined);
  }

  function coolDown() {
    clearTimeout(timer.current);
    setCooldown(true);
    timer.current = setTimeout(() => setCooldown(false), waitBeforeResend);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || (emailRequest && cooldown)) return;
    const form = new FormData(event.currentTarget);
    const address = email.trim();
    const password = String(form.get("password") ?? "");
    if ((mode === "register" || mode === "reset") && password !== form.get("repeat-password")) {
      setError("Le due password devono coincidere.");
      return;
    }

    keyboard.hide();
    inFlight.current = true;
    setPending(true);
    setError("");
    setStatus("");
    try {
      switch (mode) {
        case "sign-in": {
          const result = await auth.signIn.email({ email: address, password, rememberMe: false });
          if (emailFlows && result.data?.user && result.data.user.emailVerified !== true) {
            navigate("verify");
            setStatus("Conferma l’email per accedere.");
            return;
          }
          if (result.error) throw result.error;
          if (!result.data?.user) {
            setError("Accesso non riuscito. Controlla email e password.");
            return;
          }
          onAccount(result.data.user);
          break;
        }
        case "register": {
          const name = String(form.get("name") ?? "").trim();
          if (!name) {
            setError("Inserisci il tuo nome.");
            return;
          }
          const result = await auth.signUp.email({ name, email: address, password, callbackURL: returnUrl("conferma") });
          if (result.error) throw result.error;
          navigate("verify");
          setStatus("Controlla la posta per confermare il tuo indirizzo.");
          coolDown();
          break;
        }
        case "verify": {
          const result = await auth.sendVerificationEmail({ email: address, callbackURL: returnUrl("conferma") });
          if (result.error) throw result.error;
          setStatus("Se l’indirizzo richiede conferma, riceverai un link.");
          coolDown();
          break;
        }
        case "recover": {
          const result = await auth.requestPasswordReset({ email: address, redirectTo: returnUrl("nuova-password") });
          if (result.error) throw result.error;
          setStatus("Se l’indirizzo è associato a un account, riceverai un link per cambiare la password.");
          coolDown();
          break;
        }
        case "reset": {
          if (!token) {
            navigate("recover");
            setError(invalidLink);
            return;
          }
          const result = await auth.resetPassword({ token, newPassword: password });
          if (result.error) throw result.error;
          navigate("sign-in");
          setStatus("Password aggiornata. Accedi con la nuova password.");
          break;
        }
      }
    } catch (problem) {
      const { code, status } = authError(problem);
      if (emailFlows && mode === "sign-in" && code === "EMAIL_NOT_VERIFIED") {
        navigate("verify");
        setStatus("Conferma l’email per accedere.");
        coolDown();
      } else if (mode === "register" && (code === "USER_ALREADY_EXISTS" || code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")) {
        navigate("verify");
        setStatus("Controlla la posta per confermare il tuo indirizzo.");
        coolDown();
      } else if (mode === "verify" && (code === "USER_NOT_FOUND" || code === "EMAIL_ALREADY_VERIFIED")) {
        setStatus("Se l’indirizzo richiede conferma, riceverai un link.");
        coolDown();
      } else if (mode === "reset" && (code === "INVALID_TOKEN" || code === "TOKEN_EXPIRED")) {
        navigate("recover");
        setError(invalidLink);
      } else if (status === 429) {
        if (emailRequest) coolDown();
        setError("Troppi tentativi. Attendi prima di riprovare.");
      } else if (emailRequest) {
        coolDown();
        setError("Invio non confermato. Controlla la posta prima di riprovare.");
      } else if (mode === "sign-in" && status && status < 500) {
        setError("Accesso non riuscito. Controlla email e password.");
      } else {
        setError(mode === "reset" ? "Impossibile cambiare la password. Riprova." : "Servizio di accesso non disponibile. Riprova.");
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const newPassword = mode === "register" || mode === "reset";
  const { title, action } = forms[mode];
  return <AccessPanel title={title}>
    <form key={mode} className="myllo-form" onSubmit={submit}>
      {mode === "register" && <label className="myllo-field">
        <span>Nome</span><KeyboardInput name="name" autoComplete="name" maxLength={100} required />
      </label>}
      {mode !== "reset" && <label className="myllo-field">
        <span>Email</span><KeyboardInput name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" maxLength={254} required />
      </label>}
      {(mode === "sign-in" || newPassword) && <label className="myllo-field">
        <span>{mode === "reset" ? "Nuova password" : "Password"}</span>
        <KeyboardInput name="password" type="password" autoComplete={newPassword ? "new-password" : "current-password"}
          minLength={newPassword ? 8 : undefined} maxLength={newPassword ? 128 : undefined} required />
      </label>}
      {newPassword && <label className="myllo-field">
        <span>Ripeti password</span>
        <KeyboardInput name="repeat-password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      </label>}
      {status && <p className="myllo-subtle" role="status">{status}</p>}
      {error && <p className="myllo-error" role="alert">{error}</p>}
      <button className="myllo-primary" type="submit" disabled={pending || (emailRequest && cooldown)}>
        {pending ? "Attendi…" : action}
      </button>
      {emailRequest && cooldown && <p className="myllo-subtle">Attendi un minuto tra le richieste.</p>}
    </form>
    {emailFlows && mode === "sign-in" && <>
      <button className="myllo-quiet-button" type="button" disabled={pending} onClick={() => navigate("register")}>Crea account</button>
      <button className="myllo-quiet-button" type="button" disabled={pending} onClick={() => navigate("recover")}>Password dimenticata?</button>
      <button className="myllo-quiet-button" type="button" disabled={pending} onClick={() => navigate("verify")}>Richiedi conferma email</button>
    </>}
    {mode !== "sign-in" && <button className="myllo-quiet-button" type="button" disabled={pending} onClick={() => navigate("sign-in")}>Torna all’accesso</button>}
  </AccessPanel>;
}
