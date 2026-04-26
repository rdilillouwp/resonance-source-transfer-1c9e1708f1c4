// ════════════════════════════════════════════════════════════════════════
// Setup file for the jsdom-based render/interaction test suite
// (vitest.dom.config.ts — Task #1086).
//
// Wires up @testing-library/jest-dom so render tests can use the
// DOM-aware matchers (`toBeInTheDocument`, `toHaveAttribute`, etc.) and
// re-uses the same NODE_ENV safety check the unit-suite setup uses.
// Component cleanup between tests is handled automatically by
// @testing-library/react when vitest's `globals: true` is enabled.
// ════════════════════════════════════════════════════════════════════════
import { beforeAll } from "vitest";
import "@testing-library/jest-dom/vitest";

beforeAll(() => {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SAFETY: Refusing to run tests in production environment. " +
      "Set NODE_ENV to 'development' or 'test'."
    );
  }
});
