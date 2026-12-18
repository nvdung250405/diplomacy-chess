import Fastify, { type FastifyInstance } from "fastify";
import { CORE_VERSION } from "@diplomacy-chess/game-core";

export function buildApp(): FastifyInstance {
  const app = Fastify({
    logger: false,
  });

  app.get("/health", async () => {
    return {
      status: "ok",
      coreVersion: CORE_VERSION,
    };
  });

  return app;
}
