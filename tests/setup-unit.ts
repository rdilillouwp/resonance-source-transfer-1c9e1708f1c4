import { beforeAll } from "vitest";
import { pool } from "../server/db";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "path";

beforeAll(async () => {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SAFETY: Refusing to run tests in production environment. " +
      "Set NODE_ENV to 'development' or 'test'."
    );
  }

  const db = drizzle(pool);
  const migrationsFolder = path.resolve(process.cwd(), "migrations");
  await migrate(db, { migrationsFolder });
});
