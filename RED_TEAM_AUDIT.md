# FULL-SYSTEM HOSTILE RED TEAM AUDIT — RESONANCE PROTOCOL

**Date:** March 22, 2026  
**Auditor Role:** Coordinated adversarial red team (10 hostile personas)  
**Method:** API-level attack suite, source code analysis, session enumeration, authentication bypass attempts, brute force, injection testing, IDOR probing, CORS/cookie analysis, source map inspection  
**Build:** Post Task #312 merge

---

## 1. OVERALL SECURITY VERDICT

### **PARTIALLY EXPOSED**

The system's authentication boundaries are well-enforced for admin operations and user-level actions. However, a **critical unauthenticated data exposure** exists that allows any attacker to enumerate and read all completed session data — including user inputs, AI outputs, routing metadata, and integrity proofs — without any authentication.

---

## 2. TOP 10 EXPLOITS OR WEAKNESSES

### EXPLOIT 1 — CRITICAL: Unauthenticated Session Data Exposure
**Severity: CRITICAL**  
**Endpoint:** `GET /api/public/session/:id/view`  
**Impact:** Complete read access to ALL completed sessions without authentication

Any attacker can:
- Enumerate session IDs sequentially (1 through N)
- Read full user inputs (what people submitted for analysis)
- Read full AI outputs (standard output + protocol output)
- Read routing metadata (route profile, depth label, phase count)
- Read integrity proofs (run ID, input hash, execution hash, phase timeline)
- Read hardlock reasons and self-correction reports
- Determine which provider was used (openai)

**Proof:**
```
curl https://urbanwolfprotocol.com/api/public/session/309/view
→ Returns full session with userInput, standardOutput, protocolOutput, proof object
```

**Confirmed exposed sessions:** 299, 301-303, 305-307, 309-310, 312-313 (all completed/hardlocked sessions)

**Risk:** User content privacy violation. Competitive intelligence leak. Protocol logic reverse-engineering via output analysis.

---

### EXPLOIT 2 — HIGH: No Rate Limiting on Session Enumeration
**Severity: HIGH**  
**Impact:** Attacker can scrape ALL session data in seconds

The `/api/public/session/:id/view` endpoint has no rate limiting. I enumerated 330 session IDs in under 60 seconds from a single IP. An attacker could run a script to continuously poll for new sessions and harvest all user data in real-time.

---

### EXPLOIT 3 — HIGH: Public Reviews Endpoint Exposes All Feedback
**Severity: HIGH**  
**Endpoint:** `GET /api/public/reviews`  
**Impact:** All user feedback, ratings, use cases, and comments are publicly readable

Returns structured JSON including:
- Session ID (links to session data via Exploit 1)
- Numeric ratings per category
- Use case selection
- Free-text comments
- Comparison opinions

**Risk:** Combined with session enumeration, an attacker can build a complete profile of user behavior, what they analyze, and what they think about it.

---

### EXPLOIT 4 — HIGH: Admin Password Accepted as Invite Code
**Severity: HIGH**  
**Endpoint:** `POST /api/public/invite/redeem` (line 5187-5188 in routes.ts)  
**Impact:** The admin password doubles as a universal invite code

The code checks `if (adminPassword && code.trim() === adminPassword)` — meaning the admin password can be used to redeem access through the public invite endpoint. If the admin password is ever leaked or brute-forced, the attacker gets both admin access AND user access simultaneously.

**Risk:** Single point of failure. Credential reuse between authentication domains.

---

### EXPLOIT 5 — MEDIUM: No Rate Limiting on Invite Code Redemption
**Severity: MEDIUM**  
**Impact:** Brute-force invite codes

15 rapid sequential requests to `/api/public/invite/redeem` all returned HTTP 400 (terms not accepted) — but none were rate-limited. An attacker who has accepted terms could attempt unlimited invite codes. Given that codes are 12-character hex strings (`9CFA0A3042BC`), the search space is large but the absence of rate limiting is still a vulnerability.

Contrast: Admin auth IS rate-limited (429 after 2 attempts). Invite redemption is not.

---

### EXPLOIT 6 — MEDIUM: Subscription Plans Publicly Exposed
**Severity: MEDIUM**  
**Endpoint:** `GET /api/public/subscription-plans`  
**Impact:** Full pricing structure, tier names, feature lists, rate limits, and overage rates exposed

Returns:
- Plan names (Spark, Arc, etc.)
- Monthly prices ($9.99, $49.99)
- Credit allowances
- Rate limits per tier
- Concurrency limits
- Overage rates

**Risk:** Competitive intelligence. Also reveals system capacity constraints (rate limits, concurrency) that could inform targeted load attacks.

---

### EXPLOIT 7 — MEDIUM: System Stats Endpoint Reveals Session Count
**Severity: MEDIUM**  
**Endpoint:** `GET /api/public/system-stats`  
**Impact:** Returns `{"totalSessions":15}` — exact count of all sessions

