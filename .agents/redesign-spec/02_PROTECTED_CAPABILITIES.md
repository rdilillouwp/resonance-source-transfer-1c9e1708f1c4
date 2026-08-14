# 02 — Protected Capabilities and Non-Negotiables

These are behavioral/product capabilities that the redesign must preserve unless a separate product decision explicitly removes them.

## A. Comparison is a first-class product mode
Preserve:
- RESONANCE versus external AI/model comparison
- 2-way comparison
- 3-way comparison
- supported provider/model selection
- BYOK/API-provider flows where currently supported
- provider-specific unavailable/error handling
- comparison summaries
- comparison outputs
- scorecards and per-dimension evaluation
- best-model / winner determination where produced by the current runtime

### UX requirement
Comparison must **not** be buried as an obscure advanced setting. It is one of the clearest demonstrations of RESONANCE's difference.

Default app entry should make both primary modes understandable:
- **Analyze** — Get RESONANCE's best answer.
- **Compare** — See how RESONANCE differs from other AI models.

## B. Scorecards stay
Preserve all current score/evaluation data that is legitimately produced by the runtime.

Redesign the presentation so the first layer answers:
- Who performed best overall?
- By how much?
- On which dimensions?
- Where did another model outperform RESONANCE?
- What is the practical takeaway?

Then offer **View full scorecard & methodology** for detailed scores, judge information, technical metadata, and evaluation evidence.

Never fabricate a score that is not supplied by the system.

## C. Provider/API controls stay where they matter
Provider selection is important in comparison workflows.

Do not force ordinary single-analysis users to choose provider architecture unless required by actual runtime behavior.

In Compare:
- RESONANCE is fixed as the anchor participant.
- 2-way: choose one comparison provider/model.
- 3-way: choose two comparison providers/models.
- If a provider requires the user's API key, request it contextually when selected.
- Explain API-key usage in one sentence, not a technical lecture.
- Preserve clear-key and failure-recovery functionality.

## D. Verification / confidence / provenance stay
Preserve current verification/certification/share capabilities and any truthful confidence/provenance information.

Default result view should translate these into human value first, with the certificate/technical detail available below.

## E. Runtime truth stays
The current frontend receives real server-authoritative states including initialization, analysis, adjustments/retries, validation, synthesis, finalization, completion, and terminal failures.

The redesign must never replace these with decorative fake progress.

## F. Background-running behavior stays
Current runtime supports server-side continuation and notification email. Preserve:
- user can safely leave/close while the run continues when the server confirms that behavior
- notification email capture/status
- ETA when available
- elapsed time where useful

## G. Existing security/access behaviors stay
Preserve underlying:
- authentication
- invites/access gating
- NDA gating where configured
- admin guard
- account permissions
- public verification links
- evaluation token gating

Redesign their presentation, not their enforcement.

## H. No benchmark-only implementation
Do not change runtime behavior only to make benchmark or scorecard presentation look better. UI reflects current truth; it does not manufacture proof.
