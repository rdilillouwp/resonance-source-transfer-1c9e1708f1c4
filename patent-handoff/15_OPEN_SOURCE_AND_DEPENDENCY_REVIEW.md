> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Open Source and Dependency Review — RESONANCE Runtime Engine

*This document inventories key open-source dependencies and evaluates potential IP obligations relevant to patent filing.*

---

## Dependency Summary

The following are the primary runtime dependencies as confirmed from `package.json`:

### Frontend Dependencies

| Package | License | Category | Patent Relevance |
|---|---|---|---|
| React | MIT | UI framework | No claim dependency |
| TypeScript | Apache 2.0 | Language | No claim dependency |
| Vite | MIT | Build tool | No claim dependency |
| wouter | MIT | Client routing | No claim dependency |
| @tanstack/react-query | MIT | Data fetching | No claim dependency |
| @radix-ui/* (30+ packages) | MIT | UI primitives | No claim dependency |
| tailwindcss | MIT | Styling | No claim dependency |
| lucide-react | ISC | Icons | No claim dependency |
| react-icons | MIT | Icons | No claim dependency |

### Backend Dependencies (Key Packages)

| Package | License | Category | Patent Relevance |
|---|---|---|---|
| express | MIT | Web framework | No claim dependency |
| drizzle-orm | Apache 2.0 | ORM | No claim dependency |
| drizzle-zod | Apache 2.0 | Schema validation | No claim dependency |
| @neondatabase/serverless | MIT | DB driver | No claim dependency |
| bcrypt | MIT | Password hashing | No claim dependency |
| nodemailer | MIT | Email | No claim dependency |
| zod | MIT | Schema validation | No claim dependency |
| openai | MIT | OpenAI SDK | See note below |
| crypto (Node.js built-in) | — | Hashing | Used in proof chain |
| pdfkit | MIT | PDF generation | No claim dependency |
| multer | MIT | File upload | No claim dependency |
| qrcode | MIT | QR generation | No claim dependency |

### AI Provider SDKs

| Package | License | Notes |
|---|---|---|
| openai (npm) | MIT | Used for OpenAI provider calls; no IP claims over API interface |
| Anthropic API | — | Direct HTTP calls via fetch (no SDK observed in package.json) |
| Google Gemini API | — | Direct HTTP calls via fetch |

---

## Patent-Specific IP Analysis

### No Open-Source Code Claimed as Invention

The invented system is the **governance architecture** — the routing authority, constraint selection tournament, proof chain construction, terminal authority translation, and delivery gate. None of these are implemented using open-source libraries; they are original TypeScript code in `server/lib/runtime/`, `shared/`, and related directories.

The open-source dependencies (React, Express, Drizzle, Zod, etc.) are infrastructure plumbing. They do not appear in the inventive claims and their use creates no IP complication for patent prosecution.

### SHA-256 and Cryptographic Hashing

The canonical proof chain uses Node.js's built-in `crypto.createHash('sha256')`. SHA-256 itself is a NIST standard published in FIPS PUB 180-4 and is not protectable. The claimed invention is the **structure and specific composition of the hash inputs** (what is hashed, in what order, with what composition) — not the hash algorithm itself.

### OpenAI SDK

The OpenAI Node.js SDK (`openai` npm package, MIT license) is used for provider calls. The claimed invention does not cover how AI models produce outputs — it covers what the governance layer does with those outputs. The OpenAI SDK is a communications interface, not part of the inventive concept.

---

## Open-Source License Obligations

### MIT License Obligations
Require attribution in distributed software. As RESONANCE is a SaaS platform (not distributed software), MIT license obligations are minimal — no source code disclosure required.

### Apache 2.0 License Obligations
Grant of patent rights: Apache 2.0 licenses include a patent grant from the licensor to the licensee. This grant covers patents **in the licensed code**, not patents on the licensee's system. No Apache 2.0 dependency covers the inventive concepts being claimed.

### No GPL/LGPL/AGPL Dependencies Detected
*[ATTORNEY FLAG: Confirm this by running a full dependency license scan (e.g., `license-checker --production`). GPL/AGPL copyleft licenses could require disclosure of source code in server-side deployments (AGPL) or create licensing constraints.]*

---

## Third-Party Patent Risk (Freedom-to-Operate, Not Patentability)

*[ATTORNEY FLAG: This section identifies potential third-party patent risks for the system as built. This is a freedom-to-operate concern, separate from the patentability analysis for prosecution.]*

### Areas Requiring FTO Review

1. **Multi-step AI agent orchestration** — Microsoft, Google, and OpenAI hold patents in LLM agent orchestration. Review whether any of the phase execution or routing approaches infringe existing claims.

2. **SHA-256 hash chains for audit/verification** — General hash chain approaches for audit logs have many issued patents. The specific inputs to RESONANCE's chain may differentiate from issued claims.

3. **Pairwise elimination / ranking algorithms** — The specific constraint tournament may be differentiable from existing MCDM patents.

4. **API key isolation for security** — Browser-only key storage patterns may be covered by existing web security patents.

*[NOTE: FTO analysis requires a separate engagement from patentability prosecution and is beyond the scope of this handoff package.]*

---

## Replit Platform Notes

The system is hosted and developed on Replit. Key Replit platform components used:
- Replit-provided AI integration (OpenAI via `javascript_openai_ai_integrations==2.0.0`) — see `integrations` skill reference
- Replit PostgreSQL (NeonDB serverless) for data persistence
- Replit workflow system for development and build orchestration
- Replit deployment/publishing system

*[ATTORNEY FLAG: Review the Replit Terms of Service Section on intellectual property — specifically: (1) does Replit claim any rights to applications built on their platform? (2) Does use of Replit AI integrations create any IP sharing arrangement? As of the date of this review, Replit's standard terms appear to assign application IP to the developer, but confirm with the current ToS and any supplemental agreements.]*

---

## Recommendations

1. **Run `license-checker --production`** to produce a complete dependency license inventory.
2. **Confirm no GPL/AGPL transitive dependencies** are present in the production build.
3. **Review Replit ToS** for IP ownership provisions.
4. **Confirm OpenAI API Terms** do not claim ownership of outputs — critical for the BYOK baseline sidecar if OpenAI keys are used.
5. **Conduct FTO search** before commercial launch of any feature that is the subject of a patent application.
