import { defineConfig, mergeConfig } from "vite";
import runtime from "./vite.config.ts";

export default defineConfig(mergeConfig(runtime, {
  server: {
    host: "127.0.0.1",
    proxy: { "/api": "http://127.0.0.1:4310" },
  },
}));
