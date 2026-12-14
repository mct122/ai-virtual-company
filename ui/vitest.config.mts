import { defineConfig } from "vitest/config";
import path from "node:path";

// Unit and integration tests for the UI (components, hooks, i18n, API route handlers).
// Browser/system tests live in tests/*.test.mjs and tests/e2e (Playwright).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname) } },
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["tests/unit/**/*.test.{ts,tsx}", "tests/integration/**/*.test.{ts,tsx}"],
    environment: "node",
    setupFiles: ["tests/setup-vitest.ts"],
    coverage: { provider: "v8", include: ["lib/**", "components/**", "app/**"], exclude: ["components/ui/**"], reporter: ["text-summary", "json-summary"] },
  },
});
