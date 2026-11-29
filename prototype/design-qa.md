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
