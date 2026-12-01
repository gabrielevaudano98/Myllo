# Design, copy e verifica di Myllo

Myllo usa il preventivatore come ingresso. In cantiere le azioni principali sono scegliere **A misura** o **A corpo**, inserire quantità e prezzi, riprendere una bozza e preparare il documento per il cliente. La base approvata usa una palette minerale, Work Sans per controlli e importi e Newsreader per titoli e anteprime. Prima di progettare una schermata, confrontare il flusso con il [riferimento mobile](../prototype/design-reference.png), i [token](../prototype/src/myllo-tokens.css) e le [prove già eseguite](../prototype/design-qa.md).

## Strumenti e responsabilità

Fonti, licenze, attività dei repository e compatibilità documentale con Codex verificate il 1° dicembre 2026.

| Strumento | Licenza e manutenzione | Uso in Myllo |
| --- | --- | --- |
| Product Design di OpenAI | Il manifesto della versione 0.1.52 dichiara `Proprietary`. La disponibilità dipende dalle impostazioni del workspace. [Scheda ufficiale](https://openai.com/business/plugins/product-design/) · [Manifesto della versione verificata](https://github.com/openai/plugins/blob/981b02c0c44058b595f3b4180002c3ae3c806d40/plugins/product-design/.codex-plugin/plugin.json#L12) | Usare il brief, il riferimento e i vincoli quando si progetta un nuovo flusso. Confrontare alternative con un caso d’uso e verificare la fedeltà della schermata costruita. |
| Hallmark | MIT. Repository attivo a novembre 2026, con supporto dichiarato per Codex CLI. La verifica renderizzata upstream usa Chrome e Puppeteer. [Repository ufficiale](https://github.com/nutlope/hallmark) | Esplorare direzioni visive per nuove pagine di presentazione. Su una schermata esistente, partire dall’audit quando richiesto e conservare i token e la gerarchia approvati. |
| Impeccable | Apache-2.0. Repository attivo a dicembre 2026, con supporto Codex dichiarato. Il controllo Impeccable di CodeAnt ha già contribuito alla revisione su GitHub. [Repository ufficiale](https://github.com/pbakaus/impeccable) · [PR #119](https://github.com/gabrielevaudano98/Myllo/pull/119) | Revisionare una modifica mirata per leggibilità, gerarchia, stati, uso su mobile e accessibilità. Trasformare i rilievi riproducibili in correzioni o verifiche. |
| Copywriting di Marketing Skills | MIT. Repository attivo a dicembre 2026, con compatibilità Codex dichiarata. [Repository ufficiale](https://github.com/coreyhaines31/marketingskills) · [Skill Copywriting](https://github.com/coreyhaines31/marketingskills/tree/main/skills/copywriting) | Scrivere promesse e call to action della home con esempi verificabili. Nell’editor, usare la terminologia del lavoro e indicare esito e prossima azione quando qualcosa si interrompe. |
| Playwright Test | Apache-2.0. Repository attivo a dicembre 2026. La versione usata da Myllo è fissata nel lockfile npm e parte dalla CI. [Repository ufficiale](https://github.com/microsoft/playwright) · [Workflow CI](../.github/workflows/ci.yml) | Verificare flussi, importi, file scaricati e recupero dagli errori. Registrare a parte le prove su telefono fisico, compresi VoiceOver e TalkBack. |

Il plugin Product Design è stato individuato nel catalogo. Hallmark e Copywriting sono riferimenti per il lavoro di progetto. Playwright è già in uso e la revisione Impeccable di CodeAnt è documentata nella PR.

## Dal brief alla PR

1. Partire dall’issue, dal risultato atteso e da un [caso campione](casi-preventivo.md). Usare una domanda all’utente quando una scelta di prodotto richiede la sua decisione.
2. Costruire e valutare la modifica dentro il simulatore mobile. Verificare prima le azioni che servono durante il sopralluogo.
3. Eseguire i test pertinenti e riportare in PR il caso, l’esito e le verifiche ancora da fare. Collegare la PR all’issue e assegnarla alla milestone del lavoro.
4. Registrare le decisioni e le motivazioni nelle issue. La CI verifica la build e i flussi automatici prima del merge. [Issue #2](https://github.com/gabrielevaudano98/Myllo/issues/2) · [Issue #98](https://github.com/gabrielevaudano98/Myllo/issues/98)
