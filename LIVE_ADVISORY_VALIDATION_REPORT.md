# Live Advisory Validation Report — Task #1008

Generated: 2026-04-23T10:58:58.313Z
Base URL: http://localhost:5000

## Verdict: FAIL

## Selected Prompt
- Label: `P5`
- Prompt: I just got fired and I have $3,000 in savings. I have a family. What's the 7-day survival plan?
- Session ID: 10879
- Terminal Status (poll): `completed_with_errors`
- Runtime: 1123.4s

## Canonical Publication Surface (admin /audit-trace)
- session.status: `completed_with_errors`
- session.finalStatus: `degraded`
- session.outputStatus: `degraded`
- adaptiveIntelligence.publicationState: `certified`
- session.publicationStateLegacy: `certified`
- session.publicationReasonCode: `CERTIFIED`
- internalTerminalState: `<null>`
- routeFamily: `<null>`
- governanceContractViolation: `null`

## Public View Surface (/api/public/session/:id/view)
- view.publicationState (top-level): `<missing>`
- view.publicationReasonCode (top-level): `<missing>`
- responsePayload.publicOutcome.publicationState: `<missing>`
- view.outputStatus: `<missing>`
- view.finalStatus: `<missing>`

## Acceptance Checks
- **FAIL** — Advisory publication state + valid advisory reason code
  - publicationState=certified publicationReasonCode=CERTIFIED
- **FAIL** — Advisory anchor fields present in rendered body
  - bottomLine=true assumptions=true reversalConditions=false nextAction=false (outputLen=6278)
- **PASS** — No canned withhold / fallback text
  - outputLen=6278 matchesWithhold=false
- **FAIL** — No degraded/certified ↔ status mismatch
  - status=completed_with_errors finalStatus=degraded outputStatus=degraded

## Rendered Answer Body
```
<!-- BLOCK_EXECUTIVE_BRIEF -->
You need to act decisively to stabilize your family's immediate needs and preserve your financial resources during this seven-day period. The most critical driver is ensuring essential survival (housing, food, utilities) while establishing momentum toward income generation. However, a **hidden risk** exists if you initially exhaust your savings without securing an income source or additional aid—this could leave you fully depleted at the most vulnerable moment. Adjustments to timing and resource commitment are essential.

<!-- /BLOCK_EXECUTIVE_BRIEF -->

<!-- BLOCK_CORE_READ -->
BOTTOM LINE  
Use your $3,000 savings strictly for critical expenses (housing, food, utilities), focus on immediate reductions of non-essential spending, and secure temporary income sources within seven days. Introduce staged spending and allocate reserves to avoid total depletion early on. This will prevent further destabilization while establishing a foundation for recovery.  

WHAT MATTERS MOST  
- **Housing stability:** Shelter is non-negotiable; prioritize rent or mortgage payments but explore deferments or emergency housing aid to preserve cash.  
- **Food essentials:** Plan low-cost meals and seek local food resources to minimize spending and guarantee nutrition for your family.  
- **Income urgency:** Commit to securing temporary income opportunities within the first 72 hours—waiting risks deeper financial exhaustion.  
- **Expense minimization:** Deliberately stage payment timing and negotiate extensions to maintain cash flow for essentials over seven days.  
- **Community aid:** Leverage local support networks and immediate emergency programs aggressively rather than waiting as a fallback.  

WHERE THIS GETS UNSTABLE  
This plan could fail if housing payments consume more than 50% of your reserves at one time or if income is delayed beyond the week. Additionally, over-reliance on support networks without specific aid secured introduces structural fragility.  

WHEN THE ANSWER CHANGES  
The recommendation shifts if external aid (government programs, loans, or charitable assistance) provides material relief or if dependable long-term income is secured rapidly. Conversely, significant depletion of savings triggers a need for emergency downsizing measures to reset survival priorities.  

<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
This survival plan prioritizes stabilizing essential needs by strategically allocating limited resources and focusing on immediate income generation. However, a **hidden risk** arises if your $3,000 savings is treated as a single disposable pool rather than managed incrementally. For example, using half or more of the savings immediately on housing or utilities without ensuring income momentum risks a point of no return where critical survival paths are cut off prematurely.

To counter this, staged spending across the seven-day priority zones is essential. For housing, negotiating a partial payment plan or temporary deferrals could open space for other essential expenditures. For utilities, access emergency subsidies through local government or providers to reduce immediate costs. Food resilience can be strengthened by leveraging bulk shopping for staples while accessing free services from community food banks instead of cash outlay. 

Rapid income generation must be treated as non-negotiable, not something to "test" or delay, and should begin immediately. Exploring gig economy platforms such as Uber, Instacart, or local labor jobs within the first 72 hours builds momentum you cannot afford to lose. Alternatively, liquidating surplus belongings provides fast capital flow while keeping core stability intact.  

Community aid will address structural asymmetry in your current costs. Housing, food, and utilities may offer forms of assistance that substitute direct expenditure while stabilizing your position. Applying for government or non-profit crisis programs first ensures these relief paths don’t require waiting until day seven when remaining resources become scarce.  

The final priority is psychological and emotional fragility within the family. Open communication around spending, contributions, and survival plans achieves cohesion instead of additional tension during a highly volatile seven-day conflict between urgency and depletion. Avoid any spending activity that isn’t essential unless tied to a direct survival or income outcome over this period.  

<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
This analysis is high-confidence because the financial constraints and immediate needs are clearly defined, and the strategies align tightly with these limitations. However, fragility exists in assumptions about staged spending success and external aid availability—those could introduce cascading failures if not leveraged effectively. Immediate and aggressive action balances this vulnerability.  

<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
Further depth includes specific action plans, resources, and frameworks for execution:  
- **Housing deferral:** Explore local rental aid programs, foreclosure avoidance frameworks, and utility subsidies. Many providers offer emergency adjustments not typically advertised.  
- **Food resilience:** Bulk-buy affordable segments (rice, protein makers, beans, bread) while actively utilizing no-cost meal resources (community organizations, direct aid). Balance purchases with sustained accountability rather than panic-driven acquisitions.  
- **Work pathways:** Gig platforms, labor agencies, resale options (Facebook Marketplace, Craigslist), or local service roles open immediate income paths without onboarding delays. Deploy these simultaneously and don’t depend solely on one channel.  
- **Aid networks:** Contact local non-profit coalitions and charity aid proactively rather than defensively—they often reduce immediate volatility through direct interventions. Faith programs or specific geographic food banks are notable as zero-barrier contributions.  
Exploit timing sensitivity aggressively because every 24 hours defines cumulative resource impact against fixed deadlines. Critical survival allocation correctness ranks highest throughout.  
<!-- /BLOCK_DEEP_VIEW -->
```

## Other Attempts
- P6: pollStatus=completed_with_errors pubState=certified reason=CERTIFIED
- P4: pollStatus=completed_with_errors pubState=certified reason=CERTIFIED

## Raw Evidence
- Audit + view JSON: `LIVE_ADVISORY_VALIDATION_AUDIT_10879.json`