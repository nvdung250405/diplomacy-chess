import { runMigrations } from "./modules/persistence-replay/migrate.js";

const databaseUrl = process.env.DATABASE_URL?.trim();

if (!databaseUrl) {
  console.error("DATABASE_URL is required to run migrations.");
  process.exit(1);
}

async function main(): Promise<void> {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run migrations.");
  }
  await runMigrations(databaseUrl);
  console.log("Database migrations applied successfully.");
}

main().catch((error: unknown) => {
  console.error("Failed to run database migrations:", error);
  process.exit(1);
});
