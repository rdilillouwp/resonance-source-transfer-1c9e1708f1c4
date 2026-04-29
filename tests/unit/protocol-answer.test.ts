/**
 * Unit tests (Task #1194) for the canonical protocol-answer extractor in
 * `shared/protocol-answer.js`.
 *
 * The contract test in `tests/contracts/baseline-protocol-separation.test.ts`
 * imports the same helper and pins the cross-cutting baseline-vs-protocol
 * separation invariants. These unit tests are deliberately narrower:
 * they lock the source-labelling behaviour of
 * `extractProtocolAnswerWithSource` for every slot in the precedence
 * chain — including the `synthesizedOutput` slot that the contract
 * test does not exercise — so that a future change to the helper that
 * silently relabelled a source (e.g. mis-tagging a synth-sourced body
 * as `protocolOutput`) is caught at the unit layer where the diagnosis
 * is unambiguous.
 */

import { describe, it, expect } from "vitest";
import {
  extractProtocolAnswer,
  extractProtocolAnswerWithSource,
} from "@shared/protocol-answer";

describe("extractProtocolAnswerWithSource — source labelling", () => {
  const PUBLIC_ANSWER = "PUBLIC RESPONSE GATE BODY";
  const PROTOCOL_BODY = "ROUTE PROTOCOL OUTPUT BODY";
  const SYNTH_BODY = "DB SYNTHESIZED OUTPUT BODY";
  const BASELINE = "RAW BASELINE — MUST NEVER BE CHOSEN";

  it("labels publicResponse.answer when present (highest precedence)", () => {
    const got = extractProtocolAnswerWithSource({
      publicResponse: { answer: PUBLIC_ANSWER },
      protocolOutput: PROTOCOL_BODY,
      synthesizedOutput: SYNTH_BODY,
      standardOutput: BASELINE,
    });
    expect(got).toEqual({
      answer: PUBLIC_ANSWER,
      source: "publicResponse.answer",
    });
  });

  it("labels protocolOutput when publicResponse.answer is empty", () => {
    const got = extractProtocolAnswerWithSource({
      publicResponse: { answer: "" },
      protocolOutput: PROTOCOL_BODY,
      synthesizedOutput: SYNTH_BODY,
      standardOutput: BASELINE,
    });
    expect(got).toEqual({
      answer: PROTOCOL_BODY,
      source: "protocolOutput",
    });
  });

  it("labels synthesizedOutput when both publicResponse.answer and protocolOutput are empty", () => {
    const got = extractProtocolAnswerWithSource({
      publicResponse: { answer: null },
      protocolOutput: null,
      synthesizedOutput: SYNTH_BODY,
      standardOutput: BASELINE,
    });
    expect(got).toEqual({
      answer: SYNTH_BODY,
      source: "synthesizedOutput",
    });
  });

  it("labels (none) and returns empty answer when no slot is viable — never falls through to standardOutput", () => {
    const got = extractProtocolAnswerWithSource({
      publicResponse: { answer: "" },
      protocolOutput: "",
      synthesizedOutput: "",
      standardOutput: BASELINE,
    });
    expect(got).toEqual({ answer: "", source: "(none)" });
    expect(got.answer).not.toBe(BASELINE);
  });

  it("treats null/undefined view as (none) — defensive boundary for QA runners", () => {
    expect(extractProtocolAnswerWithSource(null)).toEqual({
      answer: "",
      source: "(none)",
    });
    expect(extractProtocolAnswerWithSource(undefined)).toEqual({
      answer: "",
      source: "(none)",
    });
  });

  it("ignores standardOutput by construction (passing it must not change the result)", () => {
    // Even when only standardOutput carries a body, the extractor must
    // refuse to promote it. This is the binding contract that prevents
    // the P0-A regression from re-emerging via the helper itself.
    const onlyBaseline = extractProtocolAnswerWithSource({
      standardOutput: BASELINE,
    });
    expect(onlyBaseline).toEqual({ answer: "", source: "(none)" });
    expect(onlyBaseline.answer).not.toBe(BASELINE);
  });

  it("uses truthy-fallback so an empty publicResponse.answer routes to the next viable slot (not nullish-coalescing)", () => {
    // The route resolver can populate `publicResponse.answer` with an
    // empty string in legitimate withhold paths. A `??` chain would
    // treat that as "present" and emit a bogus row; truthy-fallback
    // (`||`) correctly cascades to protocolOutput. This pin keeps the
    // truthy-fallback semantics binding at the unit layer.
    const got = extractProtocolAnswerWithSource({
      publicResponse: { answer: "" },
      protocolOutput: PROTOCOL_BODY,
    });
    expect(got).toEqual({ answer: PROTOCOL_BODY, source: "protocolOutput" });
  });
});

describe("extractProtocolAnswer — string-only convenience wrapper", () => {
  it("returns just the answer string (no source metadata)", () => {
    expect(
      extractProtocolAnswer({ publicResponse: { answer: "X" } }),
    ).toBe("X");
    expect(extractProtocolAnswer({ synthesizedOutput: "S" })).toBe("S");
    expect(extractProtocolAnswer({})).toBe("");
    expect(extractProtocolAnswer(null)).toBe("");
  });
});
