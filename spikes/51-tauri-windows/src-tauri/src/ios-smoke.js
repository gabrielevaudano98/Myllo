async function runIosQuoteSmoke(phase) {
  const originalTitle = "Ripresa disimpegno";
  const offlineTitle = "Ripresa disimpegno offline";
  const internalNote = "Campione da provare a luce naturale";
  const amount = "325,50";
  async function report(passed, detail) {
    try {
      await window.__TAURI__.core.invoke("ios_smoke_result", { phase, passed, detail });
    } catch (error) {
      const notice = document.createElement("pre");
      notice.textContent = `Esito iOS: ${detail}. Errore di registrazione: ${error}`;
      notice.style.cssText = "position:fixed;inset:auto 0 0;background:white;z-index:9999;white-space:pre-wrap;";
      document.body.append(notice);
    }
  }
  const current = (selector) => document.querySelector(`[data-flow-current="true"] ${selector}`);

  async function waitFor(read, description) {
    const deadline = Date.now() + 5000;
    do {
      const value = read();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    throw new Error(description);
  }

  function button(text) {
    return [...document.querySelectorAll('[data-flow-current="true"] button')]
      .find((element) => element.textContent.includes(text));
  }

  async function fill(selector, value) {
    const field = await waitFor(() => current(selector), `Campo mancante: ${selector}`);
    const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }

  async function expectSaved(offline) {
    const status = "Bozza salvata su questo dispositivo" + (offline ? ". Sei offline." : "");
    await waitFor(() => current('[role="status"]')?.textContent.trim() === status, `Stato atteso: ${status}`);
  }

  try {
    await waitFor(() => current("h1")?.textContent === "Nuovo preventivo", "Schermata iniziale assente");
    if (location.protocol !== "tauri:" || document.title !== "Myllo · Preventivi") {
      throw new Error(`Pagina inattesa: ${location.protocol} ${document.title}`);
    }

    if (phase === "create") {
      if (!window.isSecureContext || typeof crypto.randomUUID !== "function") {
        throw new Error("Contesto sicuro o crypto.randomUUID indisponibile");
      }

      (await waitFor(() => button("A corpo"), "Scelta A corpo assente")).click();
      await fill('[data-quote-field="title"]', originalTitle);
      await fill('[data-quote-field="client"]', "Cliente di prova");
      await fill('textarea[placeholder="Supporto, tinta o campione"]', internalNote);
      await fill('[data-quote-field="amount"]', amount);
      await expectSaved(false);

      // Exercise the UI's offline state without changing the runner's network.
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      window.dispatchEvent(new Event("offline"));
      await fill('[data-quote-field="title"]', offlineTitle);
      await expectSaved(true);
      await report(true, "Forfait creato e modifica offline salvata nella WKWebView");
      return;
    }

    (await waitFor(() => button(offlineTitle), "Bozza assente dopo il riavvio")).click();
    await waitFor(() => current('[data-quote-field="amount"]')?.value === amount, "Importo ripristinato diverso dal previsto");
    (await waitFor(() => button("Apri anteprima"), "Pulsante anteprima assente")).click();
    const preview = await waitFor(() => current('article[aria-label="Documento per il cliente"]'), "Anteprima cliente assente");
    const content = preview.textContent.replace(/\s+/gu, " ");
    if (!content.includes(amount + " €") || content.includes(internalNote)) {
      throw new Error("Totale atteso assente o nota interna visibile in anteprima");
    }
    await report(true, "Bozza riaperta dopo riavvio, anteprima da 325,50 € senza note interne");
  } catch (error) {
    await report(false, error.message);
  }
}
