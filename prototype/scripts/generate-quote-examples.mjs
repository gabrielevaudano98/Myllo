import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { fixed, revisedInterior } from "../fixtures/quote-cases.ts";

const folder = new URL("../../docs/esempi/", import.meta.url);
const examples = [
  { filename: "interni-dettagliato.pdf", scenario: revisedInterior, format: "dettagliato" },
  { filename: "forfait-sintetico.pdf", scenario: fixed, format: "sintetico" },
];

const server = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
});

try {
  await mkdir(folder, { recursive: true });
  const { createQuotePdf } = await server.ssrLoadModule("/src/quote-pdf.ts");
  for (const { filename, scenario, format } of examples) {
    const pdf = createQuotePdf(scenario.quote, format);
    pdf.setCreationDate("D:20261130000000+00'00'");
    pdf.setFileId(createHash("sha256").update(filename).digest("hex").slice(0, 32));
    await writeFile(new URL(filename, folder), Buffer.from(pdf.output("arraybuffer")));
  }
} finally {
  await server.close();
}
