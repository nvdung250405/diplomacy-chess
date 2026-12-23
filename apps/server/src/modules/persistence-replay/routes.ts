import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../shared/errors.js";
import { createAuthHook, requireAuthUser, type AuthService } from "../auth/index.js";
import {
  MatchRuntimeError,
  projectRoundResolutionForViewer,
  type MatchRepository,
  type MatchRuntimeService,
} from "../match-runtime/index.js";

const MatchIdParamSchema = z
  .object({
    matchId: z.string().uuid(),
  })
  .strict();

const RoundParamSchema = z
  .object({
    matchId: z.string().uuid(),
    roundNumber: z.coerce.number().int().min(1),
  })
  .strict();

const HistoryQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

function rethrowMatchError(error: unknown): never {
  if (error instanceof MatchRuntimeError) {
    const httpCode =
      error.code === "ERR_NOT_FOUND"
        ? "ERR_NOT_FOUND"
        : error.code === "ERR_FORBIDDEN" || error.code === "ERR_FORBIDDEN_SPECTATOR"
          ? "ERR_FORBIDDEN"
          : error.code === "ERR_UNAUTHORIZED"
            ? "ERR_UNAUTHORIZED"
            : "ERR_CONFLICT";
    throw new AppError(error.statusCode, httpCode, error.message);
  }
  throw error;
}

export function registerReplayRoutes(
  app: FastifyInstance,
  authService: AuthService,
  matchRuntimeService: MatchRuntimeService,
  matchRepository: MatchRepository,
): void {
  const authHook = createAuthHook(authService);

  app.get(
    "/api/v1/matches/:matchId/rounds",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const params = MatchIdParamSchema.parse(request.params);
      try {
        await matchRuntimeService.getMatchForMember(params.matchId, authUser.userId);
      } catch (error) {
        rethrowMatchError(error);
      }

      const snapshots = await matchRepository.listRoundSnapshots(params.matchId);
      return reply.code(200).send({
        matchId: params.matchId,
        rounds: snapshots.map((snap) => ({
          roundNumber: snap.roundNumber,
          destroyedCount: snap.resolution.destroyedUnits.length,
          ownershipChangeCount: snap.resolution.cityOwnershipChanges.length,
          stalemateCounterAfter: snap.resolution.stalemateCounterAfter,
        })),
      });
    },
  );

  app.get(
    "/api/v1/matches/:matchId/rounds/:roundNumber",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const params = RoundParamSchema.parse(request.params);
      let context: Awaited<ReturnType<MatchRuntimeService["getMatchForMember"]>>;
      try {
        context = await matchRuntimeService.getMatchForMember(params.matchId, authUser.userId);
      } catch (error) {
        rethrowMatchError(error);
      }

      const snapshot = await matchRepository.findRoundSnapshot(params.matchId, params.roundNumber);
      if (!snapshot) {
        throw new AppError(
          409,
          "ERR_ROUND_NOT_RESOLVED",
          `Round ${params.roundNumber} has not been resolved yet.`,
        );
      }

      const viewerRole = context.viewer.status === "ALIVE" ? "PLAYER" : "SPECTATOR";
      const scopedResolution = projectRoundResolutionForViewer(
        snapshot.resolution,
        context.viewer.warlordId,
        viewerRole,
        context.match.config,
        context.match.status,
      );
      return reply.code(200).send(scopedResolution);
    },
  );

  app.get(
    "/api/v1/matches/:matchId/replay",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const params = MatchIdParamSchema.parse(request.params);
      let context: Awaited<ReturnType<MatchRuntimeService["getMatchForMember"]>>;
      try {
        context = await matchRuntimeService.getMatchForMember(params.matchId, authUser.userId);
      } catch (error) {
        rethrowMatchError(error);
      }

      if (context.match.status !== "FINISHED") {
        throw new AppError(
          409,
          "ERR_MATCH_NOT_FINISHED",
          "Full match replay is only available after the match has finished.",
        );
      }

      const snapshots = await matchRepository.listRoundSnapshots(params.matchId);
      return reply.code(200).send({
        matchId: context.match.matchId,
        mapSeed: context.match.mapSeed,
        rngSeed: context.match.rngSeed,
        config: context.match.config,
        mapSnapshot: context.match.mapSnapshot,
        finishReason: context.match.finishReason ?? "LAST_SURVIVOR",
        winnerWarlordIds: [...context.match.winnerWarlordIds],
        revealedIdentities: context.match.players.map((p) => ({
          warlordId: p.warlordId,
          userId: p.userId,
          username: p.username,
        })),
        rounds: snapshots.map((snap) => snap.resolution),
        roundStates: snapshots.map((snap) => ({
          roundNumber: snap.roundNumber,
          startState: {
            units: snap.startState.units,
            cities: snap.startState.cities,
            dynamicRelicDrops: snap.startState.dynamicRelicDrops,
          },
          endState: {
            units: snap.endState.units,
            cities: snap.endState.cities,
            dynamicRelicDrops: snap.endState.dynamicRelicDrops,
          },
        })),
      });
    },
  );

  app.get(
    "/api/v1/users/me/matches",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const query = HistoryQuerySchema.parse(request.query);
      const result = await matchRepository.listMatchesByUser(
        authUser.userId,
        query.page,
        query.limit,
      );
      return reply.code(200).send({
        items: result.items,
        page: query.page,
        limit: query.limit,
        total: result.total,
      });
    },
  );
}
