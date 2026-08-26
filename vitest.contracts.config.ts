import { defineConfig, mergeConfig } from "vitest/config";
import { sharedVitestConfig, SHARED_EXCLUDES } from "./vitest.shared.ts";

export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    test: {
      include: ["tests/contracts/**/*.test.ts"],
      exclude: [
        ...SHARED_EXCLUDES,
        "tests/contracts/baseline-retry-route.test.ts",
        "tests/contracts/public-response-endpoint.test.ts",
      ],
    },
  }),
);