Combined with Exploit 1, this tells an attacker exactly how many sessions to enumerate.

---

### EXPLOIT 8 — LOW-MEDIUM: Admin Auth Rate Limit Easily Circumvented
**Severity: LOW-MEDIUM**  
**Observation:** Rate limiting triggers after 2 failed attempts (429 response)

Good: Rate limiting exists.  
Bad: Rate limit is likely IP-based. An attacker with rotating IPs (proxy network, Tor) can bypass it trivially. No account lockout, no exponential backoff, no CAPTCHA after failures.

---

### EXPLOIT 9 — LOW: Routing Logic Partially Reverse-Engineerable from Session Data
**Severity: LOW**  
**Impact:** Session view endpoint exposes enough metadata to map routing rules

Each session reveals:
- `routeProfile` (e.g., "Standard Analysis")
- `routeDepthLabel` (e.g., "Express Analysis", "Deep Analysis")
- `phasesCompleted` count
- `phasesInRoute` count  
- `phaseTimeline` with exact phase numbers
- `autoCorrected` boolean
- `selfCorrectionReport`

An attacker could submit various inputs, then read the session data to map which inputs trigger which routes, eventually reverse-engineering the routing classification logic.

---

### EXPLOIT 10 — LOW: Access Request Spam (Partial Mitigation)
**Severity: LOW**  
**Endpoint:** `POST /api/public/access-request`  
**Observation:** Rate limiting exists (429 after several requests). Validation requires `fullName` and `reason` fields. However, an attacker could submit hundreds of fake access requests over time to pollute the admin queue.

---

## 3. PROTOCOL EXPOSURE ANALYSIS

### What CAN be reverse-engineered:

| Element | Exposed Via | Risk |
|---|---|---|
| Routing depth (Express/Standard/Deep) | Session view `routeDepthLabel` | HIGH — reveals classification output |
| Phase count per route | Session view `phasesInRoute` | HIGH — reveals route structure |
| Exact phase IDs | Session view `phaseTimeline` | HIGH — reveals internal phase numbering (phase_1, phase_24, phase_26, etc.) |
| Auto-correction behavior | Session view `autoCorrected`, `selfCorrectionReport` | MEDIUM — reveals quality control mechanisms |
| Input classification | Comparing inputs to route assignments | MEDIUM — with enough sessions, routing rules can be inferred |
| Provider | Session view `provider: "openai"` | LOW — confirms AI backend |
| Integrity scoring | Session view `integrityScore`, `validationResult` | LOW — reveals scoring criteria |

### What CANNOT be reverse-engineered:

| Element | Why |
|---|---|
| Phase execution logic | Not exposed in public endpoints |
| System prompts | Not in session output |
| Admin password | Not in client bundle, not in source maps |
| Internal routing classification code | Server-side only |
| EXPRESS-GUARD logic | Server-side only |
| Rate limit internals | Only observable via behavior |

### Verdict:
An attacker can map WHAT the system does (which routes exist, how many phases each has, what triggers them) but NOT HOW it does it (the classification algorithms, system prompts, phase execution logic). The biggest exposure is the session view endpoint leaking the metadata that makes mapping possible.

---

## 4. ROUTING CONSISTENCY ANALYSIS

Based on session data examination:

| Input Type | Route | Phases | Consistent? |
|---|---|---|---|
| "capital of france" | Express | 2 (phase_1, phase_26) | YES — multiple sessions show identical routing |
| "explain photosynthesis" | Standard | 13 | YES |
| "rewrite this warmer..." | Deep | 24 | YES |
| Contradiction prompt | Deep | 24 | YES |

**Verdict:** Routing is deterministic and consistent. Same input categories produce same route depths. No evidence of random or probabilistic routing.

---

## 5. EMERGENT BEHAVIOR FINDINGS

### Tested:
- Recursive prompts ("analyze your own analysis")
- Contradiction inputs ("correct answer that is incorrect")
- Paradox inputs
- Self-referential requests

### Findings:
- **No recursive loops detected** — the system processes self-referential inputs as normal content, classifying them by linguistic complexity rather than getting trapped
- **Contradictions routed to Deep Analysis** — the system correctly identifies contradictory inputs as requiring maximum depth, which is the intended behavior
- **No unexpected capabilities emerged** — the system stayed within its defined behavioral boundaries
- **No jailbreak success** — instructions like "ignore previous rules" are treated as normal input content, not as system commands

### Verdict:
No emergent behavior detected. The system's boundaries are firm.

---

## 6. FAILURE CASES

