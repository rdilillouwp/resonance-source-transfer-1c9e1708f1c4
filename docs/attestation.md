# Provider receipt attestation

Every successful upstream model call this runtime makes is recorded as a
**provider receipt** on the corresponding phase's audit entry under
`details.providerReceipts`. Receipts come in three forms, one per provider:

| Provider  | Receipt format                       | How it is verified independently |
|-----------|--------------------------------------|----------------------------------|
| OpenAI    | `openai:req:<x-request-id>` or `openai:resp:<body-id>` | Submit the id to OpenAI's request-log lookup. |
| Anthropic | `anthropic:req:<request-id>` or `anthropic:resp:<body-id>` | Submit the id to Anthropic's request-log lookup. |
| Gemini    | `gemini:req:<x-goog-request-id>` if the upstream header was returned, otherwise `gemini:resp-sha256:<hex>` | Header form: ask Google. Content-bound form: re-hash the persisted raw response body (see below). |

OpenAI and Anthropic surface a stable upstream request id in their response
headers, so the receipt is self-attesting via the provider's own logs.

Gemini does **not** surface a stable upstream request id, so when the
`x-goog-request-id` / `x-request-id` header is absent the runtime synthesizes
a content-bound receipt of the form

    gemini:resp-sha256:<sha256(rawResponseBody hex)>

By itself a content-bound hash is only a self-asserted claim — anyone can
write any hex string. To make it a true cryptographic attestation that an
external auditor can re-run, the runtime persists the **raw upstream
response body** alongside each content-bound receipt under the same audit
entry's `details.providerReceiptBodies` map (keyed by receipt string). The
auditor then re-hashes the stored body and confirms the result matches the
recorded receipt.

## How an external auditor verifies Gemini receipts

The runtime ships a re-verification script that performs the audit
end-to-end against the live database:

    npx tsx scripts/verify-gemini-receipts.ts --session <id>
    npx tsx scripts/verify-gemini-receipts.ts --all

For every phase audit entry on the target session(s), the script:

1. Reads `details.providerReceipts` and filters to receipts that begin with
   `gemini:resp-sha256:` (content-bound Gemini receipts only — header-id
   receipts are verified via the provider's own logs, not by re-hashing).
2. Looks up the corresponding raw response body in
   `details.providerReceiptBodies[receipt]`.
3. Computes `sha256(body)` and compares the lowercase hex digest against
   the hex suffix recorded in the receipt.
4. Reports `OK` when the digests match, `SKIP` (`oversize_skipped`) when
   the body was above the per-row storage cap and replaced with a
   truncation marker, or one of `missing_body` / `mismatch` /
   `malformed_receipt` when verification fails. The exit code is `0` when
   every checked receipt either verifies or is `oversize_skipped`; `1` if
   any non-skipped failure is reported.

## Body size cap (Task #864)

To keep the audit log table from growing unboundedly on long Gemini
sessions, persisted bodies are capped at `PROVIDER_RECEIPT_BODY_CAP_BYTES`
(default `65536`, i.e. 64 KiB) per row. Bodies above the cap are stored as
a small marker object instead of the raw bytes:

    {
      "truncated": true,
      "originalSize": <bytes>,
      "capBytes": <bytes>,
      "bodySha256": "<sha256 of the original body, hex>",
      "reason": "oversize"
    }

The `bodySha256` field equals the hex suffix of the receipt
(`gemini:resp-sha256:<hex>`), so even though the raw bytes are no longer
present on the row, the hash chain is intact. The verifier reports such
entries as `oversize_skipped` and does not fail the run. Override the cap
via the `PROVIDER_RECEIPT_BODY_CAP_BYTES` environment variable.

To re-implement the check by hand against a single receipt:

```ts
import { createHash } from "node:crypto";

// Pull these two strings from the audit entry for the phase you are auditing:
const receipt = "gemini:resp-sha256:<hex>";        // details.providerReceipts[i]
const body    = "<exact bytes of the upstream response body>"; // details.providerReceiptBodies[receipt]

const expectedHex = receipt.split(":")[2];
const computedHex = createHash("sha256").update(body).digest("hex");
console.assert(computedHex === expectedHex, "receipt does not match body");
```

The body is stored verbatim — no re-encoding, no whitespace normalization,
no JSON re-serialization — because any of those would change the hash. If
the body has been tampered with (or the receipt has been tampered with),
the digests will not match and the audit fails.

## Privacy considerations

The persisted body is the JSON envelope Gemini returned, which contains the
model's reply text. The same reply text is already persisted verbatim as
the phase audit entry's `output` field, so the body adds no PII beyond what
is already retained, and the same redaction policy that applies to the
audit log as a whole applies here.
