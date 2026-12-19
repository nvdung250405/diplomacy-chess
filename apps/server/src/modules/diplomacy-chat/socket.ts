import { WarlordIdSchema } from "@diplomacy-chess/game-core";
import type { FastifyBaseLogger } from "fastify";
import type { Server as SocketIOServer, Socket } from "socket.io";
import { z } from "zod";
import { RateLimiter, type RateLimitConfig } from "../../shared/rate-limit.js";
import type { AuthenticatedUser } from "../auth/index.js";
import { DiplomacyChatError, type DiplomacyChatService } from "./service.js";
import type { ChatSocketErrorCode } from "./types.js";

function matchRoom(matchId: string): string {
  return `match:${matchId}`;
}

function matchUserRoom(matchId: string, userId: string): string {
  return `match:${matchId}:user:${userId}`;
}

function matchAliveRoom(matchId: string): string {
  return `match:${matchId}:alive`;
}

function matchSpectatorsRoom(matchId: string): string {
  return `match:${matchId}:spectators`;
}

const PublicChatSendSchema = z
  .object({
    matchId: z.string().uuid(),
    content: z.string(),
    mentionedProvinceIds: z.array(z.string()).max(20).optional(),
  })
  .strict();

const PrivateChatCreateSchema = z
  .object({
    matchId: z.string().uuid(),
    memberWarlordIds: z.array(WarlordIdSchema).min(1).max(12),
  })
  .strict();

const PrivateChatSendSchema = z
  .object({
    matchId: z.string().uuid(),
    channelId: z.string().uuid(),
    content: z.string(),
    mentionedProvinceIds: z.array(z.string()).max(20).optional(),
  })
  .strict();

const SpectatorChatSendSchema = z
  .object({
    matchId: z.string().uuid(),
    content: z.string(),
  })
  .strict();