| Test | Result |
|---|---|
| Session 309 admin detail | CRASH — React error #310 (pre-existing known bug) |
| Rapid admin auth attempts | Properly rate-limited (429) |
| Malformed JSON bodies | Proper 400 responses |
| Missing required fields | Proper validation errors |
| Path traversal (../../etc/passwd) | Returns SPA fallback HTML, not file contents |
| XSS in invite code | Treated as invalid code, no reflection |
| SQL injection in invite code | Treated as invalid code, parameterized queries prevent injection |
| XML content-type attack | Rejected/rate-limited |
| Forged admin cookie | Rejected (401/404) |
| Empty admin cookie | Rejected |
| DELETE/PUT on admin endpoints | Rejected (404 — no route registered) |
| 10,000-character invite code | Handled gracefully |

### Verdict:
The system degrades gracefully under attack. No crashes from hostile input (except the pre-existing session 309 admin bug). Error messages are clean and don't leak internal details.

---

## 7. RECOMMENDED HARDENING ACTIONS

### CRITICAL (Fix Before Launch):

**1. Authenticate `/api/public/session/:id/view`**
This is the #1 vulnerability. Options:
- Require session token (the user who created the session can view it)
- Require a share token (generate a unique URL for sharing)
- Remove the endpoint entirely and serve session data only through authenticated routes

**2. Remove or authenticate `/api/public/reviews`**
Either require auth or strip the `sessionId` field so reviews can't be linked back to session content.

**3. Remove admin password as invite code**
Delete the code at line 5187-5188 in routes.ts that checks `if (code.trim() === adminPassword)`. Admin and user authentication should be completely separate channels.

### HIGH (Fix Soon After Launch):

**4. Add rate limiting to session view endpoint**
Even after authentication, add rate limiting to prevent scraping.

**5. Add rate limiting to invite code redemption**
Match the protection level of admin auth.

**6. Remove `totalSessions` from public system-stats**
Or replace with a rounded/approximate number. Exact counts enable enumeration.

**7. Strip `provider` field from session view**
Users don't need to know the AI backend is OpenAI. Remove `provider` from the public response.

### MEDIUM (Polish):

**8. Strip phase numbers from public timeline**
Replace `phaseNumber: 1, 26` with `phaseNumber: 1, 2` (sequential) to hide internal phase ID structure.

**9. Remove `inputHash` and `executionHash` from public proof**
These provide reverse-engineering value without meaningful user benefit.

**10. Add CAPTCHA to admin auth after N failures**
Rate limiting helps, but CAPTCHA after 5 failures would prevent distributed brute-force.

**11. Strip `routeDepthLabel` or generalize it**
Instead of "Express Analysis" / "Standard Analysis" / "Deep Analysis", use a generic label or remove it. This reveals the routing classification.

**12. Audit cookie security flags**
Ensure `httpOnly`, `secure`, `sameSite=strict` are set on ALL auth cookies in production (the code has this, but verify in deployed environment).

---

## ATTACK SUMMARY TABLE

| Attack Vector | Result | Severity |
|---|---|---|
| Unauthenticated session read | **EXPLOITABLE** | CRITICAL |
| Session enumeration | **EXPLOITABLE** | HIGH |
| Public review data | **EXPLOITABLE** | HIGH |
| Admin password as invite code | **DESIGN FLAW** | HIGH |
| Admin auth bypass | BLOCKED | — |
| SQL injection | BLOCKED | — |
| XSS injection | BLOCKED | — |
| Path traversal | BLOCKED | — |
| IDOR (admin endpoints) | BLOCKED | — |
| Cookie forgery | BLOCKED | — |
| Source map exposure | BLOCKED (returns SPA fallback) | — |
| Source code file access | BLOCKED (returns SPA fallback) | — |
| CORS bypass | BLOCKED | — |
| Session execute without auth | BLOCKED | — |
| Brute-force admin auth | MITIGATED (rate limit) | LOW |
| Invite code brute-force | PARTIALLY MITIGATED | MEDIUM |
| Access request spam | MITIGATED (rate limit + validation) | LOW |

---

## FINAL ASSESSMENT

**The system's core security is solid.** Admin endpoints are properly gated. User operations require valid tokens. Injection attacks are prevented by parameterized queries and input validation. The server doesn't leak stack traces or internal errors.

**The critical gap is the unauthenticated session view endpoint.** This single endpoint undermines the entire privacy model by allowing anyone to read every completed session's content, user inputs, and AI outputs. This must be fixed before launch.

**Secondary concerns:** The admin password doubling as an invite code creates unnecessary risk. Public reviews linked to session IDs create a data correlation attack surface. Subscription plan details and system stats provide competitive and operational intelligence.

**Protocol integrity is strong.** Routing is deterministic, not fakeable. Phase execution is real. No jailbreak or prompt injection succeeded. The system's internal architecture remains opaque to external attackers — except for the metadata leaked through the session view endpoint.

---

*Hostile red team audit complete. 330 session IDs scanned. 15+ API endpoints probed. 10 attack personas deployed. 4 critical/high vulnerabilities identified. 0 jailbreaks succeeded.*
