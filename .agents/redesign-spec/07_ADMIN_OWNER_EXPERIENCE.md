# 07 — Admin: Owner-First Experience

## Target user
The default admin interface must be understandable to a business owner who is **not a software engineer**.

The owner should not need to know what resolver telemetry, coalescing, schema drift, phase routing, ADES, or an internal harness means in order to operate the product.

## Admin principle
> The system should interpret the system for the owner.

Do not make the owner monitor every subsystem. Surface an issue when it requires attention.

# Overview
The opening screen must answer five questions:
1. Is RESONANCE working?
2. Does anything need me?
3. Are people using it?
4. Are answers performing well?
5. What is it costing / earning where data exists?

## Top status
Example:
**Everything is running normally**
`342 analyses · 81 active users · 94% successful completion · $146 estimated AI cost`

Use only metrics actually available. Never invent revenue/profit metrics.

## Needs your attention
This is the most important owner panel.

Translate technical events into action language.

Examples:
- `2 people are waiting for access` → **Review access requests**
- `1 user reported a problem with an answer` → **View the run**
- `Quality dropped on strategy questions` → **See what changed**
- provider outage → **Comparison provider is unavailable**

If nothing needs attention:
**Nothing needs your attention right now.**

## Supporting cards
Keep the number low. Suggested:
- Analyses
- Active users
- Completion/success rate
- Estimated AI cost
- Quality summary

# Runs
Combine the operational tasks around individual analyses.

Default columns/cards:
- question/title
- user
- Analyze / Compare
- time/date
- status
- runtime
- issue indicator

Search should accept ordinary identifiers: question text, user/email, run/session number.

Run detail should start with a human summary. Technical phase trace is a secondary section.

# People
Consolidate:
- users/access
- invite codes
- access requests
- API requests
- NDA status
- permissions

A person profile should be understandable at a glance.

# Quality
This is the owner's answer-quality center.

Default view should emphasize:
- current quality score/trend where available
- benchmark win/loss summary
- evaluation trend
- recurring failure patterns
- model/provider comparison performance
- withhold/release quality signals translated into plain English

Technical subsections may contain:
- benchmark failure patterns
- certificates
- evidence conflicts
- ADES details
- evaluator detail
- coalescing if genuinely quality-related

But these should not become nine equal-weight tabs on the opening screen.

# Money
Group financial/usage concerns:
- AI/provider cost
- cost per analysis
- token/usage costs
- plans/pricing management
- credits/run packs
- overages
- API key/provider billing controls where applicable

If revenue is not available in the current backend, do not invent it.

# Business
Group business/IP material:
- IP Assessment
- Patent Panel
- outreach templates
- strategic downloads/reports

# System
Default system screen uses plain-English health:
- Application
- AI providers
- Data/storage
- Security/protection
- Background processing

Each area should say Normal / Needs attention / Down, with a short explanation.

Then:
**Advanced technical tools**

Only here expose the full engineering tooling.

# Current admin content mapping
The current product contains major areas including:
- Dashboard
- Sessions
- Cost & Speed / Operations
- Resolver Telemetry
- Insights
- Intelligence
- Downloads
- Benchmarks
- Live Evaluation
- IP Assessment
- ADES Monitor
- Patent Panel
- People & Access
- Issue Reports
- Billing
- Settings
- Hardening
- Benchmark Harness
- Outreach
- Test Run

Do not delete a functional area merely because it loses a top-level nav entry. Rehome it.

# Plain-language copy rule
Every owner-facing technical status must answer:
- What does this mean?
- Is it good or bad?
- Do I need to do anything?

If the owner needs a glossary before they can answer those questions, the design is not complete.
