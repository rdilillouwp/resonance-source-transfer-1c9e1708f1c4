> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 30: Billing System, Authentication, Platform Infrastructure & Remaining Systems
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Billing & API Access System

**Key implementation files:**
- `server/routers/billing.ts`
- `server/lib/pricing-lookup.ts`
- `server/lib/paypal-service.ts`
- `server/lib/runtime/value-per-run.ts`

### 1.1 Organization-Centric Billing Model

Billing is organized around **Organizations** (`billing_organizations` table), not individual users. Each organization:
- Owns API keys
- Has a subscription plan slug
- Maintains a credits ledger
- Tracks current period start/end
- Holds entitlements (feature access rights)

### 1.2 Protocol Tier System

**Protocol Tiers** (`protocol_tiers` table) define different levels of access to the RESONANCE protocol:
- Per-tier phase depth limits
- Per-tier cost per run
- Per-tier rate limits
- Entitlement flags for premium features (memory, benchmark, evaluation)

### 1.3 Credits Ledger

**Credits Ledger** (`credits_ledger` table) is a double-entry accounting system:
- Each run deducts credits based on protocol tier and phase count
- Credit packs can be purchased via PayPal
- Ledger entries are immutable — corrections use counter-entries, never updates
- Admin can grant credits directly (for support/compensation)

### 1.4 Billing Events

`billing_events` table records all billing-relevant events:
- Run deductions (with run ID, phase count, cost per phase)
- Credit pack purchases (with PayPal transaction ID)
- Plan changes
- Refunds

### 1.5 Enterprise API Access

A separate API access path for enterprise customers:
- `api_keys` table — HMAC-signed API keys with scope and rate limit metadata
- `parse_runs` table — API-tier session records (separate from user sessions)
- `parse_phase_events` table — per-phase events for API sessions
- `api_access_requests` table — request flow for enterprise API access approval

### 1.6 Value-per-Run (`value-per-run.ts`)

A per-session metric computed post-run measuring the ratio of analytical value delivered to compute cost. Used for:
- Billing optimization (identifying low-value-per-cost runs)
- Admin reporting
- Plan tier recommendation

---

## 2. User Account System

**Key implementation files:**
- `server/auth-routes.ts`
- `shared/schema.ts` (userSessions, userProfiles, adminAuthAttempts)

### 2.1 Account Model

- `user_sessions` — authenticated user sessions with device info capture
- `user_profiles` — user preferences, calibration data, onboarding state
- `admin_auth_attempts` — immutable log of admin authentication attempts (failed and successful)

### 2.2 Device Information Capture

When a user session is created, device info is automatically captured:
- Browser type and version
- Operating system
- Screen size
- Device type (mobile/tablet/desktop)

This data is visible in admin session details and forms part of the behavioral intelligence profile.

### 2.3 Two-Factor Authentication (TOTP)

The system supports TOTP (Time-based One-Time Password) 2FA for admin accounts. Admin auth attempts are logged immutably — each attempt (successful or failed) creates a permanent audit record.

---

## 3. Invite Code & Reward System

**Key implementation files:**
- `server/routers/invites.ts`
- `server/lib/rewards.ts`
- `shared/schema.ts` (inviteCodes, personalizedInvites)

### 3.1 Invite Code System

Two invite types:
- `invite_codes` — general codes with use count tracking, max-use limits, and invite-level behavioral aggregation
- `personalized_invites` — individual invites tied to a specific recipient

Invite codes carry:
- `useCount` — current redemption count
- `maxUses` — hard cap (null = unlimited)
- `inviteCodeId` — linked to sessions for behavioral analysis

### 3.2 Reward System (`rewards.ts`)

Grants bonus uses on invite codes:
- Invite code creator receives bonus runs when their code is redeemed
- Bonus amount configurable per invite tier
- Rewards are logged in the credits ledger as a grant entry

---

## 4. Output Bundle Assembler

**Key implementation file:** `server/lib/runtime/output-bundle-assembler.ts`

### 4.1 Overview

At session completion, the Output Bundle Assembler produces a structured JSON bundle of the complete session for:
- Admin review and download (`admin/output-bundle` page)
- Enterprise audit API access
- Proof certificate export

### 4.2 Bundle Contents

Each bundle is a complete, self-contained record:
- Session metadata (ID, status, provider, route profile, timestamps)
- All phase execution records
- Baseline output (with source type classification)
- Synthesized output
- Publication state and final verdict
- Proof chain (hash chain)
- Certificate object (if issued)
- ECPE credibility report (if generated)
- Objective scores
- Terminal truth snapshot

### 4.3 HTML Proof Certificate Export

A downloadable, self-contained HTML proof certificate that includes:
- Run ID, session timestamp
- Phase hash chain (truncated for display)
- HMAC signature
- Publication state
- Public verify URL

---

## 5. Evaluation Framework (Human Evaluation Tool)

**Key implementation files:**
- `server/lib/evaluation/runner.ts`
- `server/lib/evaluation/persona-config.ts`
- `server/lib/evaluation/report-generator.ts`

### 5.1 Overview

A structured tool for human evaluation of AI outputs — specifically for blind A/B comparison of baseline vs. protocol output.

### 5.2 Persona-Based Evaluation

Test prompts are run through a set of **evaluator personas** — each persona represents a different user type (decision-maker, researcher, creative, skeptic, etc.). Each persona evaluates the output on:
- Completeness
- Accuracy
- Actionability
- Trustworthiness
- Overall preference (baseline vs. protocol)

### 5.3 Evaluation Report

The report generator produces an aggregate report showing:
- Win rate (protocol vs. baseline) per persona
- Per-dimension preference breakdown
- Qualitative feedback summaries
- Confidence intervals on win rates

---

## 6. Admin Permission Matrix & Route Governance

**Key implementation files:**
- `server/lib/admin-access-control/index.ts`
- `server/lib/admin-access-control/middleware.ts`
- `server/lib/admin-access-control/route-inventory.ts`
- `server/lib/admin-access-control/validators.ts`
- `server/lib/admin-access-control/public-dto.ts`
- `server/lib/route-governance.ts`

### 6.1 Permission Matrix

A two-tier role system:
- **User** — access to public endpoints only
- **Admin** — access to admin endpoints + all public endpoints

The permission matrix enforces this at the middleware level. Admin endpoints that receive user-tier requests return 403 without leaking admin-specific error messages.

### 6.2 Public DTO Serializers

Admin data objects are serialized to public DTOs before being sent to user-tier clients. Public DTOs:
- Strip internal field names and enum values
- Replace internal status codes with user-facing equivalents
- Apply the governance contract's translation layer

### 6.3 Route Inventory (`route-inventory.ts`)

A comprehensive inventory of all API routes with their:
- Required role
- Rate limit tier
- Audit log requirement
- Caching policy

Used by the admin Route Audit Logger for per-request governance tracing.

---

## 7. Calibration Intake System

**Key implementation files:**
- `client/src/components/home/calibration-intake.tsx`
- `server/lib/runtime/calibration/profile-updater.ts`
- `shared/calibration-contract.ts`

### 7.1 Overview

A multi-step onboarding questionnaire that builds a calibration profile for new users. The profile shapes:
- Default content type selection (Factual vs. Interpretive)
- Phase depth preference
- Domain familiarity level
- Analysis preference (breadth vs. depth)

### 7.2 Calibration Application

`deriveCalibrationApplication()` converts a calibration profile snapshot into a runtime application:
- Override recommendations for route selection
- Phase depth modifiers
- Content type pre-selection

### 7.3 Profile Updates

`profile-updater.ts` updates the calibration profile after each run based on:
- Session outcome (certified/advisory/withheld)
- User-submitted feedback
- Objective score outcomes

---

## 8. Outcome Feedback Loop

**Key implementation file:** `shared/schema.ts` (feedback table, outcomeCorrectness field)

Users can report whether the analysis was correct after each session:
- `outcome_correct` — boolean: did the analysis get it right?
- `feedback_text` — optional qualitative feedback
- `sessionId` — linked session

Feedback metrics are visible in admin analytics and feed into:
- Longitudinal quality tracking
- Benchmark family calibration
- Phase prompt refinement decisions

---

## 9. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Organization-centric billing | Credits ledger with protocol-tier-based deduction; invite rewards |
| Value-per-run metric | Post-run analytical value/cost ratio for billing optimization |
| Device info capture at session creation | Automatic browser/OS/screen/device capture; visible in admin |
| Immutable admin auth attempt log | Every admin auth attempt (success or fail) permanently recorded |
| Blind persona evaluation framework | Structured A/B blind comparison with persona-specific scoring |
| Public DTO serializer layer | Formal translation layer between admin and user data representations |
| Calibration intake → runtime application | Questionnaire-derived profile shapes phase routing and depth |
| Outcome feedback loop | User-reported correctness feeding into benchmark calibration |

---

## 10. Attorney Notes

- The billing system is commercially significant but the patent priority should be on the AI governance mechanisms, not billing. Attorney should assess whether billing system elements (credits ledger, protocol tier) are worth claiming separately or only as enablement support.
- The Evaluation Framework's persona-based blind A/B comparison is patent-worthy in the AI evaluation space — no prior art tests AI governance systems against structured persona configurations.
- The Calibration Intake System's mapping from questionnaire responses to runtime phase routing is a novel personalization mechanism — attorney should assess prior art in adaptive learning systems.
- The device info capture at session creation is relevant to the behavioral intelligence system's overall novelty case — establish that the system captures more than just IP for risk assessment.
