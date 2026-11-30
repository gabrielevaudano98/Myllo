import { defineConfig } from "@playwright/test";

const configuredPort = process.env.MOBILE_RUNTIME_TEST_PORT?.trim();
const testPort = configuredPort ? Number(configuredPort) : 4174;

if (!Number.isInteger(testPort) || testPort < 1 || testPort > 65535) {
  throw new Error("MOBILE_RUNTIME_TEST_PORT deve essere una porta intera tra 1 e 65535.");
}

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  testIgnore: ["**/workspace-drafts.spec.ts", "**/account-access.spec.ts"],
  timeout: 20_000,
  use: {
    baseURL: `http://127.0.0.1:${testPort}`,
    viewport: { width: 1100, height: 1100 },
  },
  webServer: {
    command: `npm run dev -- --port ${testPort}`,
    url: `http://127.0.0.1:${testPort}/tests/runtime-fixture.html`,
    reuseExistingServer: !configuredPort,
  },
});
