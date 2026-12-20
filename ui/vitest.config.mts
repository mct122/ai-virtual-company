import { defineConfig } from "vitest/config";
import path from "node:path";

// Unit and integration tests for the UI (components, hooks, i18n, API route handlers).
// Browser/system tests live in tests/*.test.mjs and tests/e2e (Playwright).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["tests/unit/**/*.test.{ts,tsx}", "tests/integration/**/*.test.{ts,tsx}"],
    environment: "node",
    setupFiles: ["tests/setup-vitest.ts"],
    coverage: {
      provider: "v8",
      // App pages are covered by the Playwright system tests; Vitest owns lib, components and API routes.
      include: ["lib/**", "components/**", "app/api/**"],
      // office-scene.ts is the WebGL drawing code (no WebGL in Node); its rules are in lib/office-3d.ts (unit
      // tested) and the page is covered by tests/e2e/office.test.mjs.
      exclude: ["components/ui/**", "components/office-3d/office-scene.ts"],
      reporter: ["text", "text-summary", "json-summary"],
      // A few points below what the suite reached when these were set (Dec 2026):
      // total 88 / 84 / 81 / 89, lib 99 / 96 / 97 / 100, app/api 98 / 95 / 97 / 98, components 69 / 65 / 63 / 72
      // (statements / branches / functions / lines). components/ is lower because company-sidebar.tsx is
      // mostly exercised by the Playwright tests.
      thresholds: {
        statements: 84, branches: 80, functions: 76, lines: 85,
        "lib/**": { statements: 95, branches: 92, functions: 92, lines: 96 },
        "app/api/**": { statements: 94, branches: 91, functions: 92, lines: 94 },
        "components/**": { statements: 64, branches: 60, functions: 58, lines: 67 },
      },
    },
  },
});
