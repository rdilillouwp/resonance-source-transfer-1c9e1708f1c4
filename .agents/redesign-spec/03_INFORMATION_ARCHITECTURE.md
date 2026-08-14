# 03 — New Information Architecture

This is a ground-up navigation model. Current routes may continue to exist for compatibility even when their content becomes reachable through a simpler hierarchy.

# Public website
Primary top navigation:
- **How it works**
- **Compare**
- **Benchmarks**
- **Pricing**
- **Sign in**
- Primary CTA: **Try RESONANCE**

Footer / secondary navigation:
- Reviews
- FAQ
- Verification
- Privacy
- Terms
- AI disclosure
- Patent/IP information where appropriate

The public site should explain value before architecture.

# Signed-in product
Primary product navigation:
- **Analyze**
- **Compare**
- **History**
- **Account**

Secondary/contextual access:
- Memory/context settings under Account or contextual analysis controls
- Personal analytics from History/Account rather than a permanent top-level destination unless usage proves otherwise
- Verification/certificates from relevant run/result/profile views

Do not create a fictional Projects feature merely because it appears in concept art. Use only capabilities that exist or are separately approved.

# Analyze
Default view:
- question/input area
- file attachment
- simple depth control: Auto by default
- remaining runs/credits if relevant
- **Analyze** button
- visually separate **Compare instead** option

Advanced analysis settings are collapsed.

# Compare
First-class dedicated mode.

Step 1: choose comparison structure
- 2-way
- 3-way

Step 2: choose provider/model(s)
- RESONANCE is always present
- one external participant for 2-way
- two external participants for 3-way

Step 3: enter one shared prompt / attach shared evidence

Step 4: Run comparison

Result: summary winner + dimension scorecard + side-by-side answers + full methodology.

# Admin — owner-first navigation
Default admin navigation:
1. **Overview**
2. **Runs**
3. **People**
4. **Quality**
5. **Money**
6. **Business**
7. **System**

## Overview
Answers: Is RESONANCE healthy? What needs my attention today?

## Runs
All analyses/sessions, search, failures, user-reported issues, run details, output bundles.

## People
Users, invites, access requests, API access requests, NDA status, permissions.

## Quality
Benchmarks, live evaluation, score trends, model comparisons, evidence/conflict quality, failure patterns, certificates when quality-relevant.

## Money
Revenue/plan/credit information available to the admin plus AI/provider cost, usage, cost per run, overages, API keys where billing-related.

## Business
IP assessment, patent panel, outreach/business documents, downloadable strategic materials.

## System
Plain-English system health and configuration.

Inside System, a clearly separated **Advanced technical tools** area may contain:
- Resolver Telemetry
- ADES Monitor
- coalescing details
- live-input telemetry
- schema internals
- hardening/security internals
- benchmark harness
- test run
- raw provider diagnostics
- raw mirror-drift/receipt/archive tools

The owner should not be required to inspect these unless Overview or System Health says something needs attention.

# Route compatibility
Do not break existing deep links unnecessarily. Existing routes can:
- render redesigned views directly, or
- redirect to the relevant redesigned section while preserving intent.

Any route migration must retain aliases/redirects for current links.
