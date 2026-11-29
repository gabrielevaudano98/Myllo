import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";
import { calculateRoom, calculateWorkItem, quoteDocument, quoteLines, validateQuote, workItemFromPrice } from "../src/quote.ts";
import { exampleQuote, newQuote, newRoom } from "../src/quote-drafts.ts";
import { decorative, interior, quoteCases } from "../fixtures/quote-cases.ts";

function apartmentQuote() {
  return { ...exampleQuote(), rooms: interior.quote.rooms };
}

for (const { name, quote, expectedLines, expectedTotal } of quoteCases) {
  test(`caso campione: ${name}`, () => {
    assert.equal(validateQuote(quote), null);
    for (const format of ["dettagliato", "sintetico"]) {
      const document = quoteDocument(quote, format);
      assert.deepEqual(document.lines.map(({ cents }) => cents), expectedLines);
      assert.equal(document.total, expectedTotal);
      assert.equal(document.includes, quote.includes);
      assert.equal(document.excludes, quote.excludes);
      assert.equal("notes" in document, false);
    }
  });
}

test("calcola misure, detrazioni e arrotondamento al centesimo", () => {
  const [room] = exampleQuote().rooms;
  assert.deepEqual(calculateRoom(room), {
    walls: { gross: 4860, openings: 357, area: 4503, rate: 1250, cents: 56288 },
    ceiling: null,
    total: 56288,
  });
  assert.deepEqual(calculateRoom({ ...room, height: "2.70" }), calculateRoom(room));
});

test("calcola due stanze con soffitto e detrazioni distinti e ricalcola dopo una correzione", () => {
  const quote = apartmentQuote();
  const [livingRoom, bedroom] = quote.rooms;
  assert.equal(validateQuote(quote), null);
  assert.deepEqual(calculateRoom(livingRoom).ceiling, { area: 2000, rate: 800, cents: 16000 });
  assert.equal(calculateRoom(bedroom).ceiling, null);
  assert.equal(calculateRoom(bedroom).walls.area, 3699);
  assert.equal(quoteDocument(quote, "dettagliato").total, 109278);

  const corrected = { ...quote, rooms: [{ ...livingRoom, openings: "2,00" }, bedroom] };
  assert.equal(quoteDocument(corrected, "dettagliato").total, 111240);
  assert.equal(quoteDocument(corrected, "sintetico").total, 111240);
  assert.equal(calculateRoom({ ...livingRoom, ceilingRate: "" }), null);
});

test("un soffitto da solo richiede larghezza, lunghezza e prezzo", () => {
  const room = { ...newRoom(1), surface: "soffitto", width: "4", length: "5", ceilingRate: "8,00" };
  assert.deepEqual(calculateRoom(room), {
    walls: null,
    ceiling: { area: 2000, rate: 800, cents: 16000 },
    total: 16000,
  });
});

test("esclude dall'anteprima ambienti incompleti o con aperture incoerenti", () => {
  const quote = exampleQuote();
  const [room] = quote.rooms;
  assert.equal(calculateRoom({ ...room, openings: "49" }), null);
  assert.equal(calculateRoom({ ...room, height: "0" }), null);
  assert.equal(calculateRoom({ ...room, rate: "12,505" }), null);
  assert.notEqual(validateQuote({ ...quote, rooms: [room, { ...room, width: "" }] }), null);
});

test("accetta un preventivo a corpo valido senza richiedere misure", () => {
  const quote = { ...newQuote("corpo"), title: "Parete di prova", client: "Cliente prova", amount: "325,50" };
  assert.equal(validateQuote(quote), null);
  assert.deepEqual(quoteLines(quote), [{ title: "Parete di prova", cents: 32550 }]);
  assert.notEqual(validateQuote({ ...quote, amount: "-1" }), null);
});

test("conserva il prezzo copiato dal listino e controlla le quantità per unità", () => {
  const entry = { id: "battiscopa", name: "Verniciatura battiscopa", category: "Finiture", unit: "m", rate: "4,20" };
  const workItem = workItemFromPrice(entry, "voce-1");
  assert.equal(calculateWorkItem(workItem), null);
  entry.rate = "5,00";
  const quotedItem = { ...workItem, quantity: "8,50" };
  const quote = { ...newQuote("corpo"), title: "Parete di prova", client: "Cliente prova", amount: "325,50", workItems: [quotedItem] };
  assert.equal(validateQuote(quote), null);
  assert.equal(quoteDocument(quote, "sintetico").total, 36120);
  assert.equal(quoteDocument(quote, "dettagliato").lines[1].details[0], "8,5 m × 4,20 €/m");
  assert.equal(calculateWorkItem({ ...quotedItem, unit: "pz" }), null);
  assert.equal(calculateWorkItem({ ...quotedItem, unit: "corpo" }).cents, 420);
});

test("mantiene il totale fra i due PDF e lascia le note interne fuori dai file", async () => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
  });
  try {
    const { createQuotePdf } = await server.ssrLoadModule("/src/quote-pdf.ts");
    const workItems = [{ id: "voce-1", name: "Verniciatura battiscopa", unit: "m", rate: "4,20", quantity: "8,50" }];
    const quote = { ...apartmentQuote(), notes: "NOTA_INTERNA_DI_PROVA", workItems };
    const detailed = createQuotePdf(quote, "dettagliato").output();
    const summary = createQuotePdf(quote, "sintetico").output();

    for (const pdf of [detailed, summary]) {
      assert.ok(pdf.startsWith("%PDF"));
      assert.match(pdf, /1[. ]?128,48/);
      assert.ok(pdf.includes("Verniciatura battiscopa"));
      assert.ok(!pdf.includes(quote.notes));
    }
    assert.ok(detailed.includes("45,03"));
    assert.ok(detailed.includes("562,88"));
    assert.ok(!summary.includes("45,03"));
    assert.ok(detailed.includes("Soffitto: 20,00"));
    assert.ok(!summary.includes("Soffitto"));

    const decorativePdf = createQuotePdf(decorative.quote, "dettagliato").output();
    assert.ok(decorativePdf.includes("Finitura a calce opaca"));
    assert.ok(decorativePdf.includes("430,60"));
    assert.ok(!decorativePdf.includes("CAMPIONE INTERNO L-07"));
  } finally {
    await server.close();
  }
});
