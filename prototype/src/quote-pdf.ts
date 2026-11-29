import { jsPDF } from "jspdf";
import { formatMoney } from "./pricing";
import { quoteDocument, type PdfFormat, type Quote } from "./quote";

export function createQuotePdf(quote: Quote, format: PdfFormat) {
  const { title, client, kind, includes, excludes, lines, total } = quoteDocument(quote, format);
  const document = new jsPDF();
  const width = document.internal.pageSize.getWidth();
  const bottom = document.internal.pageSize.getHeight() - 20;
  const margin = 19;
  const maxWidth = width - margin * 2;
  let y = 23;

  function write(value: string, size = 11, bold = false) {
    document.setFont("helvetica", bold ? "bold" : "normal");
    document.setFontSize(size);
    const lines: string[] = document.splitTextToSize(value.replace(/\u00a0/g, " "), maxWidth);
    for (const line of lines) {
      if (y > bottom) {
        document.addPage();
        y = 23;
      }
      document.text(line, margin, y);
      y += size * 0.45 + 1;
    }
  }

  document.setTextColor(57, 15, 52);
  write("Myllo", 25, true);
  y += 3;
  write(title, 18, true);
  write(client, 11);
  write(`Preventivo a ${kind} · ${format === "sintetico" ? "Riepilogo" : "Dettaglio"}`, 10);
  y += 8;

  for (const line of lines) {
    write(`${line.title} | ${formatMoney(line.cents)}`, 11, true);
    for (const detail of line.details ?? []) write(detail);
    y += 2;
  }

  if (includes.trim()) {
    y += 5;
    write("Lavorazioni incluse", 11, true);
    write(includes);
  }
  if (excludes.trim()) {
    y += 5;
    write("Esclusioni", 11, true);
    write(excludes);
  }
  y += 6;
  write(`Totale  ${formatMoney(total)}`, 16, true);
  return document;
}

export function downloadQuote(quote: Quote, format: PdfFormat) {
  const filename = quote.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "lavoro";
  createQuotePdf(quote, format).save(`preventivo-${filename}-${format}.pdf`);
}
