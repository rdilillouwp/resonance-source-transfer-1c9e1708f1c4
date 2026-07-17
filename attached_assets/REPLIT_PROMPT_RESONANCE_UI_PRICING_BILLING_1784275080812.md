# Replit Agent Prompt — RESONANCE Landing Page, Wheel, Claims, Pricing, and Billing

You are editing the production RESONANCE codebase in this Repl. Do not return only a plan, mockup, or suggestions. Inspect the current implementation, make the edits, add migrations and tests, run the relevant checks, and then report exactly what changed and what remains blocked by external configuration.

## Core rule

Preserve the real RESONANCE runtime. The wheel is not decorative: it is wired to live execution state, retries, hardlocks, synthesis, validation, completion, and phase progress. Keep that behavior intact and make the UI explain it correctly. Do not replace it with a fake animation, generic progress spinner, static illustration, or prerecorded sequence.

Do not expose chain-of-thought, private prompts, validators, internal phase descriptions, retry logic, or hidden runtime architecture to public users. Public users should see accurate functional stages. Admin users may retain detailed internal diagnostics.

Do not publish a product claim unless the code actually supports it. Never “solve” a mismatch by changing copy to sound convincing while leaving the underlying behavior false.

## Locked product and design decisions

These decisions are final. Do not substitute different choices:

1. Keep the main brand promise: **“AI that doesn't tell you what you want to hear. It tells you what holds up.”**
2. Landing-page order: **hero → large live-wheel section → structured-report preview**.
3. The wheel is a primary product centerpiece and becomes fully live during an actual run.
4. Public wheel labels use plain-language functional stages; exact internal phase details are admin-only.
5. Replace nine equal-weight feature cards with three primary pillars and expandable technical details.
6. Promise a structured decision report whose sections vary by question and outcome; do not guarantee that the same seven optional sections appear in every result.
7. Use precise verification language: every output is checked before release; selected high-impact claims may be checked against current sources; unresolved issues lower confidence or can cause withholding.
8. Describe the present proof system as a **tamper-evident RESONANCE verification record**, not “independently cryptographically verifiable.”
9. Describe prior-run memory conditionally and accurately. Never claim measured accuracy improvement without benchmark evidence.
10. On pricing, credits remain the primary unit, but explain exactly what credits buy.
11. Keep branded plan names and add plain-language subtitles:
    - **Spark — Personal**
    - **Arc — Professional**
    - **Resonance — Team**
12. Preserve the current mode model—Spark has Focused; Arc and Resonance have Focused plus Full Protocol—and give Resonance at least one real, server-enforced premium capability.
13. Support both:
    - true recurring monthly subscriptions; and
    - one-time 30-day passes.
14. Overage behavior:
    - recurring subscribers may opt in to automatic overages only with a separately approved, valid billing instrument;
    - pass users and subscribers without approved automatic overages hard-stop and purchase an explicit top-up.
15. Keep runtime estimates only after cleaning the data and show defensible “Typical runtime” statistics.

## First: inspect before editing

Search the current repo rather than assuming paths are unchanged. The last audited version used these files:

- `client/src/components/home/runtime-overview.tsx`
- `client/src/components/resonance/ResonanceWheel.tsx`
- `client/src/components/resonance/wheelState.ts`
- `client/src/components/resonance/wheelConfig.ts`
- `client/src/components/resonance/PhaseDetailPanel.tsx`
- `client/src/pages/public/home.tsx`
- `client/src/pages/public/pricing.tsx`
- `client/src/pages/public/privacy.tsx`
- `client/src/pages/public/ai-disclosure.tsx`
- `server/v1-routes.ts`
- `server/routers/billing.ts`
- `server/lib/paypal-service.ts`
- the runtime-stat hook and its server endpoint/query
- the database schema and migration system

Before changing anything, locate the current equivalents and identify existing tests, data-testids, API contracts, migrations, billing status fields, proof export code, queue/priority code, and admin/public role boundaries.

---

# A. Landing-page implementation

## A1. Hero

Keep the existing brand aesthetic and the primary headline:

> AI that doesn't tell you what you want to hear. It tells you what holds up.

Use this supporting copy or an extremely close semantic equivalent:

