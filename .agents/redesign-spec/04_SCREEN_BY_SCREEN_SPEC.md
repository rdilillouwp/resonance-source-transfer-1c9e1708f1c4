# 04 — Screen-by-Screen Redesign Specification

# 1. Public landing page
## Goal
Explain what RESONANCE is, why it differs, and invite a test without overwhelming the visitor.

## Hero
Suggested structure:
**Answers you can trust. Clarity that drives action.**

One short explanation:
RESONANCE examines a question from multiple angles, challenges assumptions, checks uncertainty, and produces an answer designed to hold up under scrutiny.

Primary CTA: **Try RESONANCE**
Secondary CTA: **See how it works**

A restrained signature visual may show convergence/orbiting perspectives. It is brand symbolism, not literal phase telemetry.

## Proof strip
Four compact ideas, not four technical modules:
- **Multiple perspectives** — Does not stop at the first plausible answer.
- **Challenges assumptions** — Looks for reasons its own conclusion may be wrong.
- **Evidence-aware** — Distinguishes stronger support from weaker claims.
- **Transparent confidence** — Shows uncertainty instead of hiding it.

## Comparison demonstration
A strong section should visually preview a scorecard and direct people to Compare/Benchmarks.

# 2. Authentication / invite / access screens
Use the same design system. These should feel welcoming and straightforward, not like security consoles.

Required characteristics:
- one task per page/modal
- plain-language errors
- no unnecessary technical identifiers
- obvious recovery path
- legal/NDA wording remains legally accurate

# 3. Analyze
## Default hierarchy
1. Page title / prompt: **What are you trying to figure out?**
2. Large input
3. Attach file
4. small settings row: `Depth: Auto` · run/credit balance if relevant · `More options`
5. two clearly distinguished choices:
   - primary: **Analyze**
   - secondary: **Compare**

Do not show provider engineering for an ordinary RESONANCE-only analysis unless runtime requires it.

## More options
May contain existing supported controls such as:
- analysis focus/type
- Express vs Analyze/depth
- memory toggle/context behavior
- reasoning escalation opt-in
- notification email
- other current user-controllable settings

Each option requires a one-sentence human explanation.

# 4. Running
See `05_RUNNING_EXPERIENCE.md`.

# 5. Results
Lead with the answer, not the audit trail.

Suggested hierarchy:
### My read
Full readable answer.

### Confidence
Use a plain-language level plus any truthful numeric score only if the runtime actually produces one appropriate for users.

Then expandable/sectioned content:
- **Why I think this**
- **What I'm uncertain about**
- **What could change my answer**
- **What to do next**

Secondary disclosure:
- **See the full analysis**
- evidence/credibility
- assumptions challenged
- verification/certificate
- technical trace if authorized

# 6. Compare setup
Dedicated, uncluttered setup screen.

Top control: `2-way` / `3-way`

Participant cards:
- RESONANCE (locked)
- Provider/model picker for comparison participant 1
- Additional provider/model picker for participant 2 in 3-way mode

If BYOK is needed, ask for the key only when that provider is selected.

Then shared prompt/file input and **Run comparison**.

# 7. Compare running
See `05_RUNNING_EXPERIENCE.md` and `06_COMPARISON_SCORECARD_SPEC.md`.

# 8. Comparison results
First view:
- overall winner / result state
- overall score for each participant where provided
- one-sentence key takeaway
- per-dimension comparison bars

Second layer:
- side-by-side answer inspection
- strengths / weaknesses
- complete scorecard
- methodology / judge / provenance information

Never hide where another provider beats RESONANCE.

# 9. History
Use a clean searchable list.

Each row/card should make it obvious:
- question/title
- date
- Analyze or Compare
- completion status
- confidence/result summary where useful
- open action

Filters are secondary.

# 10. User profile/account
Consolidate ordinary account concerns:
- plan / runs or credits
- account details
- memory/context preferences
- API keys relevant to comparison
- certificates/verification history if applicable
- logout/security

# 11. Pricing
Simplify plan explanation around actual buyer decisions.

Each plan card should answer:
- who it is for
- what it includes
- runs/credits/limits
- comparison access
- price
- primary CTA

Technical limits may live behind **View technical limits**.

Comparison table should compare buyer-relevant features first.

# 12. Benchmarks
Treat benchmarks as proof, not raw research output.

Default:
- what was tested
- headline result
- where RESONANCE won/lost
- scorecard visualization
- methodology disclosure

Full raw benchmark material may be downloadable/drill-down.

# 13. Reviews / FAQ / legal / AI disclosure / patent validation
Restyle completely into the same calm design language.
Keep wording and legal meaning intact unless separately approved for copy revision.

# 14. Verification and certified record views
These must feel trustworthy and formal.

Default should clearly state:
- valid / invalid / not found status
- what is being verified
- issuance/date/session information appropriate for public disclosure
- downloadable/shareable evidence where current capability allows

Technical hashes/IDs can be secondary.

# 15. Admin
See `07_ADMIN_OWNER_EXPERIENCE.md`.

# 16. Error, empty, loading, and gating states across every route
Every route must receive redesigned states, not only its happy path.

Plain-language pattern:
- what happened
- whether the user's work is safe
- what they can do next
- technical detail disclosure only if useful
