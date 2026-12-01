import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useKeyboard } from "./mobile";
import { ApiError, type BusinessLogo, type WorkspaceApi } from "./workspace-api";
import { logoMediaTypes, maxLogoBytes } from "./workspace-logo-limits";

export function WorkspaceLogo({ api, workspace, editable }: { api: WorkspaceApi; workspace: string; editable: boolean }) {
  const [logo, setLogo] = useState<BusinessLogo>();
  const [preview, setPreview] = useState<{ version: number; url: string }>();
  const [previewError, setPreviewError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const scope = useRef<AbortController>(undefined);
  const writing = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const keyboard = useKeyboard();
  const previewVersion = logo?.present && logo.available ? logo.version : undefined;

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    api.businessLogo(workspace, controller.signal).then((value) => {
      if (!controller.signal.aborted) setLogo(value);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Impossibile caricare il logo.");
    });
    return () => controller.abort();
  }, [api, workspace, attempt]);

  useEffect(() => {
    if (previewVersion === undefined) return;
    const controller = new AbortController();
    let url: string | undefined;
    setPreviewError(false);
    api.businessLogoContent(workspace, controller.signal).then((image) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(image);
      setPreview({ version: previewVersion, url });
    }).catch(() => {
      if (!controller.signal.aborted) setPreviewError(true);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [api, workspace, attempt, previewVersion]);

  function reload() {
    setLogo(undefined);
    setPreview(undefined);
    setPreviewError(false);
    setAttempt((current) => current + 1);
  }

  async function save(file?: File) {
    const signal = scope.current?.signal;
    if (!editable || !logo?.available || !signal || writing.current) return;
    writing.current = true;
    setPending(true);
    setConfirmRemoval(false);
    setError("");
    setMessage("");
    try {
      const updated = await api.saveBusinessLogo(workspace, logo.version, signal, file);
      if (signal.aborted) return;
      setLogo(updated);
      setMessage(file ? "Logo salvato." : updated.present ? "È già stato caricato un nuovo logo." : "Logo rimosso.");
    } catch (problem) {
      if (signal.aborted) return;
      if (problem instanceof ApiError && problem.status === 409) {
        setError("Il logo è cambiato altrove. Controlla la scheda prima di riprovare.");
        reload();
      } else if (problem instanceof ApiError && problem.code === "invalid_logo_image") {
        setError("Scegli un’immagine statica leggibile. Prova con un file di 2.048 × 2.048 px o meno.");
      } else if (problem instanceof ApiError && problem.status === 415) {
        setError("Scegli un’immagine PNG, JPG o WebP.");
      } else if (file) {
        setError("Impossibile salvare il logo. Riprova.");
      } else {
        setError("Impossibile completare la rimozione. Riprova.");
        reload();
      }
    } finally {
      writing.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size === 0 || file.size > maxLogoBytes || (file.type && !logoMediaTypes.includes(file.type))) {
      setMessage("");
      setError("Scegli un’immagine PNG, JPG o WebP fino a 1 MB.");
      return;
    }
    void save(file);
  }

  const image = logo?.present && preview && preview.version === previewVersion ? preview.url : undefined;
  return <section className="myllo-business-logo" aria-label="Logo dell’attività">
    <h2>Logo dell’attività</h2>
    {!logo && !error && <p className="myllo-subtle" role="status">Caricamento del logo…</p>}
    {logo && !logo.available && <p className="myllo-subtle">Il servizio per il logo è temporaneamente indisponibile.</p>}
    {image && !previewError && <img src={image} alt="Logo aziendale" onError={() => setPreviewError(true)} />}
    {logo?.present && logo.available && !image && !previewError && <p className="myllo-subtle" role="status">Caricamento dell’immagine…</p>}
    {logo?.available && !logo.present && !logo.cleanupPending && !editable && <p className="myllo-subtle">Nessun logo caricato.</p>}
    {previewError && <p className="myllo-error" role="alert">Impossibile visualizzare l’immagine.</p>}
    {editable && logo?.available && !logo.cleanupPending && <>
      <p className="myllo-subtle">PNG, JPG o WebP, massimo 1 MB.</p>
      <input ref={input} type="file" accept={logoMediaTypes.join(",")} onChange={chooseFile} hidden />
      {confirmRemoval
        ? <>
          <p>Rimuovere il logo dell’attività?</p>
          <div className="myllo-logo-actions">
            <button type="button" className="myllo-secondary" onClick={() => void save()}>Conferma rimozione</button>
            <button type="button" className="myllo-quiet-button" onClick={() => setConfirmRemoval(false)}>Annulla</button>
          </div>
        </>
        : <div className="myllo-logo-actions">
          <button type="button" className="myllo-secondary" disabled={pending} onClick={() => { keyboard.hide(); input.current?.click(); }}>
            {logo.present ? "Sostituisci logo" : "Carica logo"}
          </button>
          {logo.present && <button type="button" className="myllo-quiet-button" disabled={pending} onClick={() => setConfirmRemoval(true)}>Rimuovi logo</button>}
        </div>}
    </>}
    {editable && logo?.available && logo.cleanupPending && <button type="button" className="myllo-secondary" disabled={pending} onClick={() => void save()}>
      Completa rimozione
    </button>}
    {pending && <p role="status">Operazione in corso…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p className="myllo-error" role="alert">{error}</p>}
    {((!logo && error) || previewError) && <button type="button" className="myllo-secondary" disabled={pending} onClick={() => { setError(""); reload(); }}>Ricarica logo</button>}
  </section>;
}
