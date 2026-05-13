> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# CRM CLAIMS — Computer-Readable Medium Claims

This file presents the computer-readable medium (CRM) claims separately from method and system claims for attorney reference. For the complete integrated claim set, see `patent/claims/SYSTEM_CLAIMS.md`.

---

## Independent CRM Claim

**Claim 18** — A non-transitory computer-readable medium storing instructions that, when executed by one or more processors, cause the one or more processors to perform a method for session state management in an artificial intelligence governance system, the method comprising:

maintaining a three-layer session status for each session, the three-layer session status comprising a session-layer status selected from a set of session-layer status values, a finalization-layer status selected from a set of finalization-layer status values, and an output-layer status selected from a set of output-layer status values;

enforcing, at a database persistence layer rather than at an application logic layer, a canonical set of legal combinations of the session-layer status, the finalization-layer status, and the output-layer status, wherein any write operation that would produce a three-layer session status combination not present in the canonical set is rejected by the database persistence layer;

upon a session reaching a terminal session-layer status, setting an immutable terminal lock indicator in the session record that prevents any further write operations to the session record through any code path; and

publishing the three-layer session status through a public-facing session evidence endpoint that exposes the finalization-layer status and the output-layer status without exposing internal phase data, internal validation results, or internal constraint identifiers.

*Priority: CIP filing date. Implementation: `server/lib/runtime/session-state-transitions.ts`, `server/lib/runtime/session-state-guards.ts`.*

---

## Attorney Notes on CRM Claims

1. CRM claims are often added to provide additional protection for software-implemented inventions. They are treated the same as method claims for patentability purposes after Alice Corp. v. CLS Bank.
2. The CRM claim above is directed to the three-layer session state machine with database-layer enforcement — a structural implementation detail not present in prior art AI systems.
3. Additional CRM claims may be drafted to cover:
   - The phase-by-phase hash chain computation (corresponding to Claim 6 as a system claim)
   - The cross-session failure hardening system (corresponding to Claim 12 as a system claim)
   - The channel-specific output generation system (corresponding to Claim 16 as a system claim)
4. Attorney should evaluate whether converting any of the existing system claims (6, 12, 16) to CRM claims would provide additional protection or whether the system claim format already covers all embodiments.
5. CRM claims must satisfy § 101 eligibility after Alice. The claims above are directed to a specific technical implementation (database-layer enforcement of session state combinations) rather than an abstract idea, which should support § 101 eligibility.

---

## Potential Additional CRM Claims (Draft — Attorney to Refine)

**Potential CRM-A** — A non-transitory computer-readable medium storing instructions that, when executed, perform a method for cryptographic verification of artificial intelligence execution provenance comprising the operations of Claims 6, 7, and 8.

**Potential CRM-B** — A non-transitory computer-readable medium storing instructions that, when executed, perform a method for cross-session artificial intelligence failure hardening comprising the operations of Claim 12.

**Potential CRM-C** — A non-transitory computer-readable medium storing instructions that, when executed, perform a method for forward-looking epistemic accountability comprising the operations of Claims 9, 10, and 24.
