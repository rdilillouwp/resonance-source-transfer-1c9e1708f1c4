---
name: SynthesisInput field is originalUserInput not userInput
description: The field name on SynthesisInput is originalUserInput; writing userInput causes a TypeScript error; sanitization at synthesizeFinalAnswer entry must use originalUserInput
---

## Rule

The `SynthesisInput` type uses `originalUserInput` as the field name for the raw user query. It is NOT `userInput`.

**Why:** Early code that constructed `SynthesisInput` used `userInput` (matching the Express request body field name). This caused a TypeScript error because the type declared `originalUserInput`. Sanitization logic at the entry point of `synthesizeFinalAnswer` must read and write `originalUserInput`.

**How to apply:**
- When building a `SynthesisInput` object: `{ originalUserInput: req.body.userInput, ... }` — note the field name difference.
- When reading user input inside `synthesizeFinalAnswer` for sanitization: `input.originalUserInput` not `input.userInput`.
- When adding new fields to `SynthesisInput`, use `original*` prefix for any passthrough of the raw request body to distinguish from processed/validated versions.
- Run `tsc --noEmit` after any change to `SynthesisInput` construction sites.
