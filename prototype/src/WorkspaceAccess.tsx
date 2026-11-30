import { createAuthClient } from "@neon/auth";
import { BetterAuthReactAdapter } from "@neon/auth/react/adapters";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { KeyboardInput, MobileScroll, useKeyboard, useMobileDevice } from "./mobile";
import type { ConnectedDrafts } from "./use-workspace-drafts";
import { ApiError, workspaceApi, type QuotePage, type Workspace, type WorkspaceApi } from "./workspace-api";

type Account = { id: string; email: string };
type RenderEditor = (connected: ConnectedDrafts, leave: () => void) => ReactNode;

function AccessPanel({ title, children }: { title: string; children?: ReactNode }) {
  const { device } = useMobileDevice();
  return <MobileScroll className="app-screen myllo-screen myllo-access">
    <main className="myllo-main" style={{ paddingTop: device.geometry.safeArea.top + 26 }}>
      <span className="myllo-wordmark">Myllo</span>
      <h1>{title}</h1>
      {children}
    </main>
  </MobileScroll>;
}

function belongsTo(token: string, actor: string) {
  try {
    const value = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)).sub === actor;
  } catch {
    return false;
  }
}

function WorkspaceEntry({ api, workspace, leave, children }: {
  api: WorkspaceApi; workspace: Workspace; leave: () => void; children: RenderEditor;
}) {
  const [initial, setInitial] = useState<QuotePage>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const connected = useMemo(() => initial && { api, workspace, initial }, [api, workspace, initial]);

  useEffect(() => {
    const controller = new AbortController();
    api.page(workspace.id, null, controller.signal).then((page) => {
      if (!controller.signal.aborted) setInitial(page);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [api, workspace.id, attempt]);

  if (connected) return children(connected, leave);
  return <AccessPanel title={workspace.name}>
    {failed ? <>
      <p className="myllo-error" role="alert">Impossibile caricare i preventivi.</p>
      <button className="myllo-secondary" type="button" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>Riprova</button>
    </> : <p role="status">Caricamento dei preventivi…</p>}
    <button className="myllo-quiet-button" type="button" onClick={leave}>Torna alle attività</button>
  </AccessPanel>;
}

export default function WorkspaceAccess({ authUrl, children }: { authUrl: string; children: RenderEditor }) {
  const [auth] = useState(() => createAuthClient(authUrl, {
    adapter: BetterAuthReactAdapter({ fetchOptions: { credentials: "include" } }),
  }));
  const [account, setAccount] = useState<Account | null>();
  const [workspaces, setWorkspaces] = useState<Workspace[]>();
  const [selected, setSelected] = useState<Workspace>();
  const [sessionFailed, setSessionFailed] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [listAttempt, setListAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const keyboard = useKeyboard();
  const actor = account?.id;
  const api = useMemo(() => actor ? workspaceApi(async () => {
    const result = await auth.getSession();
    const token = result.data?.session?.token;
    if (result.error || !token || !belongsTo(token, actor)) throw new ApiError(401);
    return token;
  }) : undefined, [actor, auth]);

  useEffect(() => {
    let stopped = false;
    auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      if (!stopped) setAccount(data?.user ?? null);
    }).catch(() => {
      if (!stopped) setSessionFailed(true);
    });
    return () => { stopped = true; };
  }, [auth, sessionAttempt]);

  useEffect(() => {
    if (!api) return;
    const controller = new AbortController();
    api.workspaces(controller.signal).then((items) => {
      if (!controller.signal.aborted) setWorkspaces(items);
    }).catch(() => {
      if (!controller.signal.aborted) setListFailed(true);
    });
    return () => controller.abort();
  }, [api, listAttempt]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    keyboard.hide();
    setPending(true);
    setMessage("");
    try {
      const result = await auth.signIn.email({ email, password, rememberMe: false });
      if (!result.data?.user || result.error) {
        setMessage("Accesso non riuscito. Controlla email e password.");
        return;
      }
      setAccount(result.data.user);
    } catch {
      setMessage("Servizio di accesso non disponibile. Riprova.");
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    setPending(true);
    setMessage("");
    try {
      const result = await auth.signOut();
      if (result.error) throw result.error;
      setSelected(undefined);
      setWorkspaces(undefined);
      setListFailed(false);
      setAccount(null);
    } catch {
      setMessage("Impossibile uscire. Riprova.");
    } finally {
      setPending(false);
    }
  }

  if (account === undefined) return <AccessPanel title="Accedi a Myllo">
    {sessionFailed ? <>
      <p className="myllo-error" role="alert">Impossibile verificare la sessione.</p>
      <button className="myllo-secondary" type="button" onClick={() => { setSessionFailed(false); setSessionAttempt((value) => value + 1); }}>Riprova</button>
    </> : <p role="status">Verifica dell’accesso…</p>}
  </AccessPanel>;

  if (account && api && selected) return <WorkspaceEntry key={selected.id} api={api} workspace={selected} leave={() => setSelected(undefined)}>{children}</WorkspaceEntry>;

  if (account) return <AccessPanel title="Le tue attività">
    <p className="myllo-subtle">{account.email}</p>
    {workspaces?.map((workspace) => <button key={workspace.id} className="myllo-secondary" type="button" disabled={pending} onClick={() => setSelected(workspace)}>
      {workspace.name}{workspace.role === "viewer" && " · Sola lettura"}
    </button>)}
    {listFailed ? <>
      <p className="myllo-error" role="alert">Impossibile caricare le attività.</p>
      <button className="myllo-secondary" type="button" disabled={pending} onClick={() => { setListFailed(false); setListAttempt((value) => value + 1); }}>Riprova</button>
    </> : !workspaces ? <p role="status">Caricamento delle attività…</p> : workspaces.length === 0 && <p>Il tuo account non è ancora associato a un’attività.</p>}
    <button className="myllo-quiet-button" type="button" disabled={pending} onClick={() => { void signOut(); }}>Esci</button>
    {message && <p className="myllo-error" role="alert">{message}</p>}
  </AccessPanel>;

  return <AccessPanel title="Accedi a Myllo">
    <form className="myllo-form" onSubmit={signIn}>
      <label className="myllo-field">
        <span>Email</span><KeyboardInput name="email" type="email" autoComplete="username" required />
      </label>
      <label className="myllo-field">
        <span>Password</span><KeyboardInput name="password" type="password" autoComplete="current-password" required />
      </label>
      {message && <p className="myllo-error" role="alert">{message}</p>}
      <button className="myllo-primary" type="submit" disabled={pending}>{pending ? "Accesso in corso…" : "Accedi"}</button>
    </form>
  </AccessPanel>;
}
