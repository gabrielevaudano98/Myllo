import { defineConfig } from "@playwright/test";
import runtime from "./playwright.config";

const port = Number(process.env.MOBILE_RUNTIME_TEST_PORT ?? 4177);

export default defineConfig({
  ...runtime,
  testIgnore: [],
  testMatch: ["**/workspace-drafts.spec.ts", "**/account-access.spec.ts"],
  use: { ...runtime.use, baseURL: `http://127.0.0.1:${port}` },
  webServer: {
    command: `npm run dev:connected -- --port ${port} --strictPort --bypass-lock`,
    env: { VITE_NEON_AUTH_URL: "https://auth.myllo.test/neondb/auth", VITE_MYLLO_ACCOUNT_EMAILS: "true" },
    url: `http://127.0.0.1:${port}/`,
  },
});
