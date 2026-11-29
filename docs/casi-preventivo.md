# Casi campione del preventivatore

Questi casi usano clienti, prezzi e misure fittizi. Gli importi servono per confrontare i risultati del motore, dell’anteprima e del PDF. I totali sono senza IVA e sconti. Le quantità e i prezzi delle singole voci vengono calcolati prima di sommare gli importi arrotondati al centesimo.

I dati e i risultati attesi sono in [quote-cases.ts](../prototype/fixtures/quote-cases.ts). I casi sono eseguiti da `npm run test:quote` e collegati all’[issue #52](https://github.com/gabrielevaudano98/Myllo/issues/52).

| Caso | Input e lavorazioni | Righe attese | Totale |
| --- | --- | --- | ---: |
| Interni a misura | Soggiorno 4 × 5 × 2,70 m, aperture 3,57 m², pareti a 12,50 €/m² e soffitto a 8 €/m². Camera 3,20 × 4 × 2,70 m, aperture 1,89 m², pareti a 10 €/m² e soffitto escluso. Protezione di 9 m² a 2,50 €/m². | Soggiorno 722,88 €, camera 369,90 €, protezione 22,50 €. | 1.115,28 € |
| Correzione degli interni | Stesso lavoro. La detrazione delle aperture del soggiorno passa da 3,57 a 2,00 m². La quantità quotata delle pareti passa da 45,03 a 46,60 m². | Soggiorno 742,50 €, camera 369,90 €, protezione 22,50 €. | 1.134,90 € |
| Parete decorativa | Preparazione del supporto a corpo e 10,80 m² di finitura a calce a 32 €/m². | Preparazione 85,00 €, finitura 345,60 €. | 430,60 € |
| Facciata | Lato nord 10 × 6 m con 4 m² di aperture. Lato sud 8 × 6 m con 2 m² di aperture. Entrambi a 18 €/m². Protezione perimetrale a corpo. | Protezione 210,00 €, nord 56 m² e 1.008,00 €, sud 46 m² e 828,00 €. | 2.046,00 € |
| Forfait | Stuccatura di piccoli fori e ripresa di un disimpegno a prezzo concordato. | Importo a corpo 325,50 €. | 325,50 € |

## Cosa deve vedere il cliente

- **Interni.** Due mani e protezione nelle zone di intervento. Il documento esclude la rasatura integrale e il soffitto della camera.
- **Decorativo.** La descrizione pubblica indica la finitura a calce opaca ad effetto nuvolato e le esclusioni. Il codice del campione resta nelle note di lavoro.
- **Facciata.** Il documento include due lati e protezione perimetrale. Esclude ponteggi, piattaforme e ripristini del supporto.
- **Forfait.** Stuccatura e ripresa del disimpegno. Il documento esclude infiltrazioni e altri ambienti.

Nel prototipo si possono verificare la parete decorativa e la facciata con quantità nette inserite come lavorazioni aggiuntive. L’editor dedicato alla facciata è tracciato nell’[issue #27](https://github.com/gabrielevaudano98/Myllo/issues/27). La correzione degli interni rappresenta due stati della stessa bozza. Le revisioni dei documenti condivisi sono tracciate nell’[issue #32](https://github.com/gabrielevaudano98/Myllo/issues/32).

## PDF fittizi

- [Interni dettagliato](esempi/interni-dettagliato.pdf) con la correzione e le quantità per lavorazione.
- [Forfait sintetico](esempi/forfait-sintetico.pdf) con l’importo concordato e il perimetro del lavoro.

Per rigenerare gli esempi con il renderer usato dall’app, eseguire `node prototype/scripts/generate-quote-examples.mjs` dalla radice del repository dopo `npm ci` in `prototype/`.
