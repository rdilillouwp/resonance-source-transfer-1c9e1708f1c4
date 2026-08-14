# 08 — Visual Design System

The approved concept moodboard establishes the direction.

# Theme
A refined dark interface, not neon cyberpunk.

## Example palette
These are directional tokens; tune for contrast/accessibility during implementation.

- Canvas: `#0B0D10`
- Sidebar/deep surface: `#0F1216`
- Elevated surface: `#15181C`
- Card surface: `#1A1E23`
- Border/subtle divider: `rgba(255,255,255,0.08)`
- Primary text: `#F5F6F7`
- Secondary text: `#A9B0B8`
- Muted text: `#707983`
- RESONANCE cyan: approx `#2DD4D8`
- Cyan soft: approx `#6EE7F0`
- Comparison/winner gold: approx `#D4AF37`
- Success: semantic green only
- Warning: semantic amber only
- Error: semantic red only

Do not use semantic colors decoratively.

# Typography
Default product typography: clean modern sans-serif.

Preferred direction:
- Inter or equivalent for UI/body/headings
- monospaced type only for actual technical data: IDs, hashes, code, exact model identifiers, raw timestamps
- branded/display font only if retained in the RESONANCE wordmark or rare brand moments

Do not use tiny all-caps monospace for ordinary instructions.

## Scale
- Hero: large, simple, high contrast
- Page title: 28–36 desktop / 24–30 mobile
- Section title: 18–22
- Body: 15–17
- Supporting: 13–14
- Avoid default text below 12px

# Spacing
Favor fewer containers with more internal breathing room.

Default desktop content width should be controlled and readable rather than stretching every panel edge-to-edge.

# Cards
Cards are for meaningful grouping, not for every label/value pair.

Style:
- low-contrast border
- subtle elevation
- moderate radius (10–14px)
- no permanent outer glow
- hover elevation only when interactive

# Buttons
Primary: cyan/teal solid or strong outline depending context.
Secondary: quiet dark surface.
Danger: red only for destructive actions.

One obvious primary action per view.

# Data visualization
Use restrained charts.
Comparison charts may use:
- RESONANCE: cyan
- comparison participant: neutral gray
- third participant / winner emphasis: gold where needed

Do not encode status with color alone.

# Signature visual
The concept moodboard uses an orbital/convergence motif.

This may replace the current cog/wheel.
Requirements:
- subtle
- calm
- meaningful state response if used during runs
- does not pretend to be literal architecture unless mapped accurately
- no mandatory attachment to the historic cog design

# Motion
- 150–250ms UI transitions
- slow 2–8 second ambient motion for signature visual
- no excessive pulse effects
- respect `prefers-reduced-motion`

# Iconography
Use a consistent simple icon family (current Lucide is suitable).
Icons support labels; they do not replace unfamiliar labels in important navigation.

# Copy density
Prefer one strong heading + one explanatory sentence to a header, subheader, badge, helper text, status strip, and tooltip all saying variants of the same thing.
