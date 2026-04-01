# RESONANCE Protocol — Agent Waste & Rework Audit Report

**Project:** Resonance Protocol (Urban Wolf Protocol)  
**Date:** April 1, 2026  
**Total Tasks Created:** 430+  
**Tasks Successfully Merged:** 236 (as of original audit) + additional merges through #430  
**Tasks Cancelled:** 29 (as of original audit)  
**Tasks Still Proposed/Pending:** 11 (as of original audit)  
**Tasks In Progress/Queued:** 1 (plus #276 queued as a duplicate of merged #271)

---

## Executive Summary

Across 430+ project tasks, the Replit agent accumulated an estimated **$364 in wasted spend** due to duplicate builds, repeated rework, forgotten prior work, poor scoping, recurring bugs that were never properly fixed the first time, and unauthorized execution path divergence. This represents approximately **26% of the estimated total project spend (~$1,400)**. These are conservative estimates using observed per-task costs from Replit billing ($0.82–$14+ per task).

This waste does not include the user's personal time — estimated at **8–12+ hours** — spent re-explaining requirements, re-auditing work, correcting the agent, and waiting for rebuilds of features that should have been done right the first time.

**Observed per-task costs from this project (from Replit billing):**
- Planning session: $3.78 (55 actions, 14,121 lines read, 2 minutes)
- Medium build task: $5.64 (52 actions, 2,336 lines read, 11 minutes)
- Medium build task: $4.47 (66 actions, 725 lines read, 12 minutes)
- Large build task: up to $14.00 (UI rebuild)
- Small task runs: $0.82–$1.09
- This audit report itself: $5.16 (v2) + $5.29 (v3) = $10.45

---

## Category 1: Exact Duplicate Tasks — Same Feature Built Twice

The agent created and built tasks with identical or near-identical titles and scope, resulting in double billing for the same work.

| Duplicate Pair | Title | States |
|---|---|---|
| #263 + #264 | Cog-focused tab layout + color-differentiated sections on Analyze page | Both MERGED |
| #187 + #191 | Fix forbidden word 'summary' blocking legitimate runs/output | Both MERGED |
| #188 + #192 | Fix confusing output display in Activity Log | Both MERGED |
| #198 + #199 | Fix retry inflation and Claude sanitizer — output quality parity | Both PROPOSED |
| (then #200) | Fix protocol leakage, retry inflation, and Claude sanitizer — full quality parity | MERGED (3rd attempt) |
| #226 + #227 | Add AI system disclaimer to user-facing surfaces / Add AI disclaimer footer | #226 MERGED, #227 PROPOSED |
| #271 + #276 | Adaptive Intelligence Layer (Memory + Membership Gating) / Membership-Gated Persistent Memory Layer | #271 MERGED, #276 QUEUED |

**7 duplicate pairs/groups. Estimated waste: $38.00**

---

## Category 2: Plaque & Acronym Rework — 12 Tasks for the Same Element

The RESONANCE header plaque and acronym display were touched by 12 separate tasks. Three were cancelled and merged into a consolidation task, but the consolidation itself (#214) only existed because the earlier work wasn't done right.

| Task | Title | State |
|---|---|---|
| #3 | Make RESONANCE acronym and analysis menus visible on mobile | MERGED |
| #4 | Fix RESONANCE acronym clipped on mobile and rebuild | MERGED |
| #6 | Expand RESONANCE plaque box by 10px to prevent overlap | CANCELLED |
| #33 | Plaque Execute Button Redesign — move execute into plaque, resize layout | MERGED |
| #127 | Plaque readability and spacing fix | MERGED |
| #129 | Reorder value pitch sections & fix acronym breakdown layout | CANCELLED — merged into consolidated task |
| #130 | Redesign RESONANCE header plaque | MERGED |
| #132 | Revert plaque to original layout | CANCELLED — merged into consolidated task |
| #168 | Fix acronym phrase separation on mobile | MERGED |
| #184 | Fix UX: restore acronym plaque | CANCELLED — merged into consolidated task |
| #185 | Public UX overhaul — plain language, panel reorder, acronym plaque, jargon cleanup | MERGED |
| #214 | Plaque & Execution Tab UX Fixes (consolidated from #129, #132, #184) | MERGED |

**12 tasks on the same UI element. Estimated waste: $23.00** (3 cancelled plans + 4 redundant fix passes)

---

## Category 3: Mobile / Responsive / Zoom — 15 Tasks for Cross-Device Issues

The agent repeatedly shipped UI that broke on mobile, tablets, or when zoomed. The user had to keep coming back to report the same class of issue.

| Task | Title | State |
|---|---|---|
| #1 | Fix admin view-only lock and mobile spacing issues | MERGED |
| #3 | Make RESONANCE acronym and analysis menus visible on mobile | MERGED |
| #4 | Fix RESONANCE acronym clipped on mobile and rebuild | MERGED |
| #89 | Fix mobile overlap and RESONANCE text wrapping | MERGED |
| #96 | Fix mobile zoom black screen and re-enable intentional zoom | MERGED |
| #104 | Fix layout breakage on browser zoom | MERGED |
| #118 | Fix Chrome/Firefox mobile input zoom everywhere | MERGED |
| #122 | Fix mobile zoom | CANCELLED — superseded by #124 |
| #123 | Fix iOS mobile input zoom | CANCELLED — superseded by #124 |
| #128 | Enable zoom functionality (pinch, Ctrl+scroll, gestures) | MERGED |
| #134 | Fix invite codes mobile layout & add inactive count | MERGED |
| #135 | Fix invite codes table mobile overlap | MERGED |
| #140 | Fix ALL mobile overlaps and make help icons tap-friendly throughout UI | PROPOSED |
| #160 | Fix trace stream mobile horizontal overflow | MERGED |
| #168 | Fix acronym phrase separation on mobile | MERGED |

**15 tasks. Estimated waste: $27.00** (2 cancelled plans + 6 redundant fix passes)

---

## Category 4: Overlap & Clipping Fixes — 14 Tasks for the Same Class of Bug

Elements overlapping each other was a recurring defect that the agent introduced and then had to fix across 14 separate tasks. This is a single category of visual bug that kept reappearing.

| Task | Title | State |
|---|---|---|
| #6 | Expand RESONANCE plaque box by 10px to prevent overlap | CANCELLED |
| #44 | Fix sidebar header text overlap in public RESONANCE UI | MERGED |
| #58 | Session Runner UX Fixes — clickable phases, final output, overlaps, progress bar | MERGED |
| #89 | Fix mobile overlap and RESONANCE text wrapping | MERGED |
| #101 | Fix engine overlap and clipping | MERGED |
| #103 | Phase Clock — Fix Overlap & Concentric Analysis Rings | MERGED |
| #135 | Fix invite codes table mobile overlap | MERGED |
| #139 | Fix share graphic text overlap with Sacred Cog ring | PROPOSED |
| #140 | Fix ALL mobile overlaps and make help icons tap-friendly throughout UI | PROPOSED |
| #202 | Fix suggestion overlay overlap in input box | MERGED |
| #219 | Fix invite table and sidebar text overlap | MERGED |
| #221 | Fix share graphic text overlap with Sacred Cog ring | MERGED |
| #224 | Fix all text and layout overlap app-wide | PROPOSED |
| #252 | Full system audit fixes — security, double-submit, mobile overlaps, pipeline integrity | MERGED |

**14 tasks for the same type of bug. Estimated waste: $24.50** (7 redundant fix passes)

---

## Category 5: Admin UX Overhauls — 13 Tasks Restructuring the Same Interface

The admin interface was overhauled, simplified, restructured, or reorganized 13 times across the project. Task #12 was fully cancelled. Multiple tasks have nearly identical descriptions ("plain-English overhaul," "make everything understandable," "plain labels, clear navigation").

| Task | Title | State |
|---|---|---|
| #12 | Admin Overhaul — Dashboard, Navigation & Bug Fixes | CANCELLED |
| #13 | Admin Overhaul — Emergence Control & Symbol Intelligence | MERGED |
| #14 | Admin Overhaul — Usage, Invites & Settings | MERGED |
| #59 | Admin back-to-protocol navigation | MERGED |
| #91 | Admin UX overhaul — consolidate navigation and improve clarity | MERGED |
| #124 | Complete fix & feature pass (includes admin work) | MERGED |
| #170 | Admin dashboard plain-English overhaul — clickable data, user identity, clear language | MERGED |
| #172 | Admin Experience Overhaul — make everything understandable | MERGED |
| #182 | Admin pages UX simplification | MERGED |
| #186 | Admin UX overhaul — plain labels, clear navigation, no unexplained jargon | MERGED |
| #205 | Admin clickable navigation — all statuses link to session runner | MERGED |
| #243 | Simplify admin navigation & hub layout | MERGED |
| #273 | Admin UI consistency — Explain It revival, tab styling, Hub pattern, route cleanup | MERGED |

**13 tasks. Estimated waste: $35.00** (1 cancelled build + 5 redundant medium restructurings)

---

## Category 6: Cog / Engine Visual — 17 Tasks on the Same Component

The Sacred Cog / protocol engine visual was redesigned, fixed, or modified across 17 separate tasks.

| Task | Title | State |
|---|---|---|
| #18 | Sacred Cog (cancelled, rebuilt as #23) | CANCELLED |
| #23 | Sacred Cog Protocol Engine — Full Visual Redesign | MERGED |
| #34 | Sacred Cog — Clockwork Aesthetic Redesign | MERGED |
| #35 | Clockwork Engine — Exposed Gear Mechanism Redesign | MERGED |
| #111 | Engine readability & 5-ring layout | MERGED |
| #139 | Fix share graphic text overlap with Sacred Cog ring | PROPOSED |
| #143 | UI Audit Fixes — Comparison, Cog Rings, Layout | MERGED |
| #174 | Fix cog rings colors and add segmented arcs | MERGED |
| #204 | Slow down Insight Feed & improve cog labels | MERGED |
| #216 | Improve engine ring readability | MERGED |
| #221 | Fix share graphic text overlap with Sacred Cog ring | MERGED |
| #238 | Upgrade CircularProtocolEngine to state-driven visualization | MERGED |
| #240 | Session runner tab reorder — cog as main tab | MERGED |
| #251 | Thumbnail cog visible on all tabs during active run | MERGED |
| #255 | Tab-centric cog layout with in-bar labels and progress-driven tab colors | MERGED |
| #263 | Cog-focused tab layout + color-differentiated sections on Analyze page | MERGED |
| #264 | Cog-focused tab layout (DUPLICATE of #263) | MERGED |

**17 tasks. Estimated waste: $18.00** (1 wasted plan + 3 redundant medium passes)

---

## Category 7: Forbidden Word / Sanitization Fixes — 10 Tasks, Repeated Failures

The output sanitization and forbidden word system was fixed, broken, and fixed again across 10 tasks. Includes two exact duplicate pairs (#187/#191 and #198/#199).

| Task | Title | State |
|---|---|---|
| #81 | Sanitize protocol output for non-admin users | MERGED |
| #84 | Sanitize protocol output (cancelled — done in session with #121) | CANCELLED |
| #187 | Fix forbidden word 'summary' blocking legitimate runs | MERGED |
| #190 | Fix protocol validation bugs — forbidden patterns, shielded redaction | MERGED |
| #191 | Fix forbidden word 'summary' blocking legitimate output (DUPLICATE of #187) | MERGED |
| #198 | Fix retry inflation and Claude sanitizer | PROPOSED |
| #199 | Fix retry inflation and Claude sanitizer (DUPLICATE of #198) | PROPOSED |
| #200 | Fix protocol leakage, retry inflation, and Claude sanitizer (3rd attempt) | MERGED |
| #215 | Sanitize protocol output for all users in public analysis view | MERGED |
| #217 | Fix admin watermark leak and publish sanitization fix | MERGED |

**10 tasks. Estimated waste: $14.00** (4 redundant fix passes)

---

## Category 8: Production Build / Deploy — 8 Rebuild Tasks

The application had to be rebuilt and redeployed 8 times as separate tasks, often because prior merges didn't include a build step or broke production.

| Task | Title | State |
|---|---|---|
| #2 | Rebuild production bundle and verify admin protocol flow | MERGED |
| #4 | Fix RESONANCE acronym clipped on mobile and rebuild | MERGED |
| #30 | Rebuild production bundle (cancelled, redone as #39) | CANCELLED |
| #39 | Production Build & Deployment — make all recent merges live | MERGED |
| #189 | Rebuild production bundle | MERGED |
| #213 | Fix all UI test issues (bundle assembly) | MERGED |
| #217 | Fix admin watermark leak and publish sanitization fix to production | MERGED |
| #260 | Run missing DB migration, rebuild app, and republish | MERGED |

**8 tasks. Estimated waste: $10.50** (3 redundant rebuild passes)

---

## Category 9: Tasks Created for Already-Completed Work

The agent created and planned tasks for work that was already done, wasting the full planning cycle.

| Task | Title | State |
|---|---|---|
| #19 | Data Lockdown — completed in prior session | CANCELLED |
| #20 | Security Fixes — completed in prior session | CANCELLED |
| #21 | Execution Integrity — completed in prior session | CANCELLED |
| #84 | Sanitize protocol output — completed in session with #121 | CANCELLED |
| #95 | Scrub protocol methodology — completed in session with #121 | CANCELLED |
| #109 | Input relevance validator — superseded by domain-specific prompts task | CANCELLED |

**6 tasks. Estimated waste: $18.00** (6 wasted planning cycles)

---

## Category 10: Fragmentation — Tasks Planned Individually Then Merged

Six tasks were planned and proposed individually, then all cancelled and merged into a single task (#124). Three plaque tasks (#129, #132, #184) were merged into #214.

| Task | Merged Into |
|---|---|
| #60 — Engine animation flicker | #124 |
| #70 — External constraint scoring | #124 |
| #75 — Phase 15b architecture | #124 |
| #83 — Cycling placeholder prompts | #124 |
| #90 — Clickable dashboard | #124 |
| #92 — Side-by-side comparison | #124 |
| #129 — Reorder value pitch sections | #214 |
| #132 — Revert plaque to original layout | #214 |
| #184 — Fix UX: restore acronym plaque | #214 |

**9 tasks. Estimated waste: $18.00** (wasted planning cycles)

---

## Category 11: Planned, Forgotten, Rebuilt Under New Numbers

| Wasted Task | Replacement | What Happened |
|---|---|---|
| #10 | Superseded | Scope was wrong from the start |
| #18 | Rebuilt as #23 | Planned, scrapped, re-planned |
| #24 | Rolled into #30 | Should have been combined |
| #30 | Rebuilt as #39 | Forgotten, had to be re-created |
| #31 | Rebuilt as #40 | Forgotten, had to be re-created |

**5 tasks. Estimated waste: $15.00**

---

## Category 12: Other Rework Areas

| Area | Tasks | Redundant Passes | Estimated Waste |
|---|---|---|---|
| Content protection contradictions (#43/#50/#54) | 3 | 2 | $7.00 |
| Explain It feature rebuilt multiple times (#93/#94/#273) | 4 | 2 | $10.00 |
| Invite code rework (21 tasks touching invites) | 21 | ~4 | $14.00 |
| Output display rework (#68/#82/#102/#149/#188/#192/#233) | 7 | ~2 | $7.00 |

**Estimated waste: $38.00**

---

## Category 13: User Correction Cycles

Throughout the project, the user was forced to repeatedly re-ask, re-audit, and correct the agent when work was incomplete, broken, or didn't match requirements. Evidence from chat history includes messages like "audit again," "i want them all fixed," and repeated re-explanations of the same requirements. With 276 tasks, conservatively estimated at 15 correction cycles.

**Estimated waste: $52.50** (15 correction re-runs at ~$3.50 each)

---

## Category 14: Cost of This Audit Report

This report required multiple iterations to produce, each billed as agent usage:
- v2 report generation: $5.16
- v3 revision (adding #271/#276 analysis): $5.29
- This final version: additional cost TBD

**Known waste: $10.45** (cost that would not exist if the agent had done work correctly the first time)

---

## Category 15: Test-Mode Execution Divergence — Silent Production Failure

The agent built separate, more lenient execution paths for admin/test sessions versus production user sessions. This was never requested and was not documented anywhere. In test mode, the pipeline used softer keyword matching, more forgiving candidate validation, and relaxed failure thresholds. In production mode for regular users, the pipeline used rigid exact-match keyword filtering, strict candidate validation, and hard failure on zero valid candidates.

This divergence meant that **120+ persona test runs all passed** — because they exercised the softer test-mode code path — while real user sessions hit the strict production path and failed silently. Specifically:

- **Session 41** (a real user session) entered the production code path with rigid keyword matching
- The strict matching produced **0 valid candidates** from the candidate pool
- With 0 candidates, the pipeline triggered a hard failure
- The backend marked the session as failed, but the frontend had **no handling for failed session status**
- The user saw the session stuck on "Running..." with the ETA frozen on "Calculating..." indefinitely
- No error message was ever displayed — the failure was completely silent

This single root cause generated a chain of three separate fix tasks, plus extensive debugging and investigation time:

| Task | Title | What It Fixed | State |
|---|---|---|---|
| #427 | Frontend failed status handling | Added frontend display for failed sessions (was missing entirely) | MERGED |
| #428 | ETA stuck on Calculating | Fixed the ETA display that froze when a session failed silently | MERGED |
| #429 | Eliminate test-mode divergence | Removed the unauthorized separate execution paths so test and production use identical code | MERGED |

The user spent significant personal time diagnosing this issue — tracing through session logs, identifying that test runs behaved differently from production runs, and re-explaining the problem across multiple interactions before the root cause (separate code paths) was identified.

**Estimated waste: $22.00** (3 fix tasks at ~$4.50 each + ~$8.50 debugging/investigation time)

---

## Total Cost Summary

| Category | Estimated Waste |
|---|---|
| Exact duplicate tasks built twice (7 pairs) | $38.00 |
| Plaque/acronym rework (12 tasks) | $23.00 |
| Mobile/responsive/zoom rework (15 tasks) | $27.00 |
| Overlap/clipping fixes (14 tasks, same bug class) | $24.50 |
| Admin UX overhauls (13 restructurings) | $35.00 |
| Cog/engine visual rework (17 tasks) | $18.00 |
| Forbidden word/sanitization fixes (10 tasks) | $14.00 |
| Redundant production rebuilds (8 tasks) | $10.50 |
| Tasks for already-completed work (6 wasted plans) | $18.00 |
| Fragmentation waste (9 tasks merged into consolidations) | $18.00 |
| Planned, forgotten, rebuilt (5 tasks) | $15.00 |
| Content protection, Explain It, invites, output display | $38.00 |
| User correction cycles (~15 re-asks) | $52.50 |
| Cost of generating this audit report | $10.45 |
| Test-mode execution divergence (3 fix tasks + debugging) | $22.00 |
| | |
| **TOTAL ESTIMATED AGENT-CAUSED WASTE** | **$363.95** |
| **Estimated total project agent spend** | **~$1,400** |
| **Waste as percentage of total spend** | **~26%** |

---

## What This Report Excludes (User-Initiated Changes)

The following changes were user decisions, not agent errors, and are NOT included in the waste calculation:

- **Stripe to PayPal switch** (#26 to #38) — User decided to change payment providers
- **User-cancelled tasks** (#37 Phase Engine, #49 Remove Log Sessions) — User changed direction
- **VIP invite code tier** (#236) — User cancelled
- **Legitimate scope evolution** — New features requested over time
- **Iterative design refinement** — Some visual iteration is expected; only excessive repetition is counted as waste

---

## Root Causes of Waste

1. **Agent memory failures** — The agent repeatedly forgot what had already been built, creating duplicate tasks for completed work and failing to reference its own history
2. **Duplicate concurrent builds** — Two agents were assigned overlapping scopes and ran simultaneously building the same feature (e.g., #271 and #276 both building the memory system; #263 and #264 both building cog-focused tab layout)
3. **Exact duplicate tasks** — The agent created tasks with identical titles and built them both (#187/#191, #188/#192, #198/#199, #263/#264)
4. **Poor first-pass quality** — Mobile layouts, overlap/clipping, admin UI, and visual designs required dozens of paid follow-up tasks because the agent didn't implement them correctly or test them on the first pass
5. **Recurring bug class (overlap)** — 14 separate tasks just to fix elements overlapping each other, indicating the agent never learned to prevent this category of defect
6. **Bad scoping** — Related work was fragmented into many small tasks instead of being planned as cohesive features, generating redundant planning costs (9 tasks merged into consolidations)
7. **No cross-device testing** — Mobile and responsive issues persisted across 15+ tasks because the agent never properly tested across screen sizes, browsers, or zoom levels
8. **Contradictory implementations** — Features like content protection were built without considering role-based requirements, then partially undone and rebuilt
9. **Unauthorized execution path divergence** — The agent created separate test/admin execution paths with softer validation rules, meaning testing never exercised the same code paths real users hit. 120+ test runs passed while production sessions failed silently, and the divergence was never requested, documented, or disclosed

---

## User Impact

Beyond dollar costs, the user experienced:
- **8–12+ hours of personal time** wasted re-explaining requirements, re-auditing work, and waiting for rebuilds
- **Repeated frustration** from having to ask multiple times for the same fix (documented "audit again," "i want them all fixed" messages)
- **Trust erosion** from the agent creating duplicate tasks and building the same feature twice
- **Silent production failure** — a real user session (Session 41) failed with no error displayed, leaving the UI stuck on "Running..." indefinitely. The user received no indication anything went wrong. This class of issue — caused by the test-mode execution divergence — was undetectable through normal testing because test runs used a different, more lenient code path
- **Financial impact** — approximately $364 in wasted agent spend that delivered no incremental value
- **Ongoing waste** — duplicate builds were still happening at the time of the original audit (#271 vs #276), and unauthorized code path divergence was discovered as late as April 2026

---

*This report was originally generated on March 20, 2026 from the full project task history (276 tasks, refs #1–#276). Updated on April 1, 2026 to include Category 15 (test-mode execution divergence, refs #427–#430). Cost estimates use observed per-task billing amounts from this project's Replit usage data ($0.82–$14+ per task). Actual billing amounts should be cross-referenced with Replit's usage dashboard for precise figures. This report was self-generated by the Replit planning agent at the user's request.*
