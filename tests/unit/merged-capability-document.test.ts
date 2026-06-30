import { describe, it, expect } from "vitest";
import {
  buildMergedCapabilityDocument,
  resolveMergedCapabilityDocumentForSynthesis,
  readActiveSetForMerge,
  CONSTRAINT_DISCARD_PHASE_ID,
  MERGED_CAPABILITY_DOCUMENT_VERSION,
  type MergedCapabilityActiveSet,
  type MergedCapabilityDocument,
  type SeamPhaseOutput,
} from "../../server/lib/runtime/merged-capability-document";
import {
  ROUTE_FAMILIES,
  CAPABILITY_PHASE_FAMILIES,
  CANONICAL_CAPABILITY_ORDER,
  CANONICAL_PHASE_FAMILY_ORDER,
  type RouteFamilyId,
} from "../../server/lib/runtime/route-families";
import { hashStructuredData } from "../../server/lib/runtime/proof/step-hash";
import { ADMIN_ONLY_FIELDS, ADMIN_LEAK_PATTERNS } from "../../server/lib/admin-access-control/public-dto";
import { sanitizeSessionForPublic } from "../../shared/public-mappings";

// ── Test-local replication of the builder's deterministic attribution rule ──
// Derived from EXPORTED registry data (not hardcoded family lists) so the
// expectations track the registry rather than asserting brittle constants.
// CANONICAL_PHASE_FAMILY_ORDER is exactly the PhaseFamily union, so it doubles
// as the "is this a real PhaseFamily?" predicate the builder uses internally.
const VALID_PHASE_FAMILIES = new Set<string>(CANONICAL_PHASE_FAMILY_ORDER as readonly string[]);

function allowedFamiliesForTest(fid: RouteFamilyId): Set<string> {
  const s = new Set<string>();
  for (const c of ROUTE_FAMILIES[fid].allowedPhaseCategories as readonly string[]) {
    if (VALID_PHASE_FAMILIES.has(c)) s.add(c);
  }
  for (const pf of CAPABILITY_PHASE_FAMILIES[fid] as readonly string[]) s.add(pf);
  return s;
}

// Every phaseId across all buckets, with how many buckets it appears in.
function allRecords(doc: MergedCapabilityDocument): Array<{ phaseId: string; phaseFamily: string | null; output: string }> {
  return [
    ...doc.capabilities.flatMap((c) => c.phaseOutputs),
    ...doc.shared.phaseOutputs,
  ];
}

const ETHICS_PRIMARY: RouteFamilyId = "decision_ethics_tradeoff";
const RESEARCH: RouteFamilyId = "research_analysis_evidence";

function singleActiveSet(primary: RouteFamilyId): MergedCapabilityActiveSet {
  return {
    primary,
    activeRouteFamilies: [primary],
    activePhaseFamilies: [...CAPABILITY_PHASE_FAMILIES[primary]],
    isComposite: false,
  };
}

function compositeActiveSet(primary: RouteFamilyId, other: RouteFamilyId): MergedCapabilityActiveSet {
  return {
    primary,
    activeRouteFamilies: [primary, other],
    activePhaseFamilies: [
      ...new Set([...CAPABILITY_PHASE_FAMILIES[primary], ...CAPABILITY_PHASE_FAMILIES[other]]),
    ],
    isComposite: true,
  };
}

// A seam that mixes: the synthetic constraint-discard entry (null family),
// an ethics phase (resolves to "decision"), and an unknown phase (null family).
const SEAM: SeamPhaseOutput[] = [
  { phaseId: CONSTRAINT_DISCARD_PHASE_ID, output: "  discarded   constraints  " },
  { phaseId: "ethics_phase_1", output: "moral tradeoff reasoning" },
  { phaseId: "ethics_phase_2", output: "second-order ethical consequence" },
  { phaseId: "totally_unknown_phase_zzz", output: "unrecognized phase output" },
];

