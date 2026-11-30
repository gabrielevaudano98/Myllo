import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import AccountAccess, { AccessPanel, accountReturnLink, createMylloAuth, removeAccountLinkFromAddress, type Account } from "./AccountAccess";
import { FirstWorkspace, WorkspaceProfile } from "./WorkspaceSetup";
import type { ConnectedDrafts } from "./use-workspace-drafts";
import { ApiError, workspaceApi, type QuotePage, type Workspace, type WorkspaceApi } from "./workspace-api";

type RenderEditor = (connected: ConnectedDrafts, leave: () => void) => ReactNode;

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
  const emailFlows = import.meta.env.VITE_MYLLO_ACCOUNT_EMAILS === "true";
  const [auth] = useState(() => createMylloAuth(authUrl));
  const [returnLink, setReturnLink] = useState(accountReturnLink);
  const [account, setAccount] = useState<Account | null | undefined>(() => emailFlows && returnLink?.kind === "reset" ? null : undefined);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string>();
  const [workspaces, setWorkspaces] = useState<Workspace[]>();
  const [selected, setSelected] = useState<Workspace>();
  const [editing, setEditing] = useState<Workspace>();
  const [sessionFailed, setSessionFailed] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [listAttempt, setListAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const actor = account?.id;
  const editingId = editing?.id;
  const renameActivity = useCallback((name: string) => {
    setWorkspaces((items) => items?.map((item) => item.id === editingId ? { ...item, name } : item));
  }, [editingId]);
  const api = useMemo(() => actor ? workspaceApi(async () => {
    const result = await auth.getSession();
    const token = result.data?.session?.token;
    if (result.error || !token || !belongsTo(token, actor)) throw new ApiError(401);
    return token;
  }) : undefined, [actor, auth]);

  useEffect(() => {
    if (returnLink) removeAccountLinkFromAddress();
  }, [returnLink]);

  useEffect(() => {
    if (emailFlows && returnLink?.kind === "reset") return;
    let stopped = false;
    auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      if (stopped) return;
      if (emailFlows && data?.user && !data.user.emailVerified) {
        setUnverifiedEmail(data.user.email);
        setAccount(null);
      } else {
        setAccount(data?.user ?? null);
      }
    }).catch(() => {
      if (!stopped) setSessionFailed(true);
    });
    return () => { stopped = true; };
  }, [auth, emailFlows, returnLink, sessionAttempt]);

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

  async function signOut() {
    setPending(true);
    setMessage("");
    try {
      const result = await auth.signOut();
      if (result.error) throw result.error;
      setSelected(undefined);
      setEditing(undefined);
      setWorkspaces(undefined);
      setListFailed(false);
      setReturnLink(undefined);
      setUnverifiedEmail(undefined);
      setAccount(null);
    } catch {
      setMessage("Impossibile uscire. Riprova.");
    } finally {
      setPending(false);
    }
  }

  function reloadActivities() {
    setListFailed(false);
    setWorkspaces(undefined);
    setListAttempt((value) => value + 1);
  }

  if (account === undefined) return <AccessPanel title="Accedi a Myllo">
    {sessionFailed ? <>
      <p className="myllo-error" role="alert">Impossibile verificare la sessione.</p>
      <button className="myllo-secondary" type="button" onClick={() => { setSessionFailed(false); setSessionAttempt((value) => value + 1); }}>Riprova</button>
    </> : <p role="status">Verifica dell’accesso…</p>}
  </AccessPanel>;

  if (account && api && selected) return <WorkspaceEntry key={selected.id} api={api} workspace={selected} leave={() => setSelected(undefined)}>{children}</WorkspaceEntry>;
  if (account && api && editing) return <WorkspaceProfile key={editing.id} api={api} workspace={editing}
    renamed={renameActivity} close={() => setEditing(undefined)} />;

  if (account) return <AccessPanel title="Le tue attività">
    <p className="myllo-subtle">{account.email}</p>
    {workspaces?.map((workspace) => <div key={workspace.id} className="myllo-activity-choice">
      <button className="myllo-secondary" type="button" disabled={pending} onClick={() => setSelected(workspace)}>
        {workspace.name}{workspace.role === "viewer" && " · Sola lettura"}
      </button>
      <button className="myllo-quiet-button" type="button" aria-label={`Dati attività ${workspace.name}`}
        disabled={pending} onClick={() => setEditing(workspace)}>Dati attività</button>
    </div>)}
    {listFailed ? <>
      <p className="myllo-error" role="alert">Impossibile caricare le attività.</p>
      <button className="myllo-secondary" type="button" disabled={pending} onClick={reloadActivities}>Riprova</button>
    </> : !workspaces ? <p role="status">Caricamento delle attività…</p> : workspaces.length === 0 && api && (
      account.emailVerified === true
        ? <FirstWorkspace api={api} refresh={reloadActivities} created={(workspace) => { setWorkspaces([workspace]); setSelected(workspace); }} />
        : <p>Conferma l’email per creare la tua prima attività.</p>
    )}
    <button className="myllo-quiet-button" type="button" disabled={pending} onClick={() => { void signOut(); }}>Esci</button>
    {message && <p className="myllo-error" role="alert">{message}</p>}
  </AccessPanel>;

  return <AccountAccess auth={auth} emailFlows={emailFlows} link={emailFlows ? returnLink : undefined}
    unverifiedEmail={unverifiedEmail} onAccount={setAccount} />;
}
