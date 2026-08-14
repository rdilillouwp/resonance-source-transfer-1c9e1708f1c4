# 10 — Runtime Integration Contract

This redesign is a frontend/product-experience project. Preserve the current runtime truth and APIs unless a separate backend task is explicitly approved.

# Existing source behaviors confirmed in the UI evidence

## Run state
`components/home/analysis-in-progress-panel.tsx` currently derives UI from server-authoritative runtime signals including:
- initializing
- analyzing
- retrying/adjusting
- validating
- synthesizing
- finalizing
- completed
- failed/interrupted states

Redesign may change labels and presentation, but must continue to derive state from authoritative runtime signals.

## Progress
Current UI receives/computes from runtime values including:
- completed phase count
- effective/route phase count
- phase timeline
- retries
- synthesis progress
- output status
- elapsed time
- ETA

Do not replace this with a decorative interval timer.

## Safe-to-close / background continuation
Current running panel states that active work runs server-side and includes notification-email behavior via:
`PATCH /api/public/active-session/notify-email`

Preserve the functional behavior and redesign its presentation.

## Comparison
Current frontend includes:
- `components/home/multi-model-comparison.tsx`
- `components/home/comparison-panels.tsx`
- baseline comparison components
- BYOK comparison controls in the home flow

Do not remove provider errors/recovery or cross-model summary behavior.

## Main input
Current primary input area is `components/home/command-input.tsx` and supports multiple existing controls such as:
- content input
- upload/file behavior
- analysis type/focus
- depth/execution mode
- memory control
- reasoning escalation where available
- credits/usage messaging
- run notification email

The redesign should reduce default visual density while preserving supported controls through progressive disclosure.

## Result
Current public result presentation includes `components/PublicResponseCard.tsx` plus shared session result/evidence/attestation components.
Preserve factual data and actions while reorganizing hierarchy.

## Verification
Preserve current verify/share/certified-record routes and server contracts.

## Authentication/access
Preserve invite, NDA, auth, evaluator token, and admin gating semantics.

# Deep-link compatibility
Current source contains public and admin routes plus aliases. Do not break existing externally used links without explicit redirects.

# No hidden behavioral rewrite
Do not change:
- phase routing
- model orchestration
- scoring logic
- comparison judging logic
- confidence computation
- certification rules
- benchmark runtime
- retry logic
- resolver behavior
simply to fit the new interface.

If a frontend design requirement cannot be supported by current runtime data, label it as requiring a separate backend capability instead of fabricating it.
