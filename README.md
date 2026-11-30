# Myllo

Preventivi per imbianchini, decoratori e imprese di finiture. Il prodotto parte dal preventivatore e collega clienti e note al lavoro.

La pianificazione vive nelle [milestone di GitHub](https://github.com/gabrielevaudano98/Myllo/milestones). Il modo di lavorare è descritto nell’[issue #98](https://github.com/gabrielevaudano98/Myllo/issues/98).

I [casi campione del preventivatore](docs/casi-preventivo.md) descrivono misure, importi attesi e PDF fittizi.
Le [fondamenta dati](database/README.md) documentano le migrazioni PostgreSQL e la prova di isolamento fra attività.
L’[API delle bozze](server/README.md) documenta il servizio autenticato e le prove HTTP su PostgreSQL.

## Sviluppo locale

Usa Node.js 26 e il lockfile npm.

```sh
cd prototype
npm ci
npm run dev -- --host 127.0.0.1 --port 4175
```

Il prototipo è disponibile su `http://127.0.0.1:4175/`. Preventivi e listino di prova sono salvati nel browser.
La [home di presentazione](http://127.0.0.1:4175/presentazione/) mostra il caso di due stanze e permette di provarne la bozza e scaricare il PDF.

```sh
npm run test:quote
npm run build
npm run test:sites
npx playwright install chromium
npm run test:runtime
```

## Dal lavoro al merge

1. Scegli un’issue con un caso di accettazione e una milestone. Usa un branch come `feat/7-listino`.
2. Apri una PR verso `main` con `Refs #7`, il caso verificato e l’esito. Usa `Closes #7` quando la PR completa tutti i criteri di accettazione.
3. Controlla **CI Myllo** e rivedi la modifica prima del merge. Per un cambiamento a calcoli o salvataggio, riporta un dato atteso e quello osservato.
4. GitHub Actions ripete i controlli su `main` e conserva per sette giorni il pacchetto di build associato al commit. La pubblicazione in un ambiente richiede una destinazione di rilascio.

Il codice dell’app e il motore di calcolo sono in `prototype/src/`. I test del preventivo e i collaudi del browser sono in `prototype/tests/`.
