# Prova del preventivatore con imbianchini e decoratori

La prova confronta Myllo con il metodo che l’artigiano usa oggi. Il risultato è un preventivo pronto da condividere, con quantità, prezzi, importo e confini del lavoro comprensibili al cliente. Le sessioni usano dati fittizi o già anonimizzati dall’artigiano. [Issue #17](https://github.com/gabrielevaudano98/Myllo/issues/17)

## Preparare la sessione

- Coinvolgere persone di entrambi i mestieri. Chiedere di mostrare prima l’ultimo preventivo già anonimizzato, da appunti e misure al documento pronto. Annotare dove il lavoro è passato tra strumenti o ha richiesto una ricopiatura.
- Provare i tre casi campione nel corso delle sessioni. Per ogni confronto, consegnare gli stessi dati nei due metodi e lasciare invariati prezzi, inclusioni ed esclusioni. Alternare l’ordine dei metodi fra partecipanti quando possibile.
- Preparare un telefono e una build di collaudo con dati di prova. Registrare dispositivo, browser, versione di Myllo, condizioni di rete e listino disponibile. Partire da un nuovo preventivo con i dati del caso a portata di mano. Avviare il cronometro al primo dato inserito.

| Caso | Compito | Risultato da controllare |
| --- | --- | --- |
| Appartamento a misura | Quotare soggiorno e camera con aperture, soffitto del soggiorno e protezione. Correggere poi la detrazione del soggiorno da 3,57 a 2,00 m². | Totale iniziale 1.115,28 € e totale corretto 1.134,90 €. Il soffitto della camera è escluso. |
| Disimpegno a corpo | Indicare stuccatura e ripresa del disimpegno con un importo concordato. | 325,50 €. Il lavoro esclude altri ambienti e interventi sulle infiltrazioni. |
| Parete decorativa | Imputare la preparazione e 10,80 m² di finitura a calce. Conservare il riferimento al campione nelle note di lavoro. | 430,60 €. Il cliente legge il tipo di finitura. Il codice del campione resta nelle note interne. |

Usare gli [input e i documenti attesi](casi-preventivo.md). Il caso decorativo nell’editor corrente usa lavorazioni aggiuntive per preparazione e finitura.

## Osservare e misurare

1. Lasciare che l’artigiano scelga il percorso a misura o a corpo. Annotare il primo dato inserito e il momento in cui il documento è pronto da condividere. Registrare separatamente il tempo necessario per correggere eventuali errori prima dell’invio.
2. Contare le correzioni a misure, quantità, prezzo o perimetro, le ricopiature dello stesso dato e gli interventi del moderatore. Nel caso dell’appartamento, registrare la modifica richiesta al compito a parte.
3. Sul documento pronto, chiedere «Qual è il totale?», «Quali lavorazioni sono incluse?» e «Quale intervento resta escluso?». Registrare le voci mancanti o poco chiare e verificare che le note interne non compaiano nel documento.
4. Chiedere dove si è perso più tempo e quale informazione viene chiesta più spesso dal cliente dopo il preventivo. Conservare osservazioni anonime e concrete, con un riferimento al caso.

## Scheda risultati

Compilare una riga per partecipante, metodo e caso. Usare un codice anonimo. Segnare esplicitamente le prove interrotte o i dati mancanti.

| Codice | Mestiere | Caso | Metodo e ordine | Primo documento, s | Correzione finale, s | Correzioni | Ricopiature | Voci mancanti | Totale, inclusioni ed esclusioni compresi | Aiuti e osservazioni |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- | --- |
| | | | | | | | | | | |

Confrontare prima i due metodi per lo stesso partecipante e caso. Riassumere poi i risultati per mestiere e scenario. Riportare il numero di sessioni e collegare ogni modifica proposta alla prova che l’ha motivata.

Le [prove del motore e del PDF](../prototype/tests/quote.test.mjs) verificano i numeri e la riservatezza delle note. La [prova browser](../prototype/tests/presentation.spec.ts) verifica il passaggio dalla home all’esempio e al PDF. I tempi e le osservazioni degli artigiani saranno registrati nelle sessioni.
