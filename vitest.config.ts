import { fileURLToPath } from "url"

import { defineConfig } from "vitest/config"

export default defineConfig({
  // tsconfig sets `jsx: preserve` for Next's own compiler; esbuild needs an
  // explicit automatic runtime or component modules transpile to classic
  // `React.createElement` calls with no React import in scope.
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    // tests/redirect-integrity.test.ts (`pnpm test:integrity`) needs a snapshot
    // and self-skips when SNAPSHOT_URL is unset, so it is not excluded here:
    // vitest's exclude wins over an explicit path argument, which would make
    // `pnpm test:integrity` find zero tests.
    // tests/e2e/ is the Playwright (@playwright/test) suite, a different runner.
    // Excluded so vitest doesn't try to collect its *.spec.ts.
    exclude: ["**/node_modules/**", "**/dist/**", "**/tests/e2e/**"],
    // Fixture snapshots are read exactly as built: no source is withheld
    // (EXCLUDED_SOURCES in lib/excluded-sources.ts). EXCLUDED_BENCHMARKS is
    // not overridden, so its default list still applies in tests.
    env: { EXCLUDED_SOURCES: "" },
  },
})
