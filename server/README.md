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

Imposta `MYLLO_REQUIRE_VERIFIED_EMAIL=true` quando la conferma è attiva per il branch. L’API richiede allora anche la dichiarazione firmata `emailVerified` nel JWT. [Configurazione delle email di accesso](../docs/email-account.md)

### Foto e campioni

Per abilitare gli allegati, configura `MYLLO_PHOTO_BUCKET` con un bucket privato del branch Neon. Imposta `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY` nel server. Il client S3 usa SigV4 e richieste path-style. Il browser riceve i file dal backend autenticato. I byte restano nello storage e PostgreSQL conserva i metadati e la chiave generata. [Neon Object Storage](https://neon.com/docs/storage/get-started)

Il logo dell’attività usa lo stesso bucket. Applica la migrazione `006_workspace_logo` prima di aggiornare il server. Ogni attività ha due chiavi di storage, così una sostituzione interrotta preserva il logo attivo. La rimozione pulisce entrambe le chiavi e può essere ripresa dalla scheda se lo storage è indisponibile. Il server decodifica l’immagine con [Sharp](https://github.com/lovell/sharp) prima di salvarla.

Le bozze supportano fino a 20 foto, ciascuna fino a 12 MiB, in JPEG, PNG, WebP o HEIC. L’editor mostra JPEG, PNG e WebP in anteprima e permette di scaricare HEIC per aprirlo sul dispositivo. I file sono disponibili nelle note di lavoro e restano fuori dal documento cliente.

## Contratto HTTP

| Richiesta | Risposta |
| --- | --- |
| `GET /api/workspaces` | Attività a cui l’utente appartiene e il ruolo associato. |
| `POST /api/workspaces` | Crea la prima attività da `name` e associa l’account autenticato come titolare. L’email deve risultare verificata nel JWT. Un account già associato riceve `409 workspace_exists` e può ricaricare l’elenco. |
| `GET`, `PUT /api/workspaces/{activityId}/profile` | I membri consultano nome, recapiti, sede e identificativo fiscale. Il titolare può aggiornare i dati con `expectedVersion` e riceve `409 profile_conflict` se la scheda è stata modificata. |
| `GET /api/workspaces/{activityId}/profile/logo` | Stato e versione del logo. Accessibile ai membri dell’attività. |
| `GET /api/workspaces/{activityId}/profile/logo/content` | Immagine privata con il suo tipo MIME, oppure `404` se assente. Accessibile ai membri dell’attività. |
| `PUT`, `DELETE /api/workspaces/{activityId}/profile/logo` | Il titolare invia la versione in `X-Myllo-Logo-Version`. Il caricamento accetta PNG, JPEG e WebP statici fino a 1 MiB e 4.194.304 pixel. Restituisce `413` per un file oltre 1 MiB, `415` per un’immagine non valida o non supportata e `409 logo_conflict` se la versione è superata. Una rimozione da completare blocca un nuovo caricamento con `409 logo_cleanup_pending`. |
| `GET /api/workspaces/{activityId}/quotes` | Metadati di massimo 50 bozze per pagina, in ordine di creazione decrescente. Passare `nextCursor` come `after`. Il filtro facoltativo `contactId` restituisce le bozze collegate alla scheda cliente. |
| `GET /api/workspaces/{activityId}/quotes/{quoteId}` | Bozza completa, campi collegati e versione corrente. |
| `PUT /api/workspaces/{activityId}/quotes/{quoteId}` | Crea o aggiorna la bozza da un corpo JSON di massimo 256 KiB. |
| `GET`, `POST /api/workspaces/{activityId}/contacts` | Elenca i clienti o trova/crea un cliente dal nome normalizzato. |
| `PUT /api/workspaces/{activityId}/contacts/{contactId}` | Aggiorna nome, email e telefono confrontando la scheda con `expected`. |
| `GET /api/workspaces/{activityId}/price-entries` | Elenca le lavorazioni e i prezzi dell’attività. |
| `PUT /api/workspaces/{activityId}/price-entries/{entryId}` | Salva `entry` confrontandola con `expected`, che vale `null` in creazione. |
| `POST /api/workspaces/{activityId}/price-entries/import` | Importa in una transazione fino a 500 voci da un corpo JSON con `entries`. Conserva i prezzi già presenti e completa le voci senza prezzo. |
| `GET /api/workspaces/{activityId}/quotes/{quoteId}/attachments` | Elenca gli allegati interni. I ruoli in sola lettura vedono le foto disponibili. |
| `PUT /api/workspaces/{activityId}/quotes/{quoteId}/attachments/{photoId}` | Carica l’immagine come `application/octet-stream` con il nome in `X-Myllo-File-Name` codificato con `encodeURIComponent`. L’UUID scelto dal client permette di ripetere lo stesso invio. |
| `GET`, `DELETE /api/workspaces/{activityId}/quotes/{quoteId}/attachments/{photoId}` | Scarica o rimuove un allegato. La rimozione richiede il permesso di scrittura ed è ritentabile. |

Il corpo del `PUT` contiene `expectedVersion`, `draft` nel formato dell’editor, i riferimenti facoltativi `contactId`, `siteId`, `dealId` e `resumeAt` per riaprire l’ultima sezione modificata. In creazione il client sceglie l’UUID della bozza e invia la versione attesa `0`. Gli aggiornamenti usano la versione restituita dal server. Una scrittura superata restituisce `409 version_conflict`. Dall’editor si può conservare la propria modifica come nuova bozza.

Una bozza è accessibile soltanto dall’attività selezionata e dall’utente autorizzato. Chi ha il ruolo di sola lettura può consultare la bozza. Le risposte autenticate sono escluse dalla cache.

Rubrica e listino usano gli stessi permessi. Un aggiornamento superato risponde con `409 catalog_conflict`. Le variazioni del listino si applicano quando una voce viene scelta di nuovo. I preventivi conservano il nome e il prezzo selezionati al momento della compilazione.

## Prove

`npm test` verifica firma, emittente, destinatario, scadenza e soggetto. La CI prepara le fixture su PostgreSQL effimero e usa `npm run test:integration` per provare bozze, rubrica, listino e allegati su due attività, anche con un account in sola lettura. Gli allegati passano dal client S3 verso un server HTTP di prova, con interruzioni simulate durante scrittura e rimozione.

I test richiedono Node.js 26. La configurazione provata usa il driver [node-postgres](https://github.com/brianc/node-postgres) per tenere ogni transazione sulla stessa connessione e [jose](https://github.com/panva/jose) per verificare i token con le chiavi di Neon Auth. Entrambi i pacchetti sono fissati nel lockfile.
