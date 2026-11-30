# API Myllo

Il servizio Node.js riceve token di Neon Auth e usa PostgreSQL con le regole di accesso delle attività. La CI usa token firmati da una chiave di prova e un PostgreSQL 17 effimero.

## Configurazione

Usare Node.js 26. Dal branch Neon di prova, applicare prima le [migrazioni](../database/README.md) e configurare Neon Auth. Usare un login PostgreSQL che eredita soltanto i permessi applicativi descritti nel modello dati. Il servizio controlla i permessi della connessione prima di avviarsi. Le connessioni remote usano `sslmode=verify-full`.

Copiare `.env.example` in un file locale escluso da Git. Impostare `MYLLO_DATABASE_URL` con la connessione applicativa e le due URL Auth di quel branch. L’API resta su loopback per impostazione predefinita. In un ambiente condiviso, esporla tramite il backend HTTPS dietro lo stesso origin del client.

```sh
cd server
npm ci
node --env-file=.env src/start.mjs
```

Il client ottiene il JWT dalla sessione dell’SDK Neon Auth e lo passa in `Authorization: Bearer …`. L’API verifica firma, algoritmi, emittente, destinatario e scadenza. Usa il soggetto del token per impostare il contesto SQL nella transazione e PostgreSQL controlla l’appartenenza all’attività. [Verifica JWT di Neon Auth](https://neon.com/docs/auth/guides/plugins/jwt)

## Contratto HTTP

| Richiesta | Risposta |
| --- | --- |
| `GET /api/workspaces` | Attività a cui l’utente appartiene e il ruolo associato. |
| `GET /api/workspaces/{activityId}/quotes` | Metadati di massimo 50 bozze per pagina, in ordine di creazione decrescente. Passare `nextCursor` come `after`. Il filtro facoltativo `contactId` restituisce le bozze collegate alla scheda cliente. |
| `GET /api/workspaces/{activityId}/quotes/{quoteId}` | Bozza completa, campi collegati e versione corrente. |
| `PUT /api/workspaces/{activityId}/quotes/{quoteId}` | Crea o aggiorna la bozza da un corpo JSON di massimo 256 KiB. |
| `GET`, `POST /api/workspaces/{activityId}/contacts` | Elenca i clienti o trova/crea un cliente dal nome normalizzato. |
| `PUT /api/workspaces/{activityId}/contacts/{contactId}` | Aggiorna nome, email e telefono confrontando la scheda con `expected`. |
| `GET /api/workspaces/{activityId}/price-entries` | Elenca le lavorazioni e i prezzi dell’attività. |
| `PUT /api/workspaces/{activityId}/price-entries/{entryId}` | Salva `entry` confrontandola con `expected`, che vale `null` in creazione. |
| `POST /api/workspaces/{activityId}/price-entries/import` | Importa in una transazione fino a 500 voci da un corpo JSON con `entries`. Conserva i prezzi già presenti e completa le voci senza prezzo. |

Il corpo del `PUT` contiene `expectedVersion`, `draft` nel formato dell’editor, i riferimenti facoltativi `contactId`, `siteId`, `dealId` e `resumeAt` per riaprire l’ultima sezione modificata. In creazione il client sceglie l’UUID della bozza e invia la versione attesa `0`. Gli aggiornamenti usano la versione restituita dal server. Una scrittura superata restituisce `409 version_conflict`. Dall’editor si può conservare la propria modifica come nuova bozza.

Una bozza è accessibile soltanto dall’attività selezionata e dall’utente autorizzato. Chi ha il ruolo di sola lettura può consultare la bozza. Le risposte autenticate sono escluse dalla cache.

Rubrica e listino usano gli stessi permessi. Un aggiornamento superato risponde con `409 catalog_conflict`. Le variazioni del listino si applicano quando una voce viene scelta di nuovo. I preventivi conservano il nome e il prezzo selezionati al momento della compilazione.

## Prove

`npm test` verifica firma, emittente, destinatario, scadenza e soggetto. La CI prepara le fixture su PostgreSQL effimero e usa `npm run test:integration` per provare bozze, rubrica, listino e importazione su due attività, anche con una connessione riutilizzata e un account in sola lettura.

I test richiedono Node.js 26. La configurazione provata usa il driver [node-postgres](https://github.com/brianc/node-postgres) per tenere ogni transazione sulla stessa connessione e [jose](https://github.com/panva/jose) per verificare i token con le chiavi di Neon Auth. Entrambi i pacchetti sono fissati nel lockfile.
