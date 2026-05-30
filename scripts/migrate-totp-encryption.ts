import { db } from "../server/db";
import { accounts } from "../shared/schema";
import { encryptTotpSecret, isTotpSecretEncrypted } from "../server/lib/crypto/totp-encryption";
import { isNotNull, eq } from "drizzle-orm";

async function main() {
  const key = process.env.TOTP_ENCRYPTION_KEY;
  if (!key) {
    console.error("[migrate-totp] FATAL: TOTP_ENCRYPTION_KEY is not set. Aborting.");
    process.exit(1);
  }

  const rows = await db
    .select({ id: accounts.id, totpSecret: accounts.totpSecret })
    .from(accounts)
    .where(isNotNull(accounts.totpSecret));

  console.log(`[migrate-totp] Found ${rows.length} account(s) with a non-null totp_secret.`);

  let alreadyEncrypted = 0;
  let migrated = 0;
  let errors = 0;

  for (const row of rows) {
    const secret = row.totpSecret!;
    if (isTotpSecretEncrypted(secret)) {
      alreadyEncrypted++;
      continue;
    }

    try {
      const encrypted = encryptTotpSecret(secret);
      await db
        .update(accounts)
        .set({ totpSecret: encrypted })
        .where(eq(accounts.id, row.id));
      migrated++;
      console.log(`[migrate-totp] Encrypted totp_secret for account id=${row.id}`);
    } catch (err) {
      errors++;
      console.error(`[migrate-totp] ERROR encrypting account id=${row.id}:`, err);
    }
  }

  console.log(
    `[migrate-totp] Done. migrated=${migrated} already_encrypted=${alreadyEncrypted} errors=${errors}`,
  );

  if (errors > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("[migrate-totp] Unhandled error:", err);
  process.exit(1);
});
