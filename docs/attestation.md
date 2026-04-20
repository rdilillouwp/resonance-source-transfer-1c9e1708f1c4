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
4. Reports `OK` when the digests match, `SKIP` (`oversize_skipped` or
   `archived_skipped`) when the body was replaced with a truncation marker
   (because it exceeded the per-row storage cap, or because the session is
   long-finished and the body was archived — see Tasks #864 / #866 below),
   or one of `missing_body` / `mismatch` / `malformed_receipt` when
   verification fails. The exit code is `0` when every checked receipt
   either verifies or is one of the `*_skipped` statuses; `1` if any
   non-skipped failure is reported.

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

## Retention / archival of old session bodies (Task #866)

The per-row cap above keeps any single audit row small, but historical
sessions still keep every (capped) body forever. Long-completed sessions
are essentially never re-verified in practice, so a retention/compaction
job rewrites their still-raw Gemini bodies into the same truncation
marker shape, with `reason: "archived"` and an `archivedAt` timestamp:

    {
      "truncated": true,
      "originalSize": <bytes>,
      "capBytes": <bytes>,
      "bodySha256": "<sha256 of the original body, hex>",
      "reason": "archived",
      "archivedAt": "2026-04-20T00:00:00.000Z"
    }

Run the job manually:

    npx tsx scripts/archive-gemini-receipt-bodies.ts [--age-days N] [--max-rows N] [--dry-run] [--no-vacuum]

Defaults to `PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS` (30 days).

### Automatic schedule (Tasks #868 / #870)

The same archive (and follow-up `VACUUM (ANALYZE) audit_logs`) runs
automatically inside the running server on a recurring interval, so the
on-disk win is continuous instead of episodic. The schedule is wired in
`server/lib/runtime/receipt-archive-scheduler.ts` and registered through
the shared background-worker registry (`server/lib/background`) once the
HTTP listener has bound:

- **Cadence:** every 24 hours by default. Override per-environment with
  `PROVIDER_RECEIPT_BODY_ARCHIVE_INTERVAL_MS` (clamped to a 60s floor).
- **Vacuum step:** after a successful run that updated >=1 row, the
  scheduler issues the same `VACUUM (ANALYZE) audit_logs` the manual
  script would. Set `PROVIDER_RECEIPT_BODY_ARCHIVE_VACUUM=0` to skip it
  (`false`/`no`/`off` also accepted) — useful when an external vacuum
  cadence is preferred.
- **How to disable entirely:** set
  `PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS=0` (or any non-positive value).
  The scheduler logs `gemini receipt-body archive scheduler disabled`
  and the metrics surface reports
  `enabled: false, disabledReason: "PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS <= 0"`.
- **Failure visibility:** every tick emits a structured
  `gemini receipt-body archive run complete` (or `… failed`) log line
  with the run stats. Operators also see the latest run, lifetime
  totals, and most recent error/vacuum result on the admin observability
  endpoint `GET /api/system/status` under the `receiptArchive` key —
  same place every other operational metric lives, so failures are not
  silently swallowed. Vacuum failures are logged as warnings and
  recorded in `lastVacuum` but do NOT mark the archive itself as
  failed; the archive write already succeeded and autovacuum will
  eventually catch up.
- **Out-of-band run:** the manual CLI
  (`scripts/archive-gemini-receipt-bodies.ts`) still works exactly the
  same way and remains the right tool for a forced/large reclaim or to
  run with `--dry-run` / `--max-rows`.

The job only touches sessions whose status is one of `completed`,
`completed_with_errors`, `failed`, `hardlocked`, `hardlocked_reviewable`,
`knowledge_gap`, or `degraded` — active and paused runs are skipped so
in-flight verification is never disturbed. The job is idempotent: a
second invocation finds nothing to do because archived markers are
already markers, not strings.

### Reclaiming on-disk space (VACUUM)

Replacing string bodies with small archive markers shrinks the JSON
payload, but Postgres only physically returns the freed TOAST/heap
pages to the filesystem after a `VACUUM`. Until that runs, the on-disk
size of `audit_logs` will not actually drop — autovacuum will catch up
eventually, but the win is invisible to operators until then.

To make the win immediate, the script issues a targeted

    VACUUM (ANALYZE) audit_logs;

automatically after a successful real run that updated at least one
row. This step is skipped on `--dry-run`, when no rows were updated,
and when the operator passes `--no-vacuum` (useful when chaining
multiple maintenance steps and vacuuming once at the end). VACUUM is
run on a dedicated pooled connection with `statement_timeout = 0`
because the shared 30-second pool default is too tight for VACUUM on a
large table.

Note that plain `VACUUM` returns free space inside the table to the
free-space map (and truncates trailing empty pages) but does NOT
rewrite the relation. For very large reclaim — e.g. after the first
historical archival on a long-lived deployment — operators may want to
follow up with `VACUUM FULL audit_logs` (takes an exclusive lock) or
`pg_repack` (no exclusive lock; requires the extension) out-of-band.
The script does not run either of those for you.

Because `bodySha256` still equals the hex suffix of the receipt, the hash
chain is intact and `scripts/verify-gemini-receipts.ts` reports archived
entries as `archived_skipped` (a successful, non-failing status that
mirrors `oversize_skipped`).

Override the age threshold per-environment with the
`PROVIDER_RECEIPT_BODY_ARCHIVE_AGE_DAYS` environment variable; set it to
`0` (or negative) to disable the job entirely.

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
