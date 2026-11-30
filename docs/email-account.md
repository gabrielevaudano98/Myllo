# Email di accesso con Neon Auth e Brevo

Neon Auth genera i link di conferma e recupero e ne controlla scadenza e validità. Brevo consegna i messaggi tramite SMTP. Myllo gestisce i moduli, i ritorni dal provider e l’accesso all’API dopo la verifica.

## Attivazione in collaudo

1. In Brevo configura un mittente per Myllo su un dominio autenticato e genera una chiave SMTP dedicata al collaudo.
2. Nelle impostazioni Neon Auth del branch `collaudo-editor`, configura il provider SMTP standard con `smtp-relay.brevo.com`, porta `465`, login SMTP, chiave SMTP e mittente autorizzato. Il relay usa TLS implicito sulla porta 465. Conserva la chiave nelle impostazioni del provider.
3. Abilita la conferma tramite link alla registrazione e richiedi l’email confermata all’accesso. Abilita la revoca delle sessioni dopo il reset della password. Aggiungi l’origine del frontend di collaudo ai domini attendibili di Neon Auth.
4. Imposta `VITE_MYLLO_ACCOUNT_EMAILS=true` nella build del client e `MYLLO_REQUIRE_VERIFIED_EMAIL=true` sul server collegato allo stesso branch. Gli account attivi senza email verificata dovranno completare la conferma. Un account confermato senza attività può crearne una, aprire il preventivatore e aggiungere i dati aziendali in seguito. [Issue #5](https://github.com/gabrielevaudano98/Myllo/issues/5)

[Impostazioni email Neon Auth](https://neon.com/docs/auth/guides/customize-emails) · [Configurazione SMTP Brevo](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP)

## Verifica della consegna e dei tentativi

Usa una casella di prova autorizzata. Registra un account, apri il link ricevuto e verifica che la pagina di accesso consenta di proseguire dopo la conferma. Prova anche un link scaduto. Richiedi il recupero, imposta una nuova password e verifica che il link di reset già usato porti alla richiesta di un nuovo link.

Myllo invia una richiesta per volta, applica una pausa di 60 secondi tra le richieste dalla stessa schermata e mostra uno stato esplicito quando l’esito dell’invio è incerto. Verifica gli esiti di consegna in Brevo sotto **Transactional → Logs**, filtrando per mittente, casella di prova e orario. Se Brevo ha già accettato il messaggio, attendi l’esito di consegna. Per un invio fallito, richiedi un link nuovo e verifica che nel tentativo riuscito risulti un solo ID messaggio. Registra orario, stato ed eventuale codice di errore nell’issue, omettendo indirizzi, link e contenuto del messaggio.

I test GitHub simulano le risposte di Neon Auth e il rifiuto di un reset riutilizzato. La consegna, la durata dei link e la gestione dei retry da parte di SMTP vanno verificate con il provider configurato. [Log transazionali Brevo](https://help.brevo.com/hc/en-us/articles/360021533839-Manage-your-transactional-logs-and-email-previews)
