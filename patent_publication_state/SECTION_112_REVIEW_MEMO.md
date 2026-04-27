# §112 Antecedent-Basis & Definiteness Review Memo

**Patent project:** ADES output-containment (this directory)
**Draft under review:** `patent_publication_state/PATENT_DRAFT.md`
**Pass type:** Re-review of the four-claim patch set (Claim 1(d4)/(e),
Claim 17, Claim 29, ¶[0076(h)])
**Provenance:** Reconstructed under task #1136 from the commit
messages of `733e6ade` and `c5f7bed6` ("Re-run §112 review on patched
patent draft"), because the original memo authored under
`.local/patent/SECTION_112_REVIEW_MEMO.md` was silently dropped by the
system gitignore on `.local/` before it ever reached `main`. See
`patent_publication_state/README.md` for why it was lost and why this
file lives here instead.

## Scope of this pass

Re-run a full §112 antecedent-basis and definiteness pass end-to-end
on the patched draft after four claim-wording fixes had been applied:

- Claim 1(d4) and Claim 1(e)
- Claim 17
- Claim 29
- ¶[0076(h)]

Confirm the patches did not introduce any new antecedent issues,
broken cross-references, or terminology mismatches with the
specification, and confirm no other latent §112 issues remain.

## Findings (3 §112 issues remained in the patched language; all fixed in this same pass)

### 1. Claim 1(d4) — definite article on first appearance

Patched language read **"the canonical publication-state column"** with
the definite article on its first appearance in the claim — no prior
antecedent.

**Fix:** changed to **"a canonical publication-state column"**, the
correct indefinite first introduction. The element is then properly
re-referred to with a definite article on subsequent uses.

### 2. Claim 1(e) — terminology drift with (d4)

Patched language re-introduced the same column under a different name,
calling it **"a single canonical text column"** when (d4) had just
introduced **"a canonical publication-state column"**. That created
two different names for the same structural element and triggers a
§112(b) indefiniteness issue (an examiner could read them as two
different columns).

**Fix:** rewrote (e) to refer back to (d4) explicitly:
**"the canonical publication-state column of (d4) being a single text
column on a single database row…"**.

### 3. Claim 17 — undefined "internal-terminal-state field"

Patched language used the term **"internal-terminal-state field"**.
That exact term appears nowhere in the specification and nowhere in
any other claim. This is a double §112 issue: §112(a) written-
description gap (no support in the spec) + §112(b) cross-claim
terminology mismatch with Claim 1(d3) and Claim 3(d), which use a
different name for the same field.

**Fix:** renamed to **"session-status field"**, which matches the
specification's `sessions.status` column (and the
`publicationStateToSessionStatus` mapping function) and the canonical
loose-status-column list called out by the Done criteria.

### 4. Claim 29 — brittle cross-class antecedent borrowing

Claim 29 was a **system** claim that borrowed antecedent from
**method** Claim 25 ("the artifact-contract coercion flags of
Claim 25"). The Done criteria explicitly asked to minimize cross-class
dependency for §112(b) clarity (a system claim should be readable on
its own without resolving terms through a method claim).

**Fix:** rewrote Claim 29 as a self-contained system claim that
introduces the typed artifact contract validator and its coercion
flags directly, removing the cross-class borrow.

### 5. ¶[0076(h)] — clean

Reviewed clean. The paragraph is descriptive prose; references to the
parent utility application trace properly back to ¶[0001].

## Open items flagged for attorney review (not auto-fixed in this pass)

These were out of scope for the four-patch focus but should be
resolved before filing:

1. **Spec ¶[0033(d)]** — the loose-column list still mentions
   `synth_validation_state` rather than `sessions.status`. This is a
   stale terminology reference inherited from an earlier draft; align
   with the Done-criteria canonical loose-status-column list before
   filing.
2. **Claim 2(b)(ix)** — forward-references "the certified tail" which
   is not introduced until (xi). Re-order or add an indefinite first
   introduction in (ix).

## Summary

After the three additional fixes above, the four-claim patch set is
clean for §112(a) written-description support and §112(b) antecedent
basis / definiteness, modulo the two open items flagged for attorney
review. No other latent §112 issues were identified across Claims
1–39 or the specification body during this pass.
