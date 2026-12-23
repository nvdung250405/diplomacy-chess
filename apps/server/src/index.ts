import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { runMigrations } from "./modules/persistence-replay/migrate.js";
import { loadServerConfig } from "./shared/index.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

const config = loadServerConfig();

function shouldAutoMigrate(): boolean {
  const raw = process.env.AUTO_MIGRATE?.trim().toLowerCase();
  return raw === "true" || raw === "1";
}

let activeApp: FastifyInstance | null = null;
let shuttingDown = false;

async function shutdown(signal: string, exitCode: number): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  const forceExitTimer = setTimeout(() => {
    console.error(`[server] Shutdown timed out after ${SHUTDOWN_TIMEOUT_MS}ms (${signal}).`);
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  try {
    if (activeApp) {
      activeApp.log.info({ signal }, "Shutting down server gracefully");
      await activeApp.close();
      activeApp = null;
    }
    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  } catch (error: unknown) {
    clearTimeout(forceExitTimer);
    console.error("[server] Error during graceful shutdown:", error);
    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT", 0);
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM", 0);
});

process.on("unhandledRejection", (reason: unknown) => {
  if (activeApp) {
    activeApp.log.fatal({ err: reason }, "Unhandled promise rejection");
  } else {
    console.error("Unhandled promise rejection:", reason);
  }
  void shutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (error: Error) => {
  if (activeApp) {
    activeApp.log.fatal({ err: error }, "Uncaught exception");
  } else {
    console.error("Uncaught exception:", error);
  }
  void shutdown("uncaughtException", 1);
});

async function start(): Promise<void> {
  if (shouldAutoMigrate() && config.databaseUrl) {
    await runMigrations(config.databaseUrl);
  }
  const app = buildApp({ config });
  activeApp = app;
  await app.matchRuntime.recoverActiveMatches();
  await app.lobbyService.sweepStaleOpenRooms();
  await app.listen({ port: config.port, host: config.host });
}

start().catch((error: unknown) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
