import { revisedInterior } from "../fixtures/quote-cases";
import { formatMoney } from "./pricing";
import { calculateRoom, formatArea, quoteDocument } from "./quote";

const quote = revisedInterior.quote;
const documentExample = quoteDocument(quote, "dettagliato");
const sample = document.querySelector<HTMLElement>("#scheda-esempio");
const title = document.querySelector<HTMLElement>("#nome-esempio");
const lines = document.querySelector<HTMLElement>("#righe-esempio");
const total = document.querySelector<HTMLElement>("#totale-esempio");
const terms = document.querySelector<HTMLElement>("#condizioni-esempio");
const download = document.querySelector<HTMLButtonElement>("#scarica-esempio");
const downloadStatus = document.querySelector<HTMLElement>("#esito-download");

if (sample && title && lines && total && terms) {
  title.textContent = documentExample.title;
  for (const line of documentExample.lines) {
    const row = document.createElement("div");
    const name = document.createElement("dt");
    const amount = document.createElement("dd");
    name.textContent = line.title;
    amount.textContent = formatMoney(line.cents);
    row.append(name, amount);
    lines.append(row);
    if (line.details?.length) {
      const heading = document.createElement("h4");
      const measurements = document.createElement("ul");
      heading.textContent = line.title;
      const room = quote.rooms.find(({ name }) => name === line.title);
      const walls = room && calculateRoom(room)?.walls;
      const details = walls?.openings
        ? [`Aperture sottratte ${formatArea(walls.openings)}`, ...line.details]
        : line.details;
      for (const detail of details) {
        const item = document.createElement("li");
        item.textContent = detail;
        measurements.append(item);
      }
      terms.append(heading, measurements);
    }
  }
  total.textContent = formatMoney(documentExample.total);
  for (const [label, value] of [["Inclusioni", documentExample.includes], ["Esclusioni", documentExample.excludes]]) {
    const heading = document.createElement("h4");
    const text = document.createElement("p");
    heading.textContent = label;
    text.textContent = value;
    terms.append(heading, text);
  }
  sample.hidden = false;
}

if (download && downloadStatus) {
  download.hidden = false;
  download.addEventListener("click", async () => {
    download.disabled = true;
    downloadStatus.textContent = "Preparazione del PDF…";
    try {
      const { downloadQuote } = await import("./quote-pdf");
      downloadQuote(quote, "dettagliato");
      downloadStatus.textContent = "PDF pronto per il download.";
    } catch {
      downloadStatus.textContent = "Impossibile preparare il PDF. Riprova.";
    } finally {
      download.disabled = false;
    }
  });
}
