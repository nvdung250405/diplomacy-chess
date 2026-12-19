import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDatabase } from "./db.js";

export function resolveMigrationsFolder(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, "../../../drizzle"),
    path.resolve(currentDir, "../../../../drizzle"),
    path.resolve(process.cwd(), "apps/server/drizzle"),
    path.resolve(process.cwd(), "drizzle"),
  ];

  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, "meta", "_journal.json"))) {
      return candidate;
    }
  }

  throw new Error(
    `Could not locate Drizzle migrations folder (checked: ${candidates.join(", ")}).`,
  );
}

export async function runMigrations(
  databaseUrl: string,
  migrationsFolder: string = resolveMigrationsFolder(),
): Promise<void> {
  const connection = createDatabase(databaseUrl);
  try {
    await migrate(connection.db, { migrationsFolder });
  } finally {
    await connection.close();
  }
}
