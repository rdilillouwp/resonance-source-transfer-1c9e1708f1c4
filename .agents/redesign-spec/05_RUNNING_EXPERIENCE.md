# 05 — Running Experience: What the User Sees While RESONANCE Works

This is a core part of the redesign.

## Goal
Make the user feel:
- the system is actively doing substantive work
- progress is real
- they understand the current broad stage
- they do not need to interpret internal engineering
- they know whether they can leave

## Default running screen
The input area collapses into a small **Your question** card so the user retains context.

Centered below it:

### Primary status
**Working through your question**

Supporting line changes according to real runtime state.

### Signature visual: Convergence Field
Preferred design direction from the approved concept art:
- restrained circular/orbital visualization
- thin arcs and a small number of nodes
- slow, deliberate motion
- nodes gradually converge / settle as the run advances
- no gear teeth required
- no decorative explosion of 20+ labeled phases

The current cog/wheel is **not protected**. It may be replaced.

Important: this visualization may respond to real runtime state, but it must not pretend that decorative nodes are literal phases unless they actually are.

## Human-readable runtime stages
Map current server-authoritative state into these customer-facing messages:

### Starting
Title: **Preparing the analysis**
Subtext: `Organizing your question and the information you provided.`

### Analyzing
Title: **Working through your question**
Subtext: `Examining the situation from multiple angles.`

### Adjusting / retrying
Title: **Re-checking an inconsistency**
Subtext: `Something did not hold up cleanly, so RESONANCE is testing it again.`

Do not make a retry look like an error. A retry is evidence of quality control unless the runtime declares failure.

### Validating
Title: **Testing the answer before delivery**
Subtext: `Checking the strongest conclusion against the remaining uncertainty.`

### Synthesizing
Title: **Bringing the strongest findings together**
Subtext: `Combining the parts that held up into one coherent answer.`

### Finalizing
Title: **Preparing your answer**
Subtext: `Final checks are being completed.`

### Complete
Transition directly into the result experience. Do not leave a celebratory loading screen between the user and the answer.

### Terminal failure / withheld / structural failure
Title examples must reflect the actual state without pretending success:
- **This analysis could not be completed**
- **RESONANCE could not support a reliable answer**

Explain what the user can do next. Detailed technical cause is expandable.

## Progress treatment
Default view should show:
- a restrained progress rail or stage indicator driven by real runtime signals
- elapsed time only if useful
- ETA when the current runtime supplies one

Avoid presenting a precise percentage if the value is not a meaningful estimate. The existing runtime does provide phase-based progress; if retained, de-emphasize the number and prioritize the stage message.

## Useful behavior that must remain
The existing frontend already supports:
- server-side continuation
- `you can safely close this tab`
- email notification capture/status
- elapsed time
- ETA
- real adjustment/retry state
- validation state
- synthesis/finalization state

Redesign these as a quiet utility row:

`~2 min remaining` · `Safe to leave this page` · `Email me when it's ready`

If an email is already registered:
`We'll email you at user@example.com when it's ready.`

## See live details
One secondary disclosure:
**See live details**

Expanded user-friendly detail can show a short activity sequence such as:
- Understanding the question
- Evaluating context
- Testing possible answers
- Checking consistency
- Validating the conclusion
- Preparing the result

This list must be derived from current state, not a fake timer.

### Technical details
For admins/authorized technical users only, a second nested disclosure may expose:
- exact phase count
- active phase label
- retries
- validation loops
- per-stage timing
- raw trace / execution proof links

These details should not appear in the default customer experience.

# Running a 2-way comparison
The running screen changes to a neutral parallel layout:

**Comparing 2 answers**

Participant rows/cards:
- RESONANCE — Working
- Selected provider/model — Working

Show independent status such as:
- Waiting
- Generating answer
- Complete
- Provider unavailable

Do not show a winner before comparison scoring/evaluation is actually complete.

When both outputs are ready and scoring is underway:
**Evaluating the differences**
`Comparing reasoning, accuracy, usefulness, uncertainty handling, and the configured scorecard dimensions.`

# Running a 3-way comparison
Same model, three participant rows/cards:
- RESONANCE
- Provider/model A
- Provider/model B

The UI should feel like a controlled comparison, not three separate chat windows.

Use neutral colors during generation. Gold/winner emphasis appears only after a winner is legitimately determined.

# Provider failure during comparison
Current source explicitly distinguishes baseline/provider errors from the RESONANCE protocol run. Preserve that clarity.

Example:
**Claude comparison could not run**
`Your RESONANCE analysis is unaffected.`

Offer the actual available recovery action:
- retry provider
- add/update API key
- choose another provider
- continue with completed participants, only if current runtime supports it

# Mobile running experience
On mobile:
- status and visual first
- prompt collapsed by default
- utility row wraps into two lines
- comparison participant cards stack vertically
- no horizontal telemetry tables in the default layer

# Animation requirement
Motion should be slow and deliberate. Respect `prefers-reduced-motion`.
No constant pulsing/glowing on every element.
