# RESONANCE: Code vs. Audit Report — Contradiction & Root Cause Analysis

Generated from direct code inspection against the 60-Persona Audit Report findings.

---

## 1. 404 ROOT CAUSE (Server + Router Mismatch)

### Audit Claim
> "Direct URL routing returns 404 — `/analyze`, `/dashboard`, and `/execution` return 404 when navigated directly."

### What the Code Actually Shows

**The server DOES have a proper SPA catch-all.** Both dev and production modes serve `index.html` for any unmatched GET request:

- **Production** (`server/static.ts`): `app.use((_req, res) => res.sendFile(path.resolve(distPath, "index.html")));`
- **Development** (`server/vite.ts`): `app.use("/{*path}", ...)` transforms and serves `client/index.html` via Vite.

**The real issue is that `/analyze`, `/dashboard`, `/execution` are not defined as client-side routes at all.** They don't exist in `App.tsx`:

| URL | Defined in Router? | What Happens |
|-----|-------------------|--------------|
| `/analyze` | **No** | SPA loads (200 OK), wouter shows `NotFound` component |
| `/dashboard` | **No** (admin dashboard is at `/admin`) | SPA loads (200 OK), wouter shows `NotFound` |
| `/execution` | **No** | SPA loads (200 OK), wouter shows `NotFound` |

**Root Cause:** This is NOT a server 404 — it's a client-side routing gap. The server correctly returns the SPA shell. But these URLs were never registered as routes. The actual analyze interface lives at `/` (the `PublicHome` component handles everything via internal tab state, not URL routes). The dashboard lives at `/admin`.

**Verdict: The audit report is technically imprecise.** The HTTP response is 200, not 404. But the user experience is correct — navigating to `/analyze` shows a "Not Found" page. The deeper issue is that the app uses in-component state (sidebar navigation) instead of URL-based routing for its core views, making bookmarking and deep-linking impossible for the analyze/execution surfaces.

---

## 2. EXPORT vs. CERTIFICATE CONFLICT

### Audit Claim
> "No export/share/download buttons on results"

### What the Code Actually Shows

**This claim is PARTIALLY FALSE.** Export functionality exists, but is split across two different surfaces with different capabilities:

#### A. Comparison Panels (Live Session — `comparison-panels.tsx`)
- **Download Certificate button** exists (line 536, `button-download-cert`) — available to ALL users (public and admin)
- Downloads a `.txt` file with run ID, quality score, phase summary, verification hashes, and full output
- **Admin-only actions**: Generate Symbolic Visual, IP Protection Document, Phase Breakdown

#### B. Session View (Shareable Link — `session-view.tsx`)
- **"Report" download button** exists (line 814, `button-download-cert`)
- **"Share" copy-link button** exists (line 805, `button-copy-link`)
- **"Verify This Result" button** exists (line 1021, `button-verify-session`)
- **Display Mode toggle** (Quick/Standard/Deep) exists

#### The Real Conflict
The audit tested the **live session flow** (comparison panels during/after execution). In that context:
- Public users get ONE action: Download Certificate
- There is NO share button, NO copy-link, NO display mode selector
- The richer action surface (share, verify, display modes) only exists on the **session view page** (`/session/:id/view`), which users reach via a separate link

