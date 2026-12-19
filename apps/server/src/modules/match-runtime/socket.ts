import type { PlayerScopedMatchState, WarlordId } from "@diplomacy-chess/game-core";
import type { FastifyBaseLogger } from "fastify";
import type { Server as SocketIOServer, Socket } from "socket.io";
import { z } from "zod";
import { RateLimiter, type RateLimitConfig } from "../../shared/rate-limit.js";
import type { AuthenticatedUser } from "../auth/index.js";
import type {
  MatchEventBroadcaster,
  OrderLockProgressPayload,
  PhaseChangedEventPayload,
  PhaseResolvedEventPayload,
} from "./ports.js";
import { MatchRuntimeError, type MatchRuntimeService } from "./service.js";
import type { MatchFinishedEventPayload, MatchSocketErrorCode } from "./types.js";

function matchRoom(matchId: string): string {
  return `match:${matchId}`;
}

function matchUserRoom(matchId: string, userId: string): string {
  return `match:${matchId}:user:${userId}`;
}

function matchFactionRoom(matchId: string, warlordId: WarlordId): string {
  return `match:${matchId}:faction:${warlordId}`;
}

function matchAliveRoom(matchId: string): string {
  return `match:${matchId}:alive`;
}

function matchSpectatorsRoom(matchId: string): string {
  return `match:${matchId}:spectators`;
}

const MatchIdPayloadSchema = z
  .object({
    matchId: z.string().uuid(),
  })
  .strict();

const MatchRoundPayloadSchema = z
  .object({
    matchId: z.string().uuid(),
    round: z.number().int().min(1),
  })
  .strict();

const OrderDraftSavePayloadSchema = z
  .object({
    matchId: z.string().uuid(),
    round: z.number().int().min(1),
    // Keep orders as unknown[] here so MatchRuntimeService can reject BOPLA (warlordId)
    // with the exact WebSocket code ERR_INVALID_ORDER.
    orders: z.array(z.unknown()),
  })
  .strict();

const BuildSubmitPayloadSchema = z
  .object({
    matchId: z.string().uuid(),
    round: z.number().int().min(1),
    provinceIds: z.array(z.string().min(1)),
  })
  .strict();

const DrawVotePayloadSchema = z
  .object({
    matchId: z.string().uuid(),
    round: z.number().int().min(1),
    accept: z.boolean(),
  })
  .strict();

export class SocketMatchBroadcaster implements MatchEventBroadcaster {
  private readonly io: SocketIOServer;

  constructor(io: SocketIOServer) {
    this.io = io;
  }

  public emitMatchStateToUser(
    matchId: string,
    userId: string,
    state: PlayerScopedMatchState,
  ): void {
    this.io.to(matchUserRoom(matchId, userId)).emit("match:state", state);
  }

  public emitOrderLockProgress(matchId: string, payload: OrderLockProgressPayload): void {
    this.io.to(matchRoom(matchId)).emit("order:lock:progress", payload);
  }

  public emitPhaseChangedToUser(
    matchId: string,
    userId: string,
    payload: PhaseChangedEventPayload,
  ): void {
    this.io.to(matchUserRoom(matchId, userId)).emit("phase:changed", payload);
  }

  public emitPhaseResolvedToUser(
    matchId: string,
    userId: string,
    payload: PhaseResolvedEventPayload,
  ): void {
    this.io.to(matchUserRoom(matchId, userId)).emit("phase:resolved", payload);
  }

  public emitMatchFinished(matchId: string, payload: MatchFinishedEventPayload): void {
    this.io.to(matchRoom(matchId)).emit("match:finished", payload);
  }
}

function getSocketUser(socket: Socket): AuthenticatedUser | null {
  const data = socket.data as { authUser?: AuthenticatedUser };
  return data.authUser ?? null;
}

function emitSocketError(socket: Socket, code: MatchSocketErrorCode, message: string): void {
  socket.emit("socket:error", { code, message });
}

function handleRuntimeError(
  socket: Socket,
  error: unknown,
  logger?: FastifyBaseLogger,
): void {
  if (error instanceof MatchRuntimeError) {
    emitSocketError(socket, error.code, error.message);
    return;
  }
  if (logger) {
    logger.error({ err: error }, "Unhandled match socket error");
  } else {
    console.error("[match-socket] Unhandled error:", error);
  }
  emitSocketError(socket, "ERR_INTERNAL", "Internal server error.");
}

export interface MatchSocketGatewayOptions {
  readonly logger?: FastifyBaseLogger;
  readonly draftSaveRateLimit?: RateLimitConfig;
  readonly orderLockRateLimit?: RateLimitConfig;
}

