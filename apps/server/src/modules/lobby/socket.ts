import type { FastifyInstance } from "fastify";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { RateLimiter, type RateLimitConfig } from "../../shared/rate-limit.js";
import { extractBearerToken, type AuthService, type AuthenticatedUser } from "../auth/index.js";
import { RoomSocketPayloadSchema } from "./schemas.js";
import type { LobbyService } from "./service.js";
import type {
  LobbyEventBroadcaster,
  RoomConfigUpdatedEventPayload,
  RoomStartedEventPayload,
  RoomStateEventPayload,
} from "./types.js";

function socketRoomName(roomCode: string): string {
  return `room:${roomCode.toUpperCase()}`;
}

interface SocketData {
  authUser?: AuthenticatedUser;
}

export class SocketLobbyBroadcaster implements LobbyEventBroadcaster {
  private readonly io: SocketIOServer;

  constructor(io: SocketIOServer) {
    this.io = io;
  }

  public emitRoomState(roomCode: string, payload: RoomStateEventPayload): void {
    this.io.to(socketRoomName(roomCode)).emit("room:state", payload);
  }

  public emitRoomConfigUpdated(roomCode: string, payload: RoomConfigUpdatedEventPayload): void {
    this.io.to(socketRoomName(roomCode)).emit("room:config:updated", payload);
  }

  public emitRoomStarted(roomCode: string, payload: RoomStartedEventPayload): void {
    this.io.to(socketRoomName(roomCode)).emit("room:started", payload);
  }
}

function readSocketToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.trim().length > 0) {
    return authToken.trim();
  }
  const headerAuth = socket.handshake.headers.authorization;
  return extractBearerToken(typeof headerAuth === "string" ? headerAuth : undefined);
}

export interface LobbySocketGatewayOptions {
  readonly joinRateLimit?: RateLimitConfig;
}

export function attachLobbySocketGateway(
  app: FastifyInstance,
  authService: AuthService,
  lobbyService: LobbyService,
  corsOrigin: string | readonly string[],
  options: LobbySocketGatewayOptions = {},
): SocketIOServer {
  const io = new SocketIOServer(app.server, {
    cors: {
      origin: typeof corsOrigin === "string" ? corsOrigin : [...corsOrigin],
      credentials: true,
    },
  });

  const joinRateLimiter = new RateLimiter(options.joinRateLimit ?? { max: 30, windowMs: 10_000 });

  const broadcaster = new SocketLobbyBroadcaster(io);
  lobbyService.setBroadcaster(broadcaster);

  io.use(async (socket, next) => {
    try {
      const token = readSocketToken(socket);
      if (!token) {
        next(new Error("ERR_UNAUTHORIZED"));
        return;
      }
      const user = await authService.verifyAccessToken(token);
      (socket.data as SocketData).authUser = user;
      next();
    } catch {
      next(new Error("ERR_UNAUTHORIZED"));
    }
  });

  io.on("connection", (socket) => {
    socket.on("room:join", async (rawPayload: unknown) => {
      const user = (socket.data as SocketData).authUser;
      if (!user) {
        socket.emit("socket:error", {
          code: "ERR_UNAUTHORIZED",
          message: "Authentication required.",
        });
        return;
      }

      const rateResult = joinRateLimiter.consume(`room:join:${user.userId}`);
      if (!rateResult.allowed) {
        socket.emit("socket:error", {
          code: "ERR_RATE_LIMITED",
          message: "Too many room:join requests. Please slow down.",
        });
        return;
      }

      const parsed = RoomSocketPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit("socket:error", {
          code: "ERR_VALIDATION",
          message: "Invalid room:join payload.",
        });
        return;
      }

      const roomCode = parsed.data.roomCode.toUpperCase();
      try {
        const ctx = await lobbyService.getRoomJoinContext(roomCode);
        if (!ctx) {
          socket.emit("socket:error", {
            code: "ERR_NOT_FOUND",
            message: `Room '${roomCode}' not found.`,
          });
          return;
        }

        if (!ctx.isPublic && !ctx.memberUserIds.includes(user.userId)) {
          socket.emit("socket:error", {
            code: "ERR_FORBIDDEN",
            message: "You do not have permission to join this private room.",
          });
          return;
        }

        await socket.join(socketRoomName(roomCode));
        socket.emit("room:state", ctx.state);
      } catch (error) {
        app.log.error({ err: error }, "Unhandled lobby socket error on room:join");
        socket.emit("socket:error", {
          code: "ERR_INTERNAL",
          message: "Internal server error.",
        });
      }
    });

    socket.on("room:leave", async (rawPayload: unknown) => {
      const parsed = RoomSocketPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        socket.emit("socket:error", {
          code: "ERR_VALIDATION",
          message: "Invalid room:leave payload.",
        });
        return;
      }

      await socket.leave(socketRoomName(parsed.data.roomCode));
    });
  });

  app.addHook("onClose", async () => {
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
  });

  return io;
}
