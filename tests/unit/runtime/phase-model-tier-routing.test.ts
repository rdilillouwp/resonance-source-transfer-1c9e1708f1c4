/**
 * Task #2701 — Per-phase model tier routing pilot unit tests
 *
 * Covers:
 *   1. LIGHTWEIGHT_PHASE_IDS set membership
 *   2. getPhaseModelTier() return values
 *   3. isPhaseModelTierRoutingEnabled() flag semantics
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  LIGHTWEIGHT_PHASE_IDS,
  getPhaseModelTier,
} from "../../../server/lib/runtime/phase-classification";
import { isPhaseModelTierRoutingEnabled } from "../../../server/lib/runtime/feature-flags";
import { OPENAI_MINI_MODEL, ANTHROPIC_BUDGET_FAILOVER_MODEL } from "../../../server/lib/runtime/providers/model-defaults";

// ---------------------------------------------------------------------------
// LIGHTWEIGHT_PHASE_IDS membership
// ---------------------------------------------------------------------------

describe("LIGHTWEIGHT_PHASE_IDS — pilot allowlist", () => {
  it("contains exactly the three pilot phases: phase_7, phase_8, phase_12", () => {
    expect(LIGHTWEIGHT_PHASE_IDS.has("phase_7")).toBe(true);
    expect(LIGHTWEIGHT_PHASE_IDS.has("phase_8")).toBe(true);
    expect(LIGHTWEIGHT_PHASE_IDS.has("phase_12")).toBe(true);
    expect(LIGHTWEIGHT_PHASE_IDS.size).toBe(3);
  });

  it("does NOT contain required enforcement phases", () => {
    const required = ["phase_1", "phase_2", "phase_3", "phase_5", "phase_6", "phase_24", "synthesis"];
    for (const p of required) {
      expect(LIGHTWEIGHT_PHASE_IDS.has(p)).toBe(false);
    }
  });

  it("does NOT contain phase_9 (psych gate phase)", () => {
    expect(LIGHTWEIGHT_PHASE_IDS.has("phase_9")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// getPhaseModelTier()
// ---------------------------------------------------------------------------

describe("getPhaseModelTier()", () => {
  it('returns "lightweight" for each pilot phase', () => {
    expect(getPhaseModelTier("phase_7")).toBe("lightweight");
    expect(getPhaseModelTier("phase_8")).toBe("lightweight");
    expect(getPhaseModelTier("phase_12")).toBe("lightweight");
  });

  it('returns "standard" for required enforcement phases', () => {
    expect(getPhaseModelTier("phase_1")).toBe("standard");
    expect(getPhaseModelTier("phase_2")).toBe("standard");
    expect(getPhaseModelTier("phase_24")).toBe("standard");
    expect(getPhaseModelTier("synthesis")).toBe("standard");
  });

  it('returns "standard" for unknown/future phases (fail-safe)', () => {
    expect(getPhaseModelTier("phase_99")).toBe("standard");
    expect(getPhaseModelTier("")).toBe("standard");
  });
});

// ---------------------------------------------------------------------------
// isPhaseModelTierRoutingEnabled() — flag default is OFF
// ---------------------------------------------------------------------------

describe("isPhaseModelTierRoutingEnabled()", () => {
  const KEY = "PHASE_MODEL_TIER_ROUTING_V1";
  let saved: string | undefined;

  beforeEach(() => {
    saved = process.env[KEY];
    delete process.env[KEY];
  });

  afterEach(() => {
    if (saved === undefined) {
      delete process.env[KEY];
    } else {
      process.env[KEY] = saved;
    }
  });

  it("returns false when env var is unset (default OFF)", () => {
    expect(isPhaseModelTierRoutingEnabled()).toBe(false);
  });

  it("returns true when env var is '1'", () => {
    process.env[KEY] = "1";
    expect(isPhaseModelTierRoutingEnabled()).toBe(true);
  });

  it("returns false when env var is '0' (explicit kill switch)", () => {
    process.env[KEY] = "0";
    expect(isPhaseModelTierRoutingEnabled()).toBe(false);
  });

  it("returns false when env var is empty string", () => {
    process.env[KEY] = "";
    expect(isPhaseModelTierRoutingEnabled()).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Model constants referenced by the resolver (Task #2701 invariants)
// ---------------------------------------------------------------------------

describe("model constants used by per-phase tier routing", () => {
  it("OPENAI_MINI_MODEL is defined and non-empty", () => {
    expect(typeof OPENAI_MINI_MODEL).toBe("string");
    expect(OPENAI_MINI_MODEL.length).toBeGreaterThan(0);
  });

  it("ANTHROPIC_BUDGET_FAILOVER_MODEL is defined and non-empty", () => {
    expect(typeof ANTHROPIC_BUDGET_FAILOVER_MODEL).toBe("string");
    expect(ANTHROPIC_BUDGET_FAILOVER_MODEL.length).toBeGreaterThan(0);
  });

  it("OPENAI_MINI_MODEL differs from ANTHROPIC_BUDGET_FAILOVER_MODEL", () => {
    // The two constants should be different models — if they ever become equal
    // a provider-selection bug could silently route Anthropic to OpenAI logic.
    expect(OPENAI_MINI_MODEL).not.toBe(ANTHROPIC_BUDGET_FAILOVER_MODEL);
  });
});
