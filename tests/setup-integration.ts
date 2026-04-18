import { afterAll, beforeAll } from "vitest";
import { pool } from "../server/db";

beforeAll(() => {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SAFETY: Refusing to run tests in production environment. " +
      "Set NODE_ENV to 'development' or 'test'."
    );
  }

  const dbUrl = process.env.DATABASE_URL || "";
  if (dbUrl.includes("production") || dbUrl.includes("prod")) {
    throw new Error(
      "SAFETY: Refusing to run tests against a production database. " +
      "Set DATABASE_URL to a development/test database."
    );
  }
});

afterAll(async () => {
  await pool.end();
});