> Every output goes through post-generation checks before release. Unresolved issues lower confidence or can cause the result to be withheld.

Keep **CHECK YOUR THINKING** as the primary CTA. Do not turn the landing page into a generic SaaS template.

## A2. Wheel immediately after the hero

Make the wheel the first major visual section after the hero and larger/more prominent than it is now.

Use a heading such as:

> See the analysis as it happens

Use explanatory copy such as:

> During a run, the wheel reflects the system's live execution state—including progress, conflict resolution, retries, validation, and report preparation.

On the landing page before a run, use a clearly identified idle/preview mode. It may have subtle ambient motion, but it must not fake completed phases, fake percentages, or a fake active analysis. Remove the hard-coded fake 36-phase pending run. The UI should say that the wheel becomes live when an analysis starts.

During a real analysis, preserve all existing live behavior, including:

- current phase/state progression;
- completion ratios;
- retries;
- timeouts;
- skips;
- hardlocks;
- synthesis lock/handoff;
- completion ignition;
- progress arc and rotation behavior.

## A3. Public-safe wheel stages

Map internal execution nodes into these public functional stages:

1. Understanding your input
2. Testing alternatives
3. Checking evidence
4. Resolving conflicts
5. Validating the result
6. Preparing your report

The mapping must come from live route/runtime data, not stale hard-coded protocol labels. Prefer a `publicLabel`/public-stage field or a dedicated mapper. Public label precedence must be live public-safe data first. Do not let legacy static labels override the current runtime label.

Public users may see stage name, status, and a short plain-language explanation. They must not see exact internal phase numbers, private phase names, internal descriptions, validators, prompts, retry internals, or hidden architecture. Admins may retain the detailed panel.

Fix any legend/instruction text so it describes the click behavior that actually occurs.

## A4. Structured-report preview after the wheel

Use this promise:

> Every completed analysis is delivered as a structured decision report—not a chat transcript.

Then say:

> Depending on the question and outcome, your report can include:

Show the existing useful report concepts, clearly marked as possible sections rather than a guaranteed fixed schema:

- Answer
- Confidence
- Why
- What weakens it
- What you may be getting wrong
- What would change it
- What I need from you

If the runtime currently has multiple report families, do not force them into a false universal seven-field contract. Preserve the actual renderer and explain the conditional structure truthfully.

## A5. Three primary pillars

Replace the nine equal-weight cards with three primary sections/cards. Put technical details inside accessible accordions/disclosures under each pillar.

### Pillar 1 — Challenge the question

Use code-supported wording:

> Flags contradictions, hidden assumptions, and missing context while you type so you can strengthen the question before running.

For complex decisions, explain that RESONANCE constructs and challenges competing hypotheses before selecting—or withholding—a leading answer. Do not imply every trivial run uses the same deep route.

### Pillar 2 — Check the evidence

Use code-supported wording:

> When a question depends on current external evidence, RESONANCE can retrieve current web and academic sources and use them during analysis.

> Selected high-impact claims can be checked against external sources.

> The runtime detects contradictions across evidence and analytical stages, then repairs, downgrades, or withholds when unresolved.

Do not say “nothing passes through unverified,” “every conclusion is externally verified,” or “every claim is scored” unless the code is changed to make those statements literally true.

### Pillar 3 — Show what could break the answer

Use code-supported wording:

> Every result includes an explicit confidence posture and the assumptions, unknowns, and failure points behind it.

> When there is not enough defensible signal, RESONANCE can withhold a conclusion and tell you what is missing.

## A6. Technical trust details

Move advanced proof and governance details below the main user-facing explanation.

Use this proof wording:

> Eligible completed runs include a tamper-evident RESONANCE verification record.

> Use Verify to confirm that the stored result matches the record issued by RESONANCE.

Do not use “independently verifiable” unless asymmetric signatures and public verification material are actually implemented.

Use this adaptive-memory wording:

> For eligible member accounts, prior validated runs can inform risk checks and confidence calibration. Current evidence always takes precedence.

Remove unsupported universal “bias detection” language. Replace it with:

> Contradiction, assumption, and evidence-quality checks

## A7. Privacy and AI disclosure consistency

