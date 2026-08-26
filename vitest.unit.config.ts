import { defineConfig, mergeConfig } from "vitest/config";
import { sharedVitestConfig, SHARED_EXCLUDES } from "./vitest.shared.ts";

export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    test: {
      include: [
        "tests/unit/**/*.test.ts",
        "tests/telemetry/**/*.test.ts",
        "tests/par-gate/**/*.test.ts",
        "tests/synthesis/**/*.test.ts",
        "tests/recovery/**/*.test.ts",
      ],
      exclude: SHARED_EXCLUDES,
    },
  }),
);
