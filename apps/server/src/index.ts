import { buildApp } from "./app.js";
import { runMigrations } from "./modules/persistence-replay/migrate.js";
import { loadServerConfig } from "./shared/index.js";

const config = loadServerConfig();

function shouldAutoMigrate(): boolean {
  const raw = process.env.AUTO_MIGRATE?.trim().toLowerCase();
  return raw === "true" || raw === "1";
}

async function start(): Promise<void> {
  if (shouldAutoMigrate() && config.databaseUrl) {
    await runMigrations(config.databaseUrl);
  }
  const app = buildApp({ config });
  await app.matchRuntime.recoverActiveMatches();
  await app.listen({ port: config.port, host: config.host });
}

start().catch((error: unknown) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
