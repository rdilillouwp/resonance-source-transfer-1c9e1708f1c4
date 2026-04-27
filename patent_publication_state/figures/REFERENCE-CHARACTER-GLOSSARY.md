# Reference Character Glossary

Reference numerals used in `patent_publication_state/figures/FIG-1` through `FIG-6`. Numerals are grouped by figure (100s for FIG. 1, 200s for FIG. 2, and so on). Every numeral that appears in a figure also appears at least once in `patent_publication_state/PATENT_DRAFT.md`'s Detailed Description; every numeral introduced in the Detailed Description appears in its corresponding figure.

## FIG. 1 — System Architecture (paragraph [0017])

| Numeral | Element |
|---|---|
| 100 | AI reasoning pipeline (interchangeable producer; internals out of scope) |
| 110 | Deterministic resolver (`resolve-terminal-outcome.ts`) |
| 120 | Single named writer (`persistTerminalOutcome`) |
| 122 | Atomic write storage method (transactional) |
| 130 | Persisted database row |
| 132 | Canonical publication-state column (single source of truth) |
| 134 | Closed-vocabulary publication-reason-code column |
| 136 | Advisory-reason text column |
| 138 | Withhold-reason text column |
| 140 | Final-answer text column |
| 142 | Embedded JSON-typed mirror envelope |
| 144 | Loose status columns |
| 150 | `/view` HTTP endpoint |
| 152 | `/status` HTTP endpoint |
| 154 | Plain-text export endpoint |
| 156 | PDF export endpoint |
| 160 | Background recovery sweeps |

## FIG. 2 — TerminalOutcome Resolver Precedence Ladder (paragraph [0018])

| Numeral | Element |
|---|---|
| 200 | Producer signals (input to resolver) |
| 210 | Decision (1): runtime error? |
| 211 | Outcome: `failed` |
| 220 | Decision (2): hard safety block? |
| 221 | Outcome: `withheld` (safety) |
| 230 | Decision (3): draft empty or only markers? |
| 231 | Outcome: `withheld` (no usable draft) |
| 240 | Decision (4): vague-decision-prompt or clarification request? |
| 241 | Outcome: `advisory` or `withheld` (never `certified`) |
| 250 | Decision (5): blocking validator at withhold severity? |
| 251 | Outcome: `withheld` (validator) |
| 260 | Decision (6): blocking validator at advisory severity? |
| 261 | Outcome: `advisory` (validator) |
| 270 | Decision (7): trust-degradation signal? |
| 271 | Outcome: `advisory` (trust) |
| 280 | Decision (8): unresolved cross-phase contradiction? |
| 281 | Outcome: `withheld` (contradiction) |
| 290 | Decision (9): grounding incomplete? |
| 291 | Outcome: `advisory` (grounding) |
| 295 | Default (10): `certified` |
| 298 | `buildOutcome` constructor (single terminus) |
| 299 | Dashed feedback: `forceAdvisory` / `forceWithhold` from FIG. 5 contract validator into rungs (5)/(6) |

## FIG. 3 — Multi-Surface Projection Consistency (paragraph [0019])

| Numeral | Element |
|---|---|
| 300 | Persisted row carrying canonical publication-state column |
| 310 | Shared coercion function `mapColumnToCanonicalPublicationState` |
| 320 | Live `/view` endpoint |
| 322 | Polling `/status` endpoint |
| 330 | On-screen publication-state banner |
| 332 | On-screen six-section artifact view |
| 340 | Shared locked label-mapping table |
| 342 | Plain-text export |
| 344 | PDF export |
| 350 | Dashed lane: embedded mirror envelope returns to canonical column ("column wins on disagreement") |
| 360 | Dashed lane: unrecognized value returns typed `"unknown"` sentinel (must be handled explicitly via type system, never as `certified`) |

## FIG. 4 — Output Sanitization Pipeline (paragraph [0020])

| Numeral | Element |
|---|---|
| 400 | Single pure sanitizer function (centerpiece) |
| 410 | Invocation site (a): structural classifier — sanitizer runs before length measurement |
| 420 | Invocation site (b): on-screen render boundary — every user-visible string sanitized as it is rendered |
| 430 | Invocation site (c): export boundary — every user-visible field of typed artifact document sanitized before plain-text or PDF bytes are emitted |
| 440 | "Corruption repair" sub-block (second pass through same module) |
| 442 | Raw model framing-token repair |
| 444 | Unicode replacement-character repair |
| 446 | Trailing repeated-character run repair |
| 448 | Content-trim mode |
| 450 | Fixed advisory-string fallback |

## FIG. 5 — Artifact Export Protection (paragraph [0021])

| Numeral | Element |
|---|---|
| 500 | Typed `ArtifactDocument` data structure (six fixed sections in fixed order) |
| 502 | Section 1: Executive Verdict |
| 504 | Section 2: Confidence and Trust |
| 506 | Section 3: Core Answer |
| 508 | Section 4: Decision/Action Guidance |
| 510 | Section 5: Supporting Proof |
| 512 | Section 6: Export |
| 520 | Artifact-quality contract validator |
| 530 | `sanitizeArtifactDocument` field-by-field walk (defense-in-depth — same pure function as 400 of FIG. 4) |
| 540 | Plain-text renderer (`renderArtifactAsText`) |
| 542 | PDF renderer (`renderArtifactAsPdf`) |
| 550 | Dashed feedback: `forceAdvisory` / `forceWithhold` loop back into FIG. 2 resolver |
| 560 | Metadata footer (runId, verifyId, generatedAt, routeFamily) — sanitized through 530 |

## FIG. 6 — Background Recovery Sweeps (paragraphs [0056]–[0057])

| Numeral | Element |
|---|---|
| 600 | Process bind (server start, `server/index.ts`) |
| 610 | Stuck-session recovery sweep `stuckSessionRecoverySweep` (initial 60 s, then hourly) |
| 612 | `storage.detectStuckSessions(5)` — rows non-terminal > 5 min |
| 614 | `buildFailureEnvelopeOutcome` |
| 620 | Finalization watchdog sweep (initial 60 s, then every 2 min) |
| 622 | `finalization_stall` reason (with stall duration in seconds) |
| 630 | Startup integrity scan sweep `startupIntegrityScanSweep` |
| 632 | Per-session integrity findings aggregation (operator dashboard summary) |
| 640 | Single chokepoint: `persistTerminalOutcome` (same writer 120 of FIG. 1) |
| 650 | Persisted row written to `failed` state (same row 130 of FIG. 1) |
