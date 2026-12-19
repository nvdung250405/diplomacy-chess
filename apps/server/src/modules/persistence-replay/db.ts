import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.js";

export type AppDatabase = NodePgDatabase<typeof schema>;

export interface DatabaseConnection {
  readonly db: AppDatabase;
  readonly pool: Pool;
  close(): Promise<void>;
}

export interface CreateDatabaseOptions {
  readonly max?: number;
  readonly idleTimeoutMillis?: number;
  readonly connectionTimeoutMillis?: number;
  readonly onPoolError?: (err: Error) => void;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function createDatabase(
  databaseUrl: string,
  options: CreateDatabaseOptions = {},
): DatabaseConnection {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: options.max ?? parsePositiveInt(process.env.PG_POOL_MAX, 20),
    idleTimeoutMillis:
      options.idleTimeoutMillis ?? parsePositiveInt(process.env.PG_POOL_IDLE_TIMEOUT_MS, 30_000),
    connectionTimeoutMillis:
      options.connectionTimeoutMillis ??
      parsePositiveInt(process.env.PG_POOL_CONNECTION_TIMEOUT_MS, 5_000),
  });

  pool.on("error", (err) => {
    if (options.onPoolError) {
      options.onPoolError(err);
      return;
    }
    console.error("[pg-pool] idle client error:", err);
  });

  const db = drizzle(pool, { schema });

  return {
    db,
    pool,
    async close() {
      await pool.end();
    },
  };
}