describe("buildMergedCapabilityDocument — shape & determinism", () => {
  it("stamps the document version and a deterministic 64-hex content hash", () => {
    const doc = buildMergedCapabilityDocument(SEAM, singleActiveSet(ETHICS_PRIMARY));
    expect(doc.version).toBe(MERGED_CAPABILITY_DOCUMENT_VERSION);
    expect(doc.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is deterministic: identical input → identical content hash", () => {
    const a = buildMergedCapabilityDocument(SEAM, singleActiveSet(ETHICS_PRIMARY));
    const b = buildMergedCapabilityDocument(SEAM, singleActiveSet(ETHICS_PRIMARY));
    expect(b.contentHash).toBe(a.contentHash);
  });

  it("content hash excludes itself and equals recomputation over the rest", () => {
    const doc = buildMergedCapabilityDocument(SEAM, singleActiveSet(ETHICS_PRIMARY));
    const { contentHash, ...rest } = doc;
    expect(hashStructuredData(rest as unknown as Record<string, unknown>)).toBe(contentHash);
  });

  it("content hash changes when the seam changes", () => {
    const base = buildMergedCapabilityDocument(SEAM, singleActiveSet(ETHICS_PRIMARY));
    const extended = buildMergedCapabilityDocument(
      [...SEAM, { phaseId: "ethics_phase_3", output: "extra" }],
      singleActiveSet(ETHICS_PRIMARY),
    );
    expect(extended.contentHash).not.toBe(base.contentHash);
  });
});

describe("buildMergedCapabilityDocument — losslessness vs the seam", () => {
  it("every seam entry lands in exactly one bucket (no loss, no duplication)", () => {
    const doc = buildMergedCapabilityDocument(SEAM, compositeActiveSet(ETHICS_PRIMARY, RESEARCH));
    const records = allRecords(doc);

    // Count equality: total bucketed === seam length === self-reported count.
    expect(records.length).toBe(SEAM.length);
    expect(doc.phaseOutputCount).toBe(SEAM.length);

    // Multiset equality of phaseIds (handles repeats — ethics_phase_1/2 distinct here).
    const seamIds = SEAM.map((s) => s.phaseId).sort();
    const docIds = records.map((r) => r.phaseId).sort();
    expect(docIds).toEqual(seamIds);

    // Output strings preserved verbatim (no compression / rewriting).
    for (const seamEntry of SEAM) {
      const match = records.find((r) => r.phaseId === seamEntry.phaseId);
      expect(match?.output).toBe(seamEntry.output);
    }
  });

  it("no phaseId appears in two different buckets", () => {
    const doc = buildMergedCapabilityDocument(SEAM, compositeActiveSet(ETHICS_PRIMARY, RESEARCH));
    const seen = new Set<string>();
    for (const r of allRecords(doc)) {
      expect(seen.has(r.phaseId)).toBe(false);
      seen.add(r.phaseId);
    }
  });
});

describe("buildMergedCapabilityDocument — attribution rule", () => {
  it("routes the synthetic constraint-discard entry to shared with a null family", () => {
    const doc = buildMergedCapabilityDocument(SEAM, singleActiveSet(ETHICS_PRIMARY));
    const discard = doc.shared.phaseOutputs.find((p) => p.phaseId === CONSTRAINT_DISCARD_PHASE_ID);
    expect(discard).toBeDefined();
    expect(discard?.phaseFamily).toBeNull();
  });

  it("routes an unresolved (unknown) phase to shared with a null family", () => {
    const doc = buildMergedCapabilityDocument(SEAM, singleActiveSet(ETHICS_PRIMARY));
    const unknown = doc.shared.phaseOutputs.find((p) => p.phaseId === "totally_unknown_phase_zzz");
    expect(unknown).toBeDefined();
    expect(unknown?.phaseFamily).toBeNull();
  });

  it("resolves ethics phases to the 'decision' family", () => {
    const doc = buildMergedCapabilityDocument(SEAM, singleActiveSet(ETHICS_PRIMARY));
    const ethics = allRecords(doc).filter((r) => r.phaseId.startsWith("ethics_phase_"));
    expect(ethics.length).toBe(2);
    for (const e of ethics) expect(e.phaseFamily).toBe("decision");
  });

  it("attributes a phase to a capability IFF exactly one active capability claims its family (derived expectation)", () => {
    const activeSet = compositeActiveSet(ETHICS_PRIMARY, RESEARCH);
    const activeIds = CANONICAL_CAPABILITY_ORDER.filter((fid) => activeSet.activeRouteFamilies.includes(fid));
    const doc = buildMergedCapabilityDocument(SEAM, activeSet);

    // Independently derive where the "decision"-family ethics phases should land.
    const decisionClaimants = activeIds.filter((fid) => allowedFamiliesForTest(fid).has("decision"));

    const ethicsRecordsInSections = doc.capabilities.flatMap((c) =>
      c.phaseOutputs.filter((p) => p.phaseId.startsWith("ethics_phase_")).map((p) => c.routeFamily),
    );
    const ethicsInShared = doc.shared.phaseOutputs.filter((p) => p.phaseId.startsWith("ethics_phase_"));

    if (decisionClaimants.length === 1) {
      // All ethics phases attributed to the sole claimant; none in shared.
      expect(ethicsInShared.length).toBe(0);
      for (const fam of ethicsRecordsInSections) expect(fam).toBe(decisionClaimants[0]);
    } else {
      // Zero or 2+ claimants → ethics phases fall to shared.
      expect(ethicsInShared.length).toBe(2);
    }
  });
});

describe("buildMergedCapabilityDocument — canonical ordering & embedded active set", () => {
  it("emits only active capabilities, ordered as a subsequence of CANONICAL_CAPABILITY_ORDER", () => {
    const doc = buildMergedCapabilityDocument(SEAM, compositeActiveSet(RESEARCH, ETHICS_PRIMARY));
    const emitted = doc.capabilities.map((c) => c.routeFamily);

    // Subsequence check against canonical order.
    const canonicalPositions = emitted.map((fid) => CANONICAL_CAPABILITY_ORDER.indexOf(fid));
    const sortedPositions = [...canonicalPositions].sort((a, b) => a - b);
    expect(canonicalPositions).toEqual(sortedPositions);

    // Exactly the active set, regardless of input order.
    expect(new Set(emitted)).toEqual(new Set([RESEARCH, ETHICS_PRIMARY]));
  });

  it("flags exactly one primary section matching the active set's primary", () => {
    const doc = buildMergedCapabilityDocument(SEAM, compositeActiveSet(ETHICS_PRIMARY, RESEARCH));
    const primaries = doc.capabilities.filter((c) => c.isPrimary);
    expect(primaries.length).toBe(1);
    expect(primaries[0].routeFamily).toBe(ETHICS_PRIMARY);
  });

  it("embeds the active set (primary, families, composite flag) canonically", () => {
    const activeSet = compositeActiveSet(ETHICS_PRIMARY, RESEARCH);
    const doc = buildMergedCapabilityDocument(SEAM, activeSet);
    expect(doc.activeSet.primary).toBe(ETHICS_PRIMARY);
    expect(doc.activeSet.isComposite).toBe(true);
    // activeRouteFamilies is canonical-ordered (subsequence of CANONICAL order).
    const positions = doc.activeSet.activeRouteFamilies.map((fid) => CANONICAL_CAPABILITY_ORDER.indexOf(fid));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(new Set(doc.activeSet.activeRouteFamilies)).toEqual(new Set([ETHICS_PRIMARY, RESEARCH]));
  });

  it("each section's phaseFamilies are the capability's canonical families", () => {
    const doc = buildMergedCapabilityDocument(SEAM, compositeActiveSet(ETHICS_PRIMARY, RESEARCH));
    for (const section of doc.capabilities) {
      const expected = CANONICAL_PHASE_FAMILY_ORDER.filter((pf) =>
        (CAPABILITY_PHASE_FAMILIES[section.routeFamily] as readonly string[]).includes(pf),
      );
      expect(section.phaseFamilies).toEqual(expected);
    }
  });
});

describe("buildMergedCapabilityDocument — tension schema", () => {
  it("every emitted tension obeys the schema (valid severity, sorted-unique refs, distinct active capabilities)", () => {
    const activeSet = compositeActiveSet(ETHICS_PRIMARY, RESEARCH);
    const doc = buildMergedCapabilityDocument(SEAM, activeSet);
    const validSeverities = new Set(["low", "medium", "high"]);

    for (const t of doc.tensions) {
      expect(validSeverities.has(t.severity)).toBe(true);
      expect(typeof t.axis).toBe("string");
      expect(t.axis.length).toBeGreaterThan(0);

      // capabilityA/B are distinct and both active.
      expect(t.capabilityA).not.toBe(t.capabilityB);
      expect(activeSet.activeRouteFamilies).toContain(t.capabilityA);
      expect(activeSet.activeRouteFamilies).toContain(t.capabilityB);

      // evidenceRefs: non-empty, unique, sorted ascending.
      expect(t.evidenceRefs.length).toBeGreaterThan(0);
      expect(new Set(t.evidenceRefs).size).toBe(t.evidenceRefs.length);
      expect(t.evidenceRefs).toEqual([...t.evidenceRefs].sort());
    }
  });

  it("produces no tensions for a single-capability (non-composite) set", () => {
    const doc = buildMergedCapabilityDocument(SEAM, singleActiveSet(ETHICS_PRIMARY));
    expect(doc.tensions).toEqual([]);
  });
});

describe("readActiveSetForMerge", () => {
  const validRaw = {
    primary: ETHICS_PRIMARY,
    activeRouteFamilies: [ETHICS_PRIMARY, RESEARCH],
    activePhaseFamilies: ["decision"],
    isComposite: true,
  };

  it("reconstructs a valid active set from adaptiveIntelligence.activeCapabilitySet", () => {
    const result = readActiveSetForMerge({ activeCapabilitySet: validRaw });
    expect(result).not.toBeNull();
    expect(result?.primary).toBe(ETHICS_PRIMARY);
    expect(result?.isComposite).toBe(true);
    expect(result?.activeRouteFamilies).toContain(RESEARCH);
  });

  it("returns null for missing / malformed inputs", () => {
    expect(readActiveSetForMerge(null)).toBeNull();
    expect(readActiveSetForMerge(undefined)).toBeNull();
    expect(readActiveSetForMerge({})).toBeNull();
    expect(readActiveSetForMerge({ activeCapabilitySet: null })).toBeNull();
    expect(readActiveSetForMerge({ activeCapabilitySet: { primary: "not_a_real_family", activeRouteFamilies: [], activePhaseFamilies: [] } })).toBeNull();
    expect(readActiveSetForMerge({ activeCapabilitySet: { primary: ETHICS_PRIMARY, activeRouteFamilies: "x", activePhaseFamilies: [] } })).toBeNull();
  });

  it("filters out non-RouteFamilyId and non-PhaseFamily entries", () => {
    const result = readActiveSetForMerge({
      activeCapabilitySet: {
        primary: ETHICS_PRIMARY,
        activeRouteFamilies: [ETHICS_PRIMARY, "bogus", RESEARCH],
        activePhaseFamilies: ["decision", "not_a_family"],
        isComposite: false,
      },
    });
    expect(result?.activeRouteFamilies).toEqual([ETHICS_PRIMARY, RESEARCH]);
    expect(result?.activePhaseFamilies).toEqual(["decision"]);
  });
});

describe("resolveMergedCapabilityDocumentForSynthesis", () => {
  it("returns null for a null/undefined session", () => {
    expect(resolveMergedCapabilityDocumentForSynthesis(null, SEAM)).toBeNull();
    expect(resolveMergedCapabilityDocumentForSynthesis(undefined, SEAM)).toBeNull();
  });

  it("prefers the persisted document column when present", () => {
    const persisted = buildMergedCapabilityDocument(SEAM, compositeActiveSet(ETHICS_PRIMARY, RESEARCH));
    const out = resolveMergedCapabilityDocumentForSynthesis(
      { mergedCapabilityDocument: persisted },
      [],
    );
    expect(out).not.toBeNull();
    expect(out?.contentHash).toBe(persisted.contentHash);
  });

  it("rebuilds from the seam-equivalent collector when nothing is persisted (composite only)", () => {
    const out = resolveMergedCapabilityDocumentForSynthesis(
      {
        adaptiveIntelligence: {
          activeCapabilitySet: {
            primary: ETHICS_PRIMARY,
            activeRouteFamilies: [ETHICS_PRIMARY, RESEARCH],
            activePhaseFamilies: ["decision"],
            isComposite: true,
          },
        },
      },
      SEAM,
    );
    expect(out).not.toBeNull();
    expect(out?.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(out?.activeSet.isComposite).toBe(true);
  });

  it("returns null when the active set is absent or non-composite (never fabricates a divergent doc)", () => {
    expect(
      resolveMergedCapabilityDocumentForSynthesis({ adaptiveIntelligence: {} }, SEAM),
    ).toBeNull();
    expect(
      resolveMergedCapabilityDocumentForSynthesis(
        {
          adaptiveIntelligence: {
            activeCapabilitySet: {
              primary: ETHICS_PRIMARY,
              activeRouteFamilies: [ETHICS_PRIMARY],
              activePhaseFamilies: ["decision"],
              isComposite: false,
            },
          },
        },
        SEAM,
      ),
    ).toBeNull();
  });

  it("returns null when rebuilding but the seam is empty", () => {
    expect(
      resolveMergedCapabilityDocumentForSynthesis(
        {
          adaptiveIntelligence: {
            activeCapabilitySet: {
              primary: ETHICS_PRIMARY,
              activeRouteFamilies: [ETHICS_PRIMARY, RESEARCH],
              activePhaseFamilies: ["decision"],
              isComposite: true,
            },
          },
        },
        [],
      ),
    ).toBeNull();
  });
});

describe("disclosure — mergedCapabilityDocument is never public", () => {
  it("is listed as an admin-only field", () => {
    expect(ADMIN_ONLY_FIELDS).toContain("mergedCapabilityDocument");
  });

  it("has an admin-leak detection pattern", () => {
    const probe = '{"mergedCapabilityDocument":{"contentHash":"abc"}}';
    const matched = ADMIN_LEAK_PATTERNS.some((re) => {
      re.lastIndex = 0;
      return re.test(probe);
    });
    expect(matched).toBe(true);
  });

  it("is stripped by sanitizeSessionForPublic", () => {
    const sanitized = sanitizeSessionForPublic({
      id: 1,
      mergedCapabilityDocument: { contentHash: "abc", version: 1 },
      adaptiveIntelligence: { lockedRouteFamily: "x" },
    });
    expect("mergedCapabilityDocument" in sanitized).toBe(false);
    // adaptiveIntelligence must also remain private.
    expect("adaptiveIntelligence" in sanitized).toBe(false);
  });
});