Update the public Privacy and AI Disclosure pages so they do not contradict the product:

- Do not say RESONANCE can never access real-time/post-cutoff information if conditional web/academic retrieval exists.
- Explain that current external retrieval is conditional on the question, route, configuration, and provider availability.
- Use this privacy wording:

> We do not sell submitted content. It is stored for your account and sent only to service providers needed to run the analysis, as described in the Privacy Policy.

Use “private to your account,” not the absolute “private only to you.”

---

# B. Pricing-page implementation

This is a pricing page, not a second landing page. Keep the headline:

> Use this when getting it wrong would cost you.

Do not add a long generic product explainer. Explain only what a buyer needs to compare plans, modes, credits, billing types, and limits.

## B1. One shared protocol-tier registry

The frontend currently knows stale tiers while the backend uses `focused` and `full_protocol`. Fix this structurally.

Create one shared registry (for example `shared/protocol-tiers.ts`, adapted to the repo structure) and import it wherever needed. It must define at least:

- slug;
- public label;
- credit cost;
- short plain-language description;
- optional phase/routing metadata where appropriate.

Canonical values:

- `focused` → **Focused Analysis** → **2 credits**
- `full_protocol` → **Full Protocol** → **6 credits**

Do not duplicate tier labels/costs in frontend and backend. Remove legacy `lite`, `standard`, `full`, and `verification` UI rows unless a real current tier exists. Fix stale API defaults from `standard` to a validated current tier—prefer requiring an explicit tier, otherwise default to `focused`.

Acceptance condition: no user can see raw slugs, `(? cr)`, empty legacy rows, or stale tier names.

## B2. Explain credits before the cards

Add a compact “How credits work” section:

- **Focused Analysis — 2 credits:** targeted questions and faster decisions.
- **Full Protocol — 6 credits:** complex or high-stakes questions requiring deeper multi-stage analysis.

Credits remain the primary pricing unit, but each plan must also show an approximate maximum number of analyses per billing period:

- Spark: up to 2 Focused analyses, with 1 credit remaining.
- Arc: up to 25 Focused or 8 Full Protocol analyses, or a mix.
- Resonance: up to 100 Focused or 33 Full Protocol analyses, or a mix.

Use “up to” and explain that mixed usage changes the count.

## B3. Plan names, subtitles, and purpose

Use:

### Spark — Personal

- 5 credits per month/pass
- Focused Analysis only
- best for occasional use
- 5 requests/minute
- 1 concurrent run
- $1.50 per overage credit for eligible subscribers

### Arc — Professional

- 50 credits per month/pass
- Focused Analysis and Full Protocol
- best for professionals using both modes
- 15 requests/minute
- 3 concurrent runs
- $1.20 per overage credit for eligible subscribers
- keep the **Popular** badge

### Resonance — Team

- 200 credits per month/pass
- Focused Analysis and Full Protocol
- best for team/high-volume use
- 30 requests/minute
- 5 concurrent runs
- $0.80 per overage credit for eligible subscribers
- dedicated support
- lowest included cost per credit
- keep the **Best Value** badge, but explain that it means the lowest included cost per credit and best overage rate
- include the real premium capability defined below

Do not state a seat count or collaboration workflow unless it is implemented and enforced. If the existing organization/member model is not sufficient for a genuine team claim, implement the minimum server-enforced team access required or use **Team / High Volume** without inventing seat features.

## B4. Resonance-only premium capability

Do not invent a fake third reasoning mode or revive a stale “Verification tier.” Arc and Resonance continue to share the same two analysis modes.

Implement a genuine, server-enforced **Extended Verification Bundle** for the Resonance plan. It should build on the existing proof/export system and include only public-safe information, such as:

- verification-record status;
- issued-at/run identifier;
- input/execution hash information already safe for public export;
- claim-check/evidence summary where available;
- confidence/withholding state;
- public-safe audit summary;
- downloadable export.

It must not expose hidden prompts, chain-of-thought, exact private phase internals, or admin-only diagnostics.

All eligible plans may retain the standard tamper-evident verification record. The extended bundle is the Resonance-only premium capability and must be checked on the server, not merely hidden in the UI.