**Verdict: The audit is right that the live results surface feels action-poor for public users.** The certificate download exists but is easy to miss (it's a single button at the bottom). The share/verify/display-mode features exist but are on a completely different page. There's no bridge between them — no "View full report" link from the comparison panels to the session view.

---

## 3. RESULT SURFACE / ACTIONS LAYER

### What Actions Are Available Where

| Action | Comparison Panels (Live) | Session View (Link) | Who |
|--------|-------------------------|--------------------|----|
| Download Certificate | Yes | Yes ("Report") | All users |
| Copy/Share Link | **No** | Yes | All users |
| Verify Proof Chain | **No** | Yes | All users |
| Display Mode Toggle | **No** | Yes | All users |
| Request Access | **No** | Yes | Unauthenticated |
| Generate Visual | Yes | **No** | Admin only |
| IP Protection Doc | Yes | **No** | Admin only |
| Phase Breakdown | Yes | Collapsed toggle | Admin only (full) |
| Diff/Comparison Panel | Yes | Yes | All users |

### Key Gap
The comparison panels (where users see results after running an analysis) have minimal actions for public users. The session view page has a much richer action surface. But there's no obvious path from one to the other during the live flow. A user who just completed an analysis sees results in the comparison panels but doesn't know the session view exists.

---

## 4. ONBOARDING + CONTROL DENSITY REALITY

### Audit Claim
> "Onboarding modal blocks interaction" and "56 interactive elements visible on dashboard"

### What the Code Actually Shows

#### Onboarding Overlay
**The audit is CORRECT that it blocks all interaction.** The overlay uses:
- `fixed inset-0` with `z-[70]`
- `role="dialog"` with `aria-modal="true"`
- Heavy backdrop: `rgba(4,8,14,0.88)` + `backdrop-filter: blur(4px)`
- No `pointer-events-none` — it captures all clicks

It persists until explicitly dismissed via localStorage key `resonance_onboarding_dismissed`. First-time visitors MUST dismiss it before doing anything.

**However:** The overlay IS dismissible in multiple ways:
1. X button (top right)
2. "Skip" link (bottom left)
3. "Begin" button (after stepping through all 4 steps)

The audit's concern is valid — impatient users face friction — but it's not a trap. One click dismisses it permanently.

#### Control Density
**The actual count is 28 interactive elements on initial load, NOT 56.**

Breakdown:
- Sidebar: 10 elements (nav buttons, links, quick guide, profile/logout)
- Runtime Overview (landing panel): 4 elements (2x "Start Analyzing", 2x "View Example")
- Analyze Form: 11 elements (textarea, mode toggles, upload, focus area selector, analyze button, advanced toggle, sample button, help icons)
- Footer: 3 elements (terms, privacy, AI disclosure links)

**When "Advanced Options" is expanded**, additional controls appear (provider selector, content type, model comparison, notifications), which could push the count higher. But these are hidden by default behind a toggle.

**Verdict: The audit's "56 elements" claim appears inflated.** It likely counted elements across ALL possible states (advanced expanded, all modals open, authentication-dependent elements). The default-visible count is ~28. Still dense for a first-time user, but not the overwhelming "56" reported.

---

## 5. CONTRADICTIONS: Implemented Features vs. Audit Findings

### Contradiction #1: "No export/share buttons"
- **Reality:** Download Certificate exists in both surfaces. Share/Copy Link exists in session view.
- **Valid concern:** The live results surface (comparison panels) lacks share/copy. But "no export" is false.

### Contradiction #2: "Certification badge at 29% integrity"
- **Code confirms this CAN happen.** Certification is gated ONLY on `status === "completed"`, with NO minimum integrity score threshold. A session that completes all phases but has 20+ retries could show "CERTIFIED" at a low score.
- **Display logic:** The frontend has a dual-format handler — if score ≤ 1, multiply by 100 (assuming 0-1 range); if > 1, display as-is. The server always sends 0-100 integers, so the ≤1 branch only fires on scores of 0 or 1. This is not a conversion bug, but the absence of a quality gate IS a real trust issue.
- **This is NOT an audit error — this is a genuine product gap.** There should be a minimum integrity threshold (e.g., 60%) below which certification is withheld or downgraded.

### Contradiction #3: "Direct URL routing returns 404"
- **Reality:** Server returns 200 with SPA shell. Client router shows NotFound component.
- **Root cause is architectural:** Core views use sidebar state, not URL routes. This is by design but creates the observed behavior.
- **The audit's description of the symptom is accurate; the technical diagnosis is imprecise.**

### Contradiction #4: "No visible reasoning trace for public users"
- **Partially contradicted by code:** The Structure Stream panel (`StructureStreamPanel` in comparison-panels.tsx, line 410) shows real-time structural insights during processing. The session view shows phase timeline and execution profile.
- **Valid nuance:** These are progress indicators, not reasoning explanations. Users see "Step 2/7" but not "Step 2 is analyzing emotional subtext." Phase names are hidden from public users (admin only).

### Contradiction #5: "Review/feedback form not accessible on past sessions"
- **Not investigated in the code extraction scope**, but the session view page (`/session/:id/view`) does not contain any review/feedback form component. The form likely only appears immediately after execution in the live comparison panels flow and is not persisted.

---

## SUMMARY: What's Real vs. What's Overstated

| Audit Finding | Severity in Report | Actual Severity | Notes |
|--------------|-------------------|----------------|-------|
| No export/share | CRITICAL | **MEDIUM** | Certificate download exists; share exists on session view page; gap is on live results surface |
| 404 on direct URLs | HIGH | **MEDIUM** | Not HTTP 404; SPA loads but routes don't exist; architectural choice, not a bug |
| 29% certified | CRITICAL | **CRITICAL** | Confirmed real — no quality gate on certification; genuine trust destroyer |
| 56 interactive elements | MEDIUM | **LOW** | Actual count ~28 on default view; audit likely counted all-states-expanded |
| Onboarding blocks interaction | HIGH | **MEDIUM** | Correct behavior; dismissible with one click; persists via localStorage |
| No reasoning trace | HIGH | **MEDIUM** | Structure Stream exists but doesn't explain phase purposes to users |
| Mode selection friction | MEDIUM | **LOW-MEDIUM** | EXPRESS/ANALYZE selector exists but adds one decision before first action |
