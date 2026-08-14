# 06 — Comparison and Scorecard Specification

Comparison is a protected differentiator and should be one of the most polished parts of the product.

# Compare entry
The user should be able to reach Compare from:
- primary signed-in navigation
- Analyze screen secondary action
- public marketing/benchmark demonstration where appropriate

# Setup
## Step 1 — comparison type
Segmented control:
- **2-way**
- **3-way**

Explain in one line:
- 2-way: `RESONANCE versus one model`
- 3-way: `RESONANCE versus two models`

## Step 2 — participants
RESONANCE is fixed and cannot be deselected.

External participant cards show:
- provider/model name
- short provider label
- API-key requirement if applicable
- connection/readiness status

Do not expose implementation-only provider fields.

## Step 3 — shared question
One prompt and one evidence set go to all participants as required by the current comparison runtime.

## Step 4 — run
Button: **Run comparison**

# During run
See `05_RUNNING_EXPERIENCE.md`.

# Result summary
The first comparison screen should answer the result in less than five seconds.

Example structure:

**Comparison Results**
`RESONANCE vs OpenAI GPT-…`

**Overall winner: RESONANCE**

Large participant score summaries when current evaluation produces an overall score.

Then:
### Key takeaway
One or two sentences describing the most important measured difference.

# Dimension scorecard
Use readable horizontal comparisons for each actual configured dimension.

Potential dimensions must come from current scoring data; do not hard-code concept-art dimensions as runtime truth.

For each dimension:
- dimension name
- score for each participant
- winner marker or tie
- optional one-line explanation if produced

The UI must clearly show where RESONANCE loses or ties.

# 3-way result
Use the same structure with three scores per dimension.

Avoid three dense long-form answer columns as the first result.

First layer: scorecard.
Second layer: **Compare the answers** opens side-by-side/stacked answer inspection.

# Full scorecard & methodology
Expandable detail should preserve current evidence such as:
- complete score matrix
- evaluation source/judges where exposed
- methodology
- comparison summary
- provider/model attribution
- timestamps/run IDs when useful
- any warnings about incomplete/unavailable participant outputs

# BYOK/API provider behavior
When a chosen comparison provider needs a user key:
- ask only after provider selection
- mask the key
- explain where it is stored/used according to actual implementation
- preserve save/clear controls
- clearly distinguish invalid key from provider outage

Never imply that RESONANCE's own analysis failed merely because an external comparison provider did.

# Public benchmark pages
Reuse the visual language of comparison scorecards. Public benchmark proof should feel like the same product, not a separate engineering report.
