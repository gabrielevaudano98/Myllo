# Verifica del design Myllo

## Riferimento

Il riferimento mobile dell’utente ha definito la palette minerale, il contrasto fra l’apertura fotografica e le superfici di lavoro e l’uso di controlli essenziali. Il prototipo adatta questi elementi al preventivo, con tipografia scelta dall’utente e una fotografia originale di marmorino. Il confronto affiancato nel browser ha verificato la direzione visiva. Le schermate del riferimento presentano un prodotto diverso e il confronto riguarda atmosfera, gerarchia e densità.

## Risultati

| Superficie | Verifica |
| --- | --- |
| Tipografia | Newsreader nei titoli e nell’anteprima del documento. Work Sans in campi, comandi e importi. Famiglie confermate nel browser. |
| Spazi e composizione | Scelta a misura o a corpo e ultima bozza leggibili all’apertura. I campi di larghezza, lunghezza e altezza occupano una riga su iPhone. Le detrazioni restano accanto al prezzo. |
| Colori e comandi | Superfici avorio e pietra, testo grafite, azione principale scura. Focus visibile e azioni principali dimensionate per il tocco. |
| Immagine | Fotografia originale di marmorino in WebP da 45 kB, con testo vivo sul lato scuro. Catture controllate su iPhone e Pixel 10 simulati. |
| Copy | Le due modalità di calcolo esplicitano la differenza. Nell’editor, il testo per il cliente e le note di lavoro hanno sezioni dedicate. |

## Prove funzionali

- Bozza a misura. Il browser mostra 48,60 m² di pareti, 3,57 m² di detrazioni e 45,03 m² quotati a 562,88 €. Entrambe le anteprime mostrano lo stesso importo. Solo il formato dettagliato mostra il calcolo.
- Bozza a corpo. Il browser segnala i campi mancanti. Il caso da 325,50 € arriva in anteprima e si riapre con lo stesso valore dopo il ricaricamento.
- Riservatezza. Le note restano nell’editor. I test dei file PDF verificano l’importo e l’assenza delle note.
- Build, integrità del template e quattro test del preventivo superati. Nessun errore di console nella sessione di prova a corpo.
- La verifica visiva è stata eseguita nella preview con telefoni simulati. Il PDF scaricabile usa la tipografia del documento esistente. La nuova coppia di font è visibile nella UI e nell’anteprima a schermo.

final result: passed

## Home, editor e caso dimostrativo

La home di presentazione adotta la direzione editoriale chiara. La copertina dell’app usa il titolo sopra il marmorino in uno spazio compatto. Per la presentazione, l’impaginazione affiancata lascia il testo su una superficie uniforme e rende indipendenti ritaglio della fotografia, leggibilità e azione principale. Su mobile i due blocchi si impilano con l’azione prima della foto.

| Regola condivisa | Applicazione |
| --- | --- |
| Tipografia | Newsreader per i titoli. Work Sans per testo, campi, pulsanti e importi. |
| Colore | Avorio per il fondo, pietra per le superfici secondarie, grafite per il testo e il comando principale. I messaggi di errore usano un rosso leggibile sulle superfici chiare. |
| Comandi | Altezza minima di 44 px per i bersagli principali. Il contorno del focus ha lo stesso colore e spessore nella home e nell’app. |
| Dati | Il caso fittizio usa la stessa scheda con due stanze nella home, nell’editor e nel PDF dettagliato. I tre importi sono 742,50 €, 369,90 € e 22,50 €, per un totale di 1.134,90 €. |
| Materiale | La fotografia illustrativa del marmorino è l’asset originale già usato nella copertina di Myllo. |

Quantità, inclusioni ed esclusioni sono consultabili nella home. Il test del percorso mobile confronta il totale con quello del PDF effettivamente scaricato e con l’anteprima nell’app, e verifica la riservatezza delle note.

## Stati delle bozze e del salvataggio

| Stato | Messaggio e azione |
| --- | --- |
| Bozza in salvataggio | L’editor indica che la scrittura è in corso. |
| Bozza locale salvata | L’editor conferma che i dati sono conservati su questo dispositivo. Se manca la rete, lo indica esplicitamente. |
| Modifiche nell’attività durante un’interruzione di rete | L’intestazione indica «Bozza da sincronizzare». L’editor spiega che le modifiche sono nella scheda aperta. Al ritorno della rete, Myllo riprova e attende la conferma del server. |
| Bozza salvata nell’attività | L’editor conferma il salvataggio quando il server accetta la versione. Un ricaricamento riapre la versione salvata. |
| Errore di salvataggio | L’editor indica che le modifiche sono ancora nella scheda. Riprova resta disponibile nell’intestazione mentre si naviga nell’app. Finché ci sono scritture in attesa, il browser può chiedere conferma prima di chiudere la scheda. |
| Attività senza bozze | L’elenco mostra «Nessuna bozza salvata». Il pulsante «Nuovo preventivo» è disponibile a chi ha il permesso di scrittura. |
| Elenco filtrato senza risultati | La pagina distingue il filtro per stato dalla ricerca testuale e offre un’azione per tornare alle bozze. |
| Anteprima | I testi accanto a Sintetico e Dettagliato chiariscono cosa viene mostrato nel documento. |

La CI verifica l’elenco vuoto, la ricerca senza risultati, la scrittura locale bloccata e la riapertura di una bozza dopo un salvataggio offline. Per l’editor collegato prova con un’API simulata il recupero da rete assente e da risposta HTTP 503. Verifica il testo in ogni stato e confronta i dati sul server simulato prima e dopo la sincronizzazione. [Issue #56](https://github.com/gabrielevaudano98/Myllo/issues/56)

## Inserimento misure e accessibilità

Su iPhone e Pixel 10 simulati in Chromium, i test inseriscono una detrazione oltre la superficie disponibile. Il focus torna alle aperture, il campo espone nome e descrizione dell’errore, il contrasto del messaggio raggiunge 4,5:1 e campo e comando Indietro raggiungono 44 px. La tastiera accetta `3,57` e l’anteprima mostra il totale corretto di 562,88 €.

Il collaudo su dispositivo fisico deve ripetere la correzione con VoiceOver e TalkBack, verificare l’annuncio del cambio di stato e controllare che l’errore e il campo restino raggiungibili con la tastiera aperta. Per il salvataggio, ripetere il passaggio offline e online nell’attività con un lavoro fittizio, lasciare aperta la scheda e riaprire la bozza dopo la conferma. [Issue #19](https://github.com/gabrielevaudano98/Myllo/issues/19) · [Issue #56](https://github.com/gabrielevaudano98/Myllo/issues/56)