export function attachMatchSocketGateway(
  io: SocketIOServer,
  matchRuntimeService: MatchRuntimeService,
  options: MatchSocketGatewayOptions = {},
): void {
  const broadcaster = new SocketMatchBroadcaster(io);
  matchRuntimeService.setBroadcaster(broadcaster);
  const logger = options.logger;
  const draftSaveLimiter = new RateLimiter(
    options.draftSaveRateLimit ?? { max: 60, windowMs: 10_000 },
  );
  const orderLockLimiter = new RateLimiter(
    options.orderLockRateLimit ?? { max: 20, windowMs: 10_000 },
  );

  io.on("connection", (socket) => {
    socket.on("match:sync", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitSocketError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      const parsed = MatchIdPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitSocketError(socket, "ERR_NOT_FOUND", "Invalid match:sync payload.");
        return;
      }

      try {
        const state = await matchRuntimeService.getPlayerScopedState(
          parsed.data.matchId,
          user.userId,
        );
        await socket.join(matchRoom(parsed.data.matchId));
        await socket.join(matchUserRoom(parsed.data.matchId, user.userId));
        if (state.viewerRole === "PLAYER" && state.myWarlordId !== null) {
          await socket.join(matchFactionRoom(parsed.data.matchId, state.myWarlordId));
          await socket.join(matchAliveRoom(parsed.data.matchId));
          await socket.leave(matchSpectatorsRoom(parsed.data.matchId));
        } else {
          await socket.leave(matchAliveRoom(parsed.data.matchId));
          await socket.join(matchSpectatorsRoom(parsed.data.matchId));
        }
        socket.emit("match:state", state);
      } catch (error) {
        handleRuntimeError(socket, error, logger);
      }
    });

    socket.on("order:draft:save", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitSocketError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      if (!draftSaveLimiter.consume(`order:draft:save:${user.userId}`).allowed) {
        emitSocketError(socket, "ERR_RATE_LIMITED", "Too many order draft updates. Please slow down.");
        return;
      }

      const parsed = OrderDraftSavePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitSocketError(socket, "ERR_INVALID_ORDER", "Invalid order:draft:save payload.");
        return;
      }

      try {
        const state = await matchRuntimeService.saveDraftOrders(
          parsed.data.matchId,
          user.userId,
          parsed.data.round,
          parsed.data.orders,
        );
        socket.emit("match:state", state);
      } catch (error) {
        handleRuntimeError(socket, error, logger);
      }
    });

    socket.on("order:lock", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitSocketError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      if (!orderLockLimiter.consume(`order:lock:${user.userId}`).allowed) {
        emitSocketError(socket, "ERR_RATE_LIMITED", "Too many order lock requests. Please slow down.");
        return;
      }

      const parsed = MatchRoundPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitSocketError(socket, "ERR_INVALID_ORDER", "Invalid order:lock payload.");
        return;
      }

      try {
        await matchRuntimeService.lockOrders(
          parsed.data.matchId,
          user.userId,
          parsed.data.round,
        );
      } catch (error) {
        handleRuntimeError(socket, error, logger);
      }
    });

    socket.on("order:unlock", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitSocketError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      const parsed = MatchRoundPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitSocketError(socket, "ERR_INVALID_ORDER", "Invalid order:unlock payload.");
        return;
      }

      try {
        await matchRuntimeService.unlockOrders(
          parsed.data.matchId,
          user.userId,
          parsed.data.round,
        );
      } catch (error) {
        handleRuntimeError(socket, error, logger);
      }
    });

    socket.on("phase:force_advance", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitSocketError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      const parsed = MatchRoundPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitSocketError(
          socket,
          "ERR_FORCE_ADVANCE_NOT_ALLOWED",
          "Invalid phase:force_advance payload.",
        );
        return;
      }

      try {
        await matchRuntimeService.forceAdvancePhase(
          parsed.data.matchId,
          user.userId,
          parsed.data.round,
        );
      } catch (error) {
        handleRuntimeError(socket, error, logger);
      }
    });

    socket.on("build:submit", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitSocketError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      const parsed = BuildSubmitPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitSocketError(socket, "ERR_INVALID_BUILD", "Invalid build:submit payload.");
        return;
      }

      try {
        await matchRuntimeService.submitBuildDisband(
          parsed.data.matchId,
          user.userId,
          parsed.data.round,
          parsed.data.provinceIds,
        );
      } catch (error) {
        handleRuntimeError(socket, error, logger);
      }
    });

    socket.on("draw:vote", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitSocketError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      const parsed = DrawVotePayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitSocketError(socket, "ERR_PHASE_LOCKED", "Invalid draw:vote payload.");
        return;
      }

      try {
        await matchRuntimeService.voteDraw(
          parsed.data.matchId,
          user.userId,
          parsed.data.round,
          parsed.data.accept,
        );
      } catch (error) {
        handleRuntimeError(socket, error, logger);
      }
    });

    socket.on("match:surrender", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitSocketError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      const parsed = MatchIdPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitSocketError(socket, "ERR_NOT_FOUND", "Invalid match:surrender payload.");
        return;
      }

      try {
        await matchRuntimeService.surrender(parsed.data.matchId, user.userId);
      } catch (error) {
        handleRuntimeError(socket, error, logger);
      }
    });
  });
}
