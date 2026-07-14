---
name: Publication delivery answer field
description: PublicResponse has two answer fields; the correct delivered body depends on resolutionApplied
---

# Publication Delivery — Correct Answer Field

**Rule:** When reading the delivered answer from `PublicResponse`, always check `presentation.resolutionApplied` first:

```typescript
const pres = publicResponse.presentation;
const deliveredAnswer = pres != null && pres.resolutionApplied
  ? pres.resolvedPublicAnswer
  : (publicResponse.answer ?? null);
```

**Why:** `PublicResponseCard.tsx` renders `presentation.resolvedPublicAnswer` when `resolutionApplied === true`, otherwise `answer`. Any downstream record of "what was delivered" (publication object, benchmark payload, receipts) must follow the same precedence or it will record the wrong body for resolution-applied sessions.

**How to apply:** Anywhere a "delivered answer" needs to be extracted from a `PublicResponse` object — publication objects, audit records, benchmark collectors, snapshot hashes.

**Trap:** `finalRendered` does NOT exist on `PublicResponse` (it only appears as a local variable name inside `public-response-for-session.ts`). A cast like `(publicResponse as Record<string, unknown>).finalRendered = x` writes to a phantom field and has no effect — the TypeScript TS2352 error that forces a double-cast (`as unknown as Record`) is the compiler signaling the field doesn't exist; fix by using the real fields, not by suppressing the error.