const ChatHistorySchema = z
  .object({
    matchId: z.string().uuid(),
    channelId: z.string().uuid(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .strict();

function getSocketUser(socket: Socket): AuthenticatedUser | null {
  const data = socket.data as { authUser?: AuthenticatedUser };
  return data.authUser ?? null;
}

function emitChatError(socket: Socket, code: ChatSocketErrorCode, message: string): void {
  socket.emit("socket:error", { code, message });
}

function handleChatError(
  socket: Socket,
  error: unknown,
  logger?: FastifyBaseLogger,
): void {
  if (error instanceof DiplomacyChatError) {
    emitChatError(socket, error.code, error.message);
    return;
  }
  if (logger) {
    logger.error({ err: error }, "Unhandled chat socket error");
  } else {
    console.error("[chat-socket] Unhandled error:", error);
  }
  emitChatError(socket, "ERR_INTERNAL", "Internal server error.");
}

export interface ChatSocketGatewayOptions {
  readonly logger?: FastifyBaseLogger;
  readonly messageRateLimit?: RateLimitConfig;
  readonly createChannelRateLimit?: RateLimitConfig;
}

export function attachChatSocketGateway(
  io: SocketIOServer,
  chatService: DiplomacyChatService,
  options: ChatSocketGatewayOptions = {},
): void {
  const logger = options.logger;
  const messageLimiter = new RateLimiter(options.messageRateLimit ?? { max: 30, windowMs: 10_000 });
  const createChannelLimiter = new RateLimiter(
    options.createChannelRateLimit ?? { max: 10, windowMs: 60_000 },
  );

  // Move live sockets immediately when a player is eliminated or surrenders
  chatService.setSpectatorTransitionHandler((matchId, userId) => {
    const userRoom = matchUserRoom(matchId, userId);
    io.in(userRoom).socketsLeave(matchAliveRoom(matchId));
    io.in(userRoom).socketsJoin(matchSpectatorsRoom(matchId));
  });

  io.on("connection", (socket) => {
    socket.on("chat:public:send", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitChatError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      if (!messageLimiter.consume(`chat:send:${user.userId}`).allowed) {
        emitChatError(socket, "ERR_RATE_LIMITED", "Too many chat messages. Please slow down.");
        return;
      }

      const parsed = PublicChatSendSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitChatError(socket, "ERR_VALIDATION", "Invalid chat:public:send payload.");
        return;
      }

      try {
        const result = await chatService.sendPublicMessage(
          parsed.data.matchId,
          user.userId,
          parsed.data.content,
          parsed.data.mentionedProvinceIds,
        );
        const targetRoom = result.includeSpectators
          ? matchRoom(parsed.data.matchId)
          : matchAliveRoom(parsed.data.matchId);
        io.to(targetRoom).emit("chat:public:message", result.message);
      } catch (error) {
        handleChatError(socket, error, logger);
      }
    });

    socket.on("chat:private:create", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitChatError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      if (!createChannelLimiter.consume(`chat:create:${user.userId}`).allowed) {
        emitChatError(
          socket,
          "ERR_RATE_LIMITED",
          "Too many channel creation requests. Please slow down.",
        );
        return;
      }

      const parsed = PrivateChatCreateSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitChatError(socket, "ERR_CHANNEL_LIMIT", "Invalid chat:private:create payload.");
        return;
      }

      try {
        const result = await chatService.createPrivateChannel(
          parsed.data.matchId,
          user.userId,
          parsed.data.memberWarlordIds,
        );
        for (const memberUserId of result.memberUserIds) {
          io.to(matchUserRoom(parsed.data.matchId, memberUserId)).emit(
            "chat:private:channel",
            result.channel,
          );
        }
      } catch (error) {
        handleChatError(socket, error, logger);
      }
    });

    socket.on("chat:private:send", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitChatError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      if (!messageLimiter.consume(`chat:send:${user.userId}`).allowed) {
        emitChatError(socket, "ERR_RATE_LIMITED", "Too many chat messages. Please slow down.");
        return;
      }

      const parsed = PrivateChatSendSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitChatError(socket, "ERR_VALIDATION", "Invalid chat:private:send payload.");
        return;
      }

      try {
        const result = await chatService.sendPrivateMessage(
          parsed.data.matchId,
          user.userId,
          parsed.data.channelId,
          parsed.data.content,
          parsed.data.mentionedProvinceIds,
        );
        for (const memberUserId of result.memberUserIds) {
          io.to(matchUserRoom(parsed.data.matchId, memberUserId)).emit(
            "chat:private:message",
            result.message,
          );
        }
      } catch (error) {
        handleChatError(socket, error, logger);
      }
    });

    socket.on("chat:spectator:send", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitChatError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      if (!messageLimiter.consume(`chat:send:${user.userId}`).allowed) {
        emitChatError(socket, "ERR_RATE_LIMITED", "Too many chat messages. Please slow down.");
        return;
      }

      const parsed = SpectatorChatSendSchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitChatError(socket, "ERR_VALIDATION", "Invalid chat:spectator:send payload.");
        return;
      }

      try {
        const result = await chatService.sendSpectatorMessage(
          parsed.data.matchId,
          user.userId,
          parsed.data.content,
        );
        io.to(matchSpectatorsRoom(parsed.data.matchId)).emit(
          "chat:spectator:message",
          result.message,
        );
      } catch (error) {
        handleChatError(socket, error, logger);
      }
    });

    socket.on("chat:history", async (rawPayload: unknown) => {
      const user = getSocketUser(socket);
      if (!user) {
        emitChatError(socket, "ERR_UNAUTHORIZED", "Authentication required.");
        return;
      }

      const parsed = ChatHistorySchema.safeParse(rawPayload);
      if (!parsed.success) {
        emitChatError(socket, "ERR_VALIDATION", "Invalid chat:history payload.");
        return;
      }

      try {
        const messages = await chatService.getChannelHistory(
          parsed.data.matchId,
          user.userId,
          parsed.data.channelId,
          parsed.data.limit,
        );
        socket.emit("chat:history:result", {
          channelId: parsed.data.channelId,
          messages,
        });
      } catch (error) {
        handleChatError(socket, error, logger);
      }
    });
  });
}
