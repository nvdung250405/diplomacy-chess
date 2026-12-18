import { WarlordIdSchema } from "@diplomacy-chess/game-core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { IdempotencyStore } from "../../shared/idempotency.js";
import { createRateLimitHook, type RateLimiter } from "../../shared/rate-limit.js";
import { createAuthHook, requireAuthUser, type AuthService } from "../auth/index.js";
import type { ModerationService } from "./service.js";

const MatchIdParamSchema = z
  .object({
    matchId: z.string().uuid(),
  })
  .strict();

const ModerationReportBodySchema = z
  .object({
    targetWarlordId: WarlordIdSchema.nullable().optional(),
    channelId: z.string().uuid().nullable().optional(),
    messageId: z.string().uuid().nullable().optional(),
    roundNumber: z.number().int().min(1),
    reason: z.enum(["HARASSMENT", "HATE_SPEECH", "SPAM", "CHEATING_COLLUSION", "OTHER"]),
    details: z.string().max(1000).optional(),
  })
  .strict();

export function registerModerationRoutes(
  app: FastifyInstance,
  authService: AuthService,
  moderationService: ModerationService,
  moderationRateLimiter: RateLimiter,
  idempotencyStore: IdempotencyStore,
): void {
  const authHook = createAuthHook(authService);
  const rateLimitHook = createRateLimitHook(moderationRateLimiter, "moderation-report");

  app.post(
    "/api/v1/matches/:matchId/reports",
    { preHandler: [authHook, rateLimitHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const idempotencyKey = idempotencyStore.parseHeaderKey(request.headers["idempotency-key"]);
      if (idempotencyKey) {
        const cached = idempotencyStore.get(
          authUser.userId,
          request.method,
          request.url,
          idempotencyKey,
        );
        if (cached) {
          return reply.code(cached.statusCode).send(cached.body);
        }
      }

      const params = MatchIdParamSchema.parse(request.params);
      const body = ModerationReportBodySchema.parse(request.body);
      const result = await moderationService.submitReport({
        matchId: params.matchId,
        reporterUserId: authUser.userId,
        targetWarlordId: body.targetWarlordId,
        channelId: body.channelId,
        messageId: body.messageId,
        roundNumber: body.roundNumber,
        reason: body.reason,
        details: body.details,
      });

      if (idempotencyKey) {
        idempotencyStore.set(
          authUser.userId,
          request.method,
          request.url,
          idempotencyKey,
          201,
          result,
        );
      }

      return reply.code(201).send(result);
    },
  );
}