If “priority processing” remains on Resonance, verify that it is actually enforced in queue/scheduling logic. If it is not enforced, either implement a tested plan-aware priority mechanism or remove the claim.

## B5. Card hierarchy

Each card should show, in this order:

1. plan name + subtitle;
2. billing-type price;
3. credits;
4. approximate analyses;
5. available modes with plain-language descriptions;
6. who it is for / upgrade reason;
7. premium capability/support;
8. expandable **Technical limits** containing rate limit, concurrency, and other API details.

Do not make rate limits and concurrency the main reason to choose a plan. Do not require hover tooltips to understand a mode or credit cost.

## B6. Comparison table

Rebuild the comparison from current shared data. Customer-value rows first, technical rows second. Include at least:

- credits;
- approximate Focused analyses;
- approximate Full Protocol analyses;
- Focused availability;
- Full Protocol availability;
- standard verification record;
- Extended Verification Bundle;
- support level;
- overage eligibility/rate;
- rate limit;
- concurrency.

No duplicated card copy, blank rows, raw slugs, or dead legacy tiers.

---

# C. Billing implementation

This is a correctness and trust requirement, not only a UI change.

## C1. Separate billing products

Support two clearly different purchase paths:

### Monthly subscription

- True PayPal recurring subscription using PayPal's subscription/billing-plan APIs, not a one-time Checkout Order mislabeled as a subscription.
- Auto-renews until cancelled.
- Monthly credits are granted/reset only from verified successful subscription payment lifecycle events—not merely because 30 days elapsed during an API request.
- Show renewal date and subscription status.

### 30-day pass

- One-time PayPal Order/Capture.
- Same plan credits and limits for 30 days unless current business configuration specifies a different pass price.
- Does not auto-renew.
- Expires at a clear date.
- Never uses automatic overages; hard-stop and offer top-ups.

Add a clear UI toggle or selector: **Monthly subscription** / **30-day pass**. Pricing must come from server/DB configuration. Do not hard-code a fake discount. If no separate pass price exists, default the pass price to the configured monthly price while keeping it a separate product type.

## C2. Data model and migration

Inspect the existing schema and create a real migration using project conventions. Do not keep storing a PayPal Order ID in a field that claims to be a subscription ID.

Use separate, correctly named fields/entities for concepts such as:

- billing mode (`subscription` or `pass`);
- PayPal subscription ID;
- PayPal order/capture ID;
- billing status;
- current period start/end;
- pass expiration;
- auto-overage opt-in;
- approved vaulted billing token/instrument, if supported;
- provider event/idempotency IDs.

Adapt names to the existing schema. Preserve existing users safely. Treat existing one-time-order “subscriptions” as legacy paid access/passes for the remainder of their current period; do not silently reinterpret an Order ID as a recurring Subscription ID and do not grant a free recurring renewal.

## C3. PayPal correctness

- Do not invent credentials, product IDs, billing-plan IDs, or vault tokens.
- Add required environment variables to the environment manifest/documentation.
- Keep purchase actions disabled with a precise configuration message when required PayPal configuration is absent.
- Verify PayPal webhook signatures.
- Process webhooks idempotently.
- Handle activation, successful payment, failed payment, suspension, cancellation, expiration, and refunds where applicable.
- Do not grant credits or dispatch a paid run before payment authorization/capture is confirmed.
- Do not swallow a payment failure and continue as though payment succeeded.
- A PayPal subscription ID by itself is not authorization for arbitrary overage charges. Automatic overages require a separately approved reusable billing instrument/vault flow and explicit user consent.

If live credentials are unavailable in the Repl, implement the integration behind configuration, add mocked contract tests, and keep the production-facing action disabled until configuration is valid. Do not fake a successful live payment.

## C4. Automatic overages and top-ups

Default `autoOverageEnabled` to false.

For recurring subscribers:

- provide an explicit consent control describing the rate and behavior;
- enable automatic overages only when consent is recorded and a valid reusable payment instrument is present;
- charge first or obtain a confirmed authorization before granting overage credits and dispatching the run;
- if the charge fails, do not grant credits and do not start the run;
- allow the user to turn automatic overages off.

For pass users and subscribers without approved automatic overages:

