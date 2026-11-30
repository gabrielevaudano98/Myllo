import { resolve } from "node:path";
import { build } from "vite";

await build({
  build: {
    rolldownOptions: {
      input: [resolve("index.html"), resolve("presentazione/index.html")],
    },
  },
});
