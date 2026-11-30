# Fondamenta dati Myllo

Il modello usa PostgreSQL 17 ed è pensato per Neon. Le migrazioni SQL sono applicate con `psql`. La CI avvia un database effimero, esegue le migrazioni due volte e prova l’isolamento con attività fittizie.

## Modello

| Dati | Legame |
| --- | --- |
| Attività e membri | L’identificativo dell’utente proviene dalla sessione verificata dal server. Una persona può appartenere a più attività. |
| Contatti, cantieri e trattative | Un cantiere appartiene a un contatto. Una trattativa può riferirsi a un cantiere dello stesso contatto. |
| Listino e preventivi | Ogni voce di listino appartiene a un’attività. La bozza può nascere senza cliente. Appena viene associato un cantiere o una trattativa, il riferimento deve essere coerente con quel cliente. |
| Revisioni del preventivo | Il documento è una fotografia delle voci e delle condizioni. Il totale in centesimi è ricavato dallo stesso documento. Il ruolo dell’app può aggiungere e leggere revisioni. |
| Note e allegati | Una nota può essere libera o collegata a un oggetto. L’allegato appartiene a una nota o a un preventivo. Il database genera il percorso dell’oggetto da attività e allegato. |

Le chiavi esterne includono l’attività. Così un riferimento rimane coerente anche quando due attività hanno record con lo stesso identificativo.

## Ruoli e richieste

Il ruolo di migrazione possiede lo schema e può creare ruoli. Il backend applicativo usa una credenziale distinta che eredita `myllo_app`, senza proprietà sulle tabelle, `BYPASSRLS` o appartenenza al ruolo di migrazione. Su Neon è possibile creare il login di runtime tramite SQL e assegnargli solo i permessi necessari.

Ogni operazione applicativa usa una transazione. Il server verifica la sessione, ricava da essa l’identificativo dell’utente e associa l’attività scelta alla stessa transazione. I valori sono parametri SQL. PostgreSQL controlla la presenza e il ruolo dell’utente in quell’attività per ogni accesso ai record operativi.

```sql
BEGIN;
SELECT set_config('myllo.user_id', $1, true),
       set_config('myllo.workspace_id', $2, true);
-- Query applicative parametrizzate sulla stessa connessione.
COMMIT;
```

La selezione mostra soltanto le attività associate all’utente. Titolare ed editor possono modificare i record operativi. Il ruolo di sola lettura può consultarli. Solo il titolare può aggiornare i dati aziendali della propria attività.

La creazione della prima attività richiede un account con email verificata dall’API. Una funzione SQL con privilegi circoscritti usa l’identità della transazione e crea attività e appartenenza come titolare insieme. Un blocco per account serializza le richieste concorrenti. Il ruolo applicativo può eseguire questa funzione e aggiornare le colonne del profilo autorizzate da RLS. Le credenziali SQL e il contesto della richiesta restano al server.

## Migrazioni e ambienti

| Ambiente | Dati e connessione |
| --- | --- |
| Sviluppo | PostgreSQL di sviluppo o branch Neon dedicato con dati fittizi. |
| CI | PostgreSQL effimero per ogni esecuzione, senza credenziali esterne. Le fixture vengono annullate a fine prova. |
| Prova su Neon | Branch separato con schema e dati fittizi. Conta come collaudo della connettività, dei ruoli effettivi e delle migrazioni. |
| Produzione | Branch e credenziali dedicati. Si applicano le migrazioni già provate in un ambiente separato. |

Da una connessione diretta con le credenziali di migrazione, configurata tramite le variabili libpq o un servizio `pg_service`, eseguire dalla radice del repository:

```sh
psql -X -f database/migrate.psql
```

Il registro `myllo_meta.schema_migrations` memorizza le versioni applicate. Il blocco consultivo limita le applicazioni concorrenti sullo stesso database e un errore annulla la transazione. Per aggiungere uno schema o modificarlo, aggiungere un file numerato e registrarlo nel manifesto. Le migrazioni applicate vanno tenute nel repository per riprodurre il percorso.

La prova di isolamento va eseguita su un database di test con un ruolo autorizzato ad assumere `myllo_app`. Per una riproduzione locale usare un database vuoto, applicare due volte le migrazioni ed eseguire:

```sh
psql -X -f database/tests/workspace-isolation.psql
```

La prova copre l’accesso senza contesto, l’isolamento delle letture e delle scritture, il cambio di account e attività, i riferimenti composti, i permessi di sola lettura e la conservazione del totale di una revisione. Login, accesso ai file, sincronizzazione del client ed email saranno verificati nei rispettivi flussi applicativi.

[Isolamento delle righe in PostgreSQL](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) · [Connessioni Neon dirette e pooled](https://neon.com/docs/connect/connection-pooling)
