# Myllo

Preventivi per imbianchini, decoratori e imprese di finiture. Il prodotto parte dal preventivatore e collega clienti e note al lavoro.

La pianificazione vive nelle [milestone di GitHub](https://github.com/gabrielevaudano98/Myllo/milestones). Il modo di lavorare è descritto nell’[issue #98](https://github.com/gabrielevaudano98/Myllo/issues/98).

I [casi campione del preventivatore](docs/casi-preventivo.md) descrivono misure, importi attesi e PDF fittizi.
Il [protocollo di collaudo](docs/collaudo-preventivatore.md) guida il confronto con imbianchini e decoratori.
La [guida a design, copy e QA](docs/design-e-qa.md) descrive strumenti e verifiche.
Le [fondamenta dati](database/README.md) documentano le migrazioni PostgreSQL e la prova di isolamento fra attività.
L’[API Myllo](server/README.md) documenta il servizio autenticato e le prove HTTP su PostgreSQL.
La [configurazione delle email di accesso](docs/email-account.md) descrive il collegamento Neon Auth e Brevo e le prove su conferma e recupero.

## Sviluppo locale

Usa Node.js 26 e il lockfile npm.

```sh
cd prototype
npm ci
npm run dev -- --host 127.0.0.1 --port 4175
```

Il prototipo è disponibile su `http://127.0.0.1:4175/`. Preventivi e listino di prova sono salvati nel browser.
La [home di presentazione](http://127.0.0.1:4175/presentazione/) mostra il caso di due stanze e permette di provarne la bozza e scaricare il PDF.
Il simulatore iPhone e Pixel viene usato per collaudare l’interfaccia. Per provare l’editor con un account e un’attività, usa la [configurazione dell’editor collegato](#editor-collegato-in-locale).

```sh
npm run test:quote
npm run build
npm run test:sites
npx playwright install chromium
npm run test:runtime
npm run test:connected
```

### Editor collegato in locale

Avvia l’API sulla porta 4310 con la [configurazione del server](server/README.md). Copia `prototype/.env.example` in `prototype/.env.connected.local` e imposta la URL pubblica di Neon Auth dello stesso branch. Aggiungi l’origin del dev server ai domini attendibili se il branch lo richiede.

```sh
cd prototype
npm run dev:connected -- --port 4175
```

Accedi con un account già associato a un’attività nel database di prova. L’editor carica e salva le bozze di quell’attività tramite `/api`. I dati dell’anteprima locale restano nel profilo del browser. Per una build collegata, imposta `VITE_NEON_AUTH_URL` alla build e instrada `/api` verso il server sullo stesso origin HTTPS.

Per il collaudo su Safari, configura Auth sullo stesso sito del frontend con un proxy o un dominio condiviso, così la sessione non dipende dai cookie di terze parti. [Configurazione Neon Auth e JWT](https://neon.com/docs/auth/guides/plugins/jwt)

## Dal lavoro al merge

1. Scegli un’issue con un caso di accettazione e una milestone. Usa un branch come `feat/7-listino`.
2. Apri una PR verso `main` con `Refs #7`, il caso verificato e l’esito. Usa `Closes #7` quando la PR completa tutti i criteri di accettazione.
3. Controlla **CI Myllo** e rivedi la modifica prima del merge. Per un cambiamento a calcoli o salvataggio, riporta un dato atteso e quello osservato.
4. GitHub Actions ripete i controlli su `main` e conserva per sette giorni il pacchetto di build associato al commit. La pubblicazione in un ambiente richiede una destinazione di rilascio.

Il codice dell’app e il motore di calcolo sono in `prototype/src/`. I test del preventivo e i collaudi del browser sono in `prototype/tests/`.
