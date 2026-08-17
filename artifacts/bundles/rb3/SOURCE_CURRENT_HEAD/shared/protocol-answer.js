// ═══════════════════════════════════════════════════════════════════════════
// Canonical protocol-answer extractor (Task #1194)
//
// Single source of truth for "which slot of the /view (or DB-reconstructed)
// payload is the gate-approved protocol answer?" — collapsing what was
// previously six audit harnesses, two artifact writers, and one QA runner
// each carrying their own copy of the precedence chain. The inline copies
// were aligned in Task #1193 so they all spelled out the same chain
// (publicResponse.answer → protocolOutput → synthesizedOutput); the next
// surface that needs the protocol answer (a future export, a new audit
// script, an additional viewer surface) is one copy-paste mistake away
// from re-introducing the P0-A regression by silently falling through to
// `standardOutput`. This helper makes the contract the only path.
//
// Source order (binding):
//   1. publicResponse.answer   — owner-/admin-/viewer-resolved canonical
//                                 gate-approved answer string emitted by
//                                 the /view payload's PublicResponse.
//   2. protocolOutput          — same gate-approved body rendered into the
//                                 /view payload's protocol slot. In routes.ts
//                                 this is mirrored from the canonical
//                                 viewFinalPublicAnswer source.
//   3. synthesizedOutput       — DB-fallback gate body. Only present on
//                                 callers that read `sessions.synthesized_output`
//                                 directly (legacy / DB-only paths) or on
//                                 older fixtures where the /view envelope
//                                 was not captured.
//
// `standardOutput` is INTENTIONALLY EXCLUDED. It is the raw, unvalidated
// baseline body the public viewer renders only behind the binding
// "Raw Standard AI Output — Unvalidated Comparison" warning. Promoting it
// to the protocol-answer slot was the documented carrier of the P0-A
// regression: audit numbers scoring the baseline against itself, lodge
// artifact dumps publishing the unvalidated body as the approved answer,
// QA reports labelling the raw baseline as the gate-chosen response.
//
// Callers that need the raw baseline for explicit comparison rendering must
// read `standardOutput` directly under its own field — never through this
// helper. Accepting `standardOutput` on the input shape is deliberate so
// callers can pass the entire /view payload without spreading; the helper
// silently ignores it.
//
// The chain uses truthy-fallback (`||`) — NOT nullish-coalescing (`??`) —
// so that an empty string in `publicResponse.answer` correctly falls
// through to the next viable slot. The `??` form would treat `""` as
// "present" and emit a bogus row.
// ═══════════════════════════════════════════════════════════════════════════

const NONE = "(none)";

function asString(value) {
  return typeof value === "string" ? value : "";
}

function pickPublicAnswer(view) {
  if (!view || typeof view !== "object") return "";
  const pr = view.publicResponse;
  if (!pr || typeof pr !== "object") return "";
  return asString(pr.answer);
}

export function extractProtocolAnswerWithSource(view) {
  if (!view || typeof view !== "object") {
    return { answer: "", source: NONE };
  }
  const publicAnswer = pickPublicAnswer(view);
  if (publicAnswer) {
    return { answer: publicAnswer, source: "publicResponse.answer" };
  }
  const protocolBody = asString(view.protocolOutput);
  if (protocolBody) {
    return { answer: protocolBody, source: "protocolOutput" };
  }
  const synthBody = asString(view.synthesizedOutput);
  if (synthBody) {
    return { answer: synthBody, source: "synthesizedOutput" };
  }
  return { answer: "", source: NONE };
}

export function extractProtocolAnswer(view) {
  return extractProtocolAnswerWithSource(view).answer;
}
