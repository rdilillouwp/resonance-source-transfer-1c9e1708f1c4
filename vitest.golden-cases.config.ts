import { defineConfig } from "vitest/config";
import path from "path";

// Golden cases config: behavioral contract assertions run independently of the
// main unit/contracts suites. Failures on behavioral assertions are expected
// until the system is tuned to match them. Run with:
//   npx vitest run --config vitest.golden-cases.config.ts
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/golden-cases/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    pool: "threads",
  },
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared"),
      "@": path.resolve(__dirname, "client/src"),
    },
  },
});
