# 12 — Acceptance Checklist

The redesign is not done until all of the following are true.

## Entire product
- [ ] Every current public route receives the new design system or an intentional compatible redirect.
- [ ] Every current admin route receives the new design system or is intentionally rehomed with route compatibility.
- [ ] No old cyberpunk/telemetry-heavy page remains as an accidental visual island.
- [ ] Loading, empty, error, disabled, gated, mobile, and success states are redesigned too.

## Analyze
- [ ] First-time user can identify where to type and how to run without explanation.
- [ ] Default screen is not dominated by provider, phase, telemetry, or advanced settings.
- [ ] Existing supported analysis controls remain accessible.

## Running
- [ ] State is driven by real runtime signals.
- [ ] User sees one clear current-stage message.
- [ ] ETA is shown when available.
- [ ] Safe-to-close/background behavior remains.
- [ ] Email notification remains.
- [ ] Retry/adjustment is presented as a re-check, not a scary failure.
- [ ] Technical trace is optional, not default.

## Results
- [ ] Answer is visually dominant.
- [ ] Confidence/uncertainty is understandable.
- [ ] User can see why, what could change the answer, and next action.
- [ ] Evidence/verification/technical detail remains available.

## Comparison
- [ ] Compare is a primary product mode.
- [ ] 2-way remains.
- [ ] 3-way remains.
- [ ] Provider/model selection remains.
- [ ] BYOK/API-key behavior remains where currently supported.
- [ ] Provider failure does not imply RESONANCE failure.
- [ ] Winner is not shown before legitimate evaluation is available.
- [ ] Scorecards remain.
- [ ] Dimension-level results remain.
- [ ] Where RESONANCE loses is shown honestly.

## Admin
- [ ] Default navigation is owner-readable.
- [ ] Overview says whether the system is healthy.
- [ ] Overview has a clear Needs Your Attention area.
- [ ] Owner can find a user/person without knowing internal terminology.
- [ ] Owner can find a run/session quickly.
- [ ] Owner can understand quality direction.
- [ ] Owner can understand cost/usage.
- [ ] Engineering tools still exist but are behind Advanced technical tools.
- [ ] No owner-critical alert requires decoding an acronym to understand it.

## Visual
- [ ] Approved dark graphite concept direction is recognizable.
- [ ] Typography is readable and mostly sans-serif.
- [ ] Monospace is reserved for actual technical data.
- [ ] Glow is restrained.
- [ ] Semantic colors are semantic.
- [ ] Spacing/hierarchy is consistent.
- [ ] Mobile is intentionally designed.
- [ ] Reduced-motion is supported.

## Regression safety
- [ ] Existing tests relevant to preserved behavior pass or are updated only for intentional presentation changes.
- [ ] No runtime/scoring/benchmark/provider logic was changed as an accidental part of the UI task.
- [ ] Existing API contracts remain compatible unless an explicit migration was separately approved.
- [ ] All deep links/aliases are verified.
