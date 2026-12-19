import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../shared/errors.js";
import { createAuthHook, requireAuthUser, type AuthService } from "../auth/index.js";
import { MatchRuntimeError, type MatchRuntimeService } from "./service.js";

const MatchIdParamSchema = z
  .object({
    matchId: z.string().uuid(),
  })
  .strict();

const MATCH_MAP_CACHE_CONTROL = "private, max-age=31536000, immutable";

function rethrowAsAppError(error: unknown): never {
  if (error instanceof MatchRuntimeError) {
    const httpCode =
      error.code === "ERR_NOT_FOUND"
        ? "ERR_NOT_FOUND"
        : error.code === "ERR_FORBIDDEN" || error.code === "ERR_FORBIDDEN_SPECTATOR"
          ? "ERR_FORBIDDEN"
          : error.code === "ERR_NOT_HOST"
            ? "ERR_NOT_HOST"
            : error.code === "ERR_UNAUTHORIZED"
              ? "ERR_UNAUTHORIZED"
              : "ERR_CONFLICT";
    throw new AppError(error.statusCode, httpCode, error.message);
  }
  throw error;
}

export function registerMatchRoutes(
  app: FastifyInstance,
  authService: AuthService,
  matchRuntimeService: MatchRuntimeService,
): void {
  const authHook = createAuthHook(authService);

  app.get(
    "/api/v1/matches/:matchId",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const params = MatchIdParamSchema.parse(request.params);
      try {
        const state = await matchRuntimeService.getPlayerScopedState(
          params.matchId,
          authUser.userId,
        );
        return reply.code(200).send(state);
      } catch (error) {
        rethrowAsAppError(error);
      }
    },
  );

  app.get(
    "/api/v1/matches/:matchId/map",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const params = MatchIdParamSchema.parse(request.params);
      try {
        const mapSnapshot = await matchRuntimeService.getMatchMap(
          params.matchId,
          authUser.userId,
        );
        reply.header("Cache-Control", MATCH_MAP_CACHE_CONTROL);
        reply.header("Vary", "Origin");
        return reply.code(200).send(mapSnapshot);
      } catch (error) {
        rethrowAsAppError(error);
      }
    },
  );
}
