// tests/unit/advisory-content-guard.test.ts
//
// Advisory content guard — known gap (test.todo).
//
// Contract: advisory output reaching `publication_state = advisory` must never
// be the canned error envelope (the "The system encountered an initialization
// issue..." string in server/routes.ts).
//
// When this todo is completed, the full test must assert:
//   - Given a session that completes synthesis but fails certification
//   - `synthesized_output` must be substantive: length > 1000, NOT matching
//     the canned error string
//   - `publication_state` is "advisory"
//   - The text does NOT contain "The system encountered an initialization issue"
//     or any variant of the 1,439-session canned error envelope

import { test } from "vitest";

test.todo(
  "advisory output (publication_state=advisory) must never be the canned error envelope — " +
  "given a session that completes synthesis but fails certification, " +
  "synthesized_output must be substantive (length > 1000) and must not match " +
  "the 'The system encountered an initialization issue...' string from server/routes.ts",
);
