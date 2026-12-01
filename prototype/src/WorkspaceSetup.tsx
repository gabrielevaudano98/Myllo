import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AccessPanel } from "./AccountAccess";
import { KeyboardInput, useKeyboard } from "./mobile";
import { ApiError, type BusinessProfile, type Workspace, type WorkspaceApi } from "./workspace-api";
import { WorkspaceLogo } from "./WorkspaceLogo";

export function FirstWorkspace({ api, created, refresh }: {
  api: WorkspaceApi; created: (workspace: Workspace) => void; refresh: () => void;
}) {
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController>(undefined);
  const keyboard = useKeyboard();

  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || !name.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    keyboard.hide();
    setPending(true);
    setError("");
    try {
      const workspace = await api.createWorkspace(name.trim(), signal);
      if (!signal.aborted) created(workspace);
    } catch (problem) {
      if (signal.aborted) return;
      if (problem instanceof ApiError && problem.code === "workspace_exists") {
        refresh();
      } else {
        setError(problem instanceof ApiError && problem.code === "email_unverified"
          ? "Conferma l’email, poi accedi di nuovo per creare l’attività."
          : "Impossibile creare l’attività. Riprova.");
      }
    } finally {
      request.current = undefined;
      if (!signal.aborted) setPending(false);
    }
  }

  return <form className="myllo-form" onSubmit={submit}>
    <h2>Crea la tua prima attività</h2>
    <label className="myllo-field">
      <span>Nome dell’attività</span>
      <KeyboardInput value={name} onChange={(event) => setName(event.target.value)} autoComplete="organization" maxLength={160} required />
    </label>
    {error && <p className="myllo-error" role="alert">{error}</p>}
    <button className="myllo-primary" type="submit" disabled={pending || !name.trim()}>
      {pending ? "Creazione in corso…" : "Crea attività"}
    </button>
  </form>;
}

const profileFields = [
  { field: "name", label: "Nome dell’attività", type: "text", max: 160, autocomplete: "organization" },
  { field: "email", label: "Email dell’attività", type: "email", max: 254, autocomplete: "email" },
  { field: "phone", label: "Telefono", type: "tel", max: 60, autocomplete: "tel" },
  { field: "address", label: "Sede o indirizzo", type: "text", max: 250, autocomplete: "street-address" },
  { field: "taxNumber", label: "Partita IVA o codice fiscale", type: "text", max: 32, autocomplete: "off" },
] as const;

export function WorkspaceProfile({ api, workspace, renamed, close }: {
  api: WorkspaceApi; workspace: Workspace; renamed: (name: string) => void; close: () => void;
}) {
  const [value, setValue] = useState<BusinessProfile>();
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const scope = useRef<AbortController>(undefined);
  const writing = useRef(false);
  const keyboard = useKeyboard();
  const editable = workspace.role === "owner";

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    const { signal } = controller;
    api.businessProfile(workspace.id, signal).then((profile) => {
      if (!signal.aborted) {
        setValue(profile);
        renamed(profile.name);
      }
    }).catch(() => {
      if (!signal.aborted) setError("Impossibile caricare i dati dell’attività.");
    }).finally(() => {
      if (!signal.aborted) setRefreshing(false);
    });
    return () => controller.abort();
  }, [api, workspace.id, attempt, renamed]);

  function reload() {
    keyboard.hide();
    setRefreshing(true);
    setError("");
    setMessage("");
    setConflict(false);
    setValue(undefined);
    setAttempt((current) => current + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const signal = scope.current?.signal;
    if (!editable || !value || !signal || writing.current || conflict || !value.name.trim()) return;
    writing.current = true;
    keyboard.hide();
    setPending(true);
    setMessage("");
    setError("");
    try {
      const profile = await api.updateBusinessProfile(workspace.id, value, signal);
      if (signal.aborted) return;
      setValue(profile);
      renamed(profile.name);
      setMessage("Dati dell’attività salvati.");
    } catch (problem) {
      if (signal.aborted) return;
      if (problem instanceof ApiError && problem.code === "profile_conflict") {
        setConflict(true);
        setError("I dati sono cambiati altrove. Ricarica la scheda prima di modificarla.");
      } else {
        setError("Impossibile salvare i dati dell’attività. Riprova.");
      }
    } finally {
      writing.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  let content: ReactNode;
  if (refreshing) content = <p role="status">Caricamento dei dati…</p>;
  else if (value) content = <form className="myllo-form" onSubmit={save}>
    {!editable && <p className="myllo-subtle">Sola lettura</p>}
    {profileFields.map(({ field, label, type, max, autocomplete }) => <label key={field} className="myllo-field">
      <span>{label}</span>
      <KeyboardInput type={type} autoComplete={autocomplete} maxLength={max} value={value[field]} readOnly={!editable}
        disabled={pending || conflict} required={field === "name"}
        onChange={(event) => setValue({ ...value, [field]: event.target.value })} />
    </label>)}
    {editable && <button className="myllo-primary" type="submit" disabled={pending || conflict || !value.name.trim()}>
      {pending ? "Salvataggio…" : "Salva dati attività"}
    </button>}
  </form>;

  return <AccessPanel title="Dati dell’attività">
    {content}
    {message && <p role="status">{message}</p>}
    {error && <p className="myllo-error" role="alert">{error}</p>}
    {error && (!value || conflict) && <button className="myllo-secondary" type="button" onClick={reload}>Ricarica dati</button>}
    {value && <WorkspaceLogo key={workspace.id} api={api} workspace={workspace.id} editable={editable} />}
    <button className="myllo-quiet-button" type="button" disabled={pending} onClick={() => { keyboard.hide(); close(); }}>Torna alle attività</button>
  </AccessPanel>;
}
