import { beforeAll } from "vitest";

process.env.API_KEY_HMAC_SECRET ??= "test-api-key-hmac-secret";
process.env.PROOF_HMAC_SECRET ??= "test-proof-hmac-secret";
process.env.DATABASE_URL ??= "postgres://unit-test:unit-test@127.0.0.1:1/unit_test";

beforeAll(async () => {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SAFETY: Refusing to run tests in production environment. " +
      "Set NODE_ENV to 'development' or 'test'."
    );
  }
});
