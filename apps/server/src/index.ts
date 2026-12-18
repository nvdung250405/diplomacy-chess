import { buildApp } from "./app.js";
import { loadServerConfig } from "./shared/index.js";

const config = loadServerConfig();

async function start(): Promise<void> {
  const app = buildApp({ config });
  await app.matchRuntime.recoverActiveMatches();
  await app.listen({ port: config.port, host: config.host });
}

start().catch((error: unknown) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