- hard-stop when credits are insufficient;
- show the exact credits required and current balance;
- offer an explicit top-up purchase using the existing credit-pack system or a corrected equivalent;
- grant top-up credits only after confirmed capture.

Update pricing, account, terms, and checkout copy so it accurately distinguishes subscription renewal, pass expiration, optional auto-overages, and top-ups.

---

# D. Runtime estimates

Keep runtime estimates, but make them statistically defensible.

Update the server query and UI so that:

- statistics are grouped separately for Focused Analysis and Full Protocol;
- only successfully completed, delivered, non-test, non-admin runs are considered;
- exclude abandoned, timed-out, hardlocked, stalled, retried, or otherwise invalid/pathological runs;
- duration must be positive and within the runtime's legitimate timing budget;
- require a configurable minimum clean sample size, default 20;
- show median (p50) through upper percentile (p90), not raw minimum/maximum;
- show sample size in small text;
- label the result **Typical runtime**;
- hide the runtime row entirely when the sample is insufficient or data quality is invalid;
- never show absurd multi-thousand-minute values.

Use existing timeout/timing-budget constants where possible rather than inventing arbitrary outlier limits.

---

# E. Accessibility, responsive behavior, and visual constraints

- Preserve the dark RESONANCE/terminal visual language, Orbitron/mono hierarchy, cyan/gold accents, and existing sidebar shell.
- Improve hierarchy and whitespace; do not replace the product with a generic bright SaaS design.
- Ensure keyboard access, visible focus states, semantic headings, accessible accordions, descriptive button text, and `aria` labels where needed.
- No core information may depend on hover.
- Verify at approximately 1440px, 1024px, 768px, and 390px widths.
- Preserve useful existing `data-testid` values where possible; update tests where structure intentionally changes.

---

# F. Tests and validation

Add or update tests for at least:

## Wheel

- public-safe label mapping;
- admin vs public detail visibility;
- dynamic route length;
- no hard-coded 36-phase fake run;
- current phase advancement;
- completion ignition;
- retry state;
- hardlock state;
- synthesis lock/handoff;
- center-click/legend behavior.

## Claims/UI

- exact approved claim strings or semantic assertions;
- no banned absolute claim strings such as “nothing passes through unverified,” “every claim is scored,” or “improves its own accuracy”;
- privacy and AI disclosure consistency.

## Pricing

- shared tier registry is the single source of truth;
- `focused` renders as Focused Analysis, 2 credits;
- `full_protocol` renders as Full Protocol, 6 credits;
- no `? cr`, raw slugs, legacy rows, or empty comparison rows;
- correct analysis-count math;
- Extended Verification Bundle is enforced server-side for Resonance only;
- technical limits remain available but secondary.

## Billing

- recurring subscription path does not use a one-time Order as the subscription record;
- 30-day pass uses one-time capture and expires correctly;
- webhook signature and idempotency handling;
- credits are not granted before confirmed payment;
- no clock-based free monthly renewal;
- automatic overage requires opt-in plus valid reusable billing authorization;
- failed overage payment blocks credit grant and run dispatch;
- pass/no-opt-in users receive a top-up-required response;
- legacy billing records migrate safely.

## Runtime stats

- invalid statuses excluded;
- p50/p90 calculation;
- sample threshold;
- separate tier groups;
- hidden output on insufficient data;
- pathological durations excluded.

Run the repo's relevant unit tests, targeted runtime tests, billing tests, typecheck, and production build. Do not delete or weaken tests to obtain a green result. If there are pre-existing failures, identify them separately and show that your changes did not introduce new failures.

---

# G. Completion report

When finished, provide:

1. a concise summary of the implemented user experience;
2. every changed file;
3. every migration and new environment variable;
4. the exact tests/checks run and their results;
5. any item that remains disabled because external PayPal configuration is missing;
6. screenshots or rendered previews of the landing page and pricing page at desktop and mobile widths;
7. confirmation that public users cannot see internal phase details;
8. confirmation that no credits are granted and no paid run starts before confirmed payment/authorization.

Do not declare the work complete if billing is still a one-time order masquerading as a recurring subscription, if the pricing page still exposes raw tier slugs, if the wheel is fake/static, or if unsupported absolute claims remain anywhere in the public UI.
