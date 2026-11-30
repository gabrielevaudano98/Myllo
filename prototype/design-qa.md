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

## Esiti del salvataggio locale e testi dell’editor

| Stato | Messaggio e azione |
| --- | --- |
| Bozza in salvataggio | L’editor indica che la scrittura è in corso. |
| Bozza salvata | L’editor conferma che i dati sono conservati su questo dispositivo. Se manca la rete, lo indica esplicitamente. |
| Errore di salvataggio | L’editor indica che le modifiche sono ancora nella scheda. Riprova resta disponibile nell’intestazione mentre si naviga nell’app. Finché ci sono scritture in attesa, il browser può chiedere conferma prima di chiudere la scheda. |
| Elenco filtrato senza risultati | La pagina distingue il filtro per stato dalla ricerca testuale e offre un’azione per tornare alle bozze. |
| Anteprima | I testi accanto a Sintetico e Dettagliato chiariscono cosa viene mostrato nel documento. |

La revisione del copy ha seguito il criterio di spiegare esito, conseguenza e prossima azione. I percorsi coperti dai test includono una scrittura bloccata, una lettura temporaneamente indisponibile, la ricerca senza risultati e il salvataggio offline con l’app già aperta. La sincronizzazione tra dispositivi richiede il relativo flusso applicativo. [Impeccable Clarify](https://github.com/pbakaus/impeccable/blob/main/.agent/skills/impeccable/reference/clarify.md)
