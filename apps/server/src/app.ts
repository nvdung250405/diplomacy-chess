import cors from "@fastify/cors";
import { CORE_VERSION } from "@diplomacy-chess/game-core";
import Fastify, { type FastifyInstance } from "fastify";
import {
  AuthService,
  InMemoryAuthRepository,
  PgAuthRepository,
  createTokenService,
  registerAuthRoutes,
  type AuthRepository,
} from "./modules/auth/index.js";
import {
  DiplomacyChatService,
  InMemoryChatRepository,
  PgChatRepository,
  attachChatSocketGateway,
  type ChatRepository,
} from "./modules/diplomacy-chat/index.js";
import {
  InMemoryLobbyRepository,
  LobbyService,
  PgLobbyRepository,
  attachLobbySocketGateway,
  registerLobbyRoutes,
  type LobbyRepository,
} from "./modules/lobby/index.js";
import {
  MatchRuntimeService,
  attachMatchSocketGateway,
  registerMatchRoutes,
  type ChatMatchHook,
  type Clock,
  type MatchRepository,
} from "./modules/match-runtime/index.js";
import {
  InMemoryModerationRepository,
  ModerationService,
  PgModerationRepository,
  registerModerationRoutes,
  type ModerationRepository,
} from "./modules/moderation/index.js";
import {
  InMemoryMatchRepository,
  InMemoryMatchStore,
  PgMatchRepository,
  createDatabase,
  registerReplayRoutes,
  type DatabaseConnection,
} from "./modules/persistence-replay/index.js";
import {
  IdempotencyStore,
  RateLimiter,
  loadServerConfig,
  registerErrorHandler,
  type RateLimitConfig,
  type ServerConfig,
} from "./shared/index.js";

declare module "fastify" {
  interface FastifyInstance {
    matchRuntime: MatchRuntimeService;
    lobbyService: LobbyService;
  }
}

export interface BuildAppOptions {
  readonly config?: Partial<ServerConfig>;
  readonly authRepository?: AuthRepository;
  readonly lobbyRepository?: LobbyRepository;
  readonly matchRepository?: MatchRepository;
  readonly chatRepository?: ChatRepository;
  readonly moderationRepository?: ModerationRepository;
  readonly matchClock?: Clock;
  readonly chatMatchHook?: ChatMatchHook;
  readonly authRateLimit?: RateLimitConfig;
  readonly mapPreviewRateLimit?: RateLimitConfig;
  readonly moderationRateLimit?: RateLimitConfig;
  readonly finishedMatchEvictionTtlMs?: number;
  readonly lobbyDisconnectGraceMs?: number;
  readonly lobbyIdleRoomTtlMs?: number;
  readonly lobbySweepIntervalMs?: number;
  readonly logger?: boolean;
  readonly now?: () => number;
  readonly attachSocket?: boolean;
}

const READINESS_TIMEOUT_MS = 2_000;

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const baseConfig = loadServerConfig();
  const config: ServerConfig = {
    ...baseConfig,
    ...options.config,
  };
  const now = options.now ?? (() => Date.now());
  const isTestEnv = config.nodeEnv === "test" || process.env.VITEST === "true";
  const loggerConfig =
    options.logger === false || (options.logger === undefined && isTestEnv)
      ? false
      : {
          level: process.env.LOG_LEVEL ?? "info",
          redact: [
            "req.headers.authorization",
            "*.password",
            "*.refreshToken",
            "*.accessToken",
          ],
        };

  const app = Fastify({
    trustProxy: config.trustProxy,
    logger: loggerConfig,
  });

  registerErrorHandler(app);

  const resolvedCorsOrigins: readonly string[] =
    options.config?.corsOrigins !== undefined
      ? options.config.corsOrigins
      : options.config?.corsOrigin !== undefined
        ? Array.isArray(options.config.corsOrigin)
          ? options.config.corsOrigin
          : [options.config.corsOrigin]
        : config.corsOrigins;
  const [singleCorsOrigin] = resolvedCorsOrigins;
  const effectiveCorsOrigin: string | string[] =
    resolvedCorsOrigins.length === 1 && singleCorsOrigin !== undefined
      ? singleCorsOrigin
      : [...resolvedCorsOrigins];

  app.register(cors, {
    origin: effectiveCorsOrigin,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Authorization", "Content-Type", "Idempotency-Key"],
    exposedHeaders: [
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "X-RateLimit-Reset",
      "Retry-After",
    ],
  });

  let dbConnection: DatabaseConnection | null = null;
  let authRepo: AuthRepository;
  let lobbyRepo: LobbyRepository;
  let matchRepo: MatchRepository;
  let chatRepo: ChatRepository;
  let moderationRepo: ModerationRepository;

  if (options.authRepository && options.lobbyRepository && options.matchRepository) {
    authRepo = options.authRepository;
    lobbyRepo = options.lobbyRepository;
    matchRepo = options.matchRepository;
    chatRepo = options.chatRepository ?? new InMemoryChatRepository(now);
    moderationRepo = options.moderationRepository ?? new InMemoryModerationRepository(now);
  } else if (
    !options.authRepository &&
    !options.lobbyRepository &&
    !options.matchRepository &&
    config.databaseUrl
  ) {
    dbConnection = createDatabase(config.databaseUrl, {
      onPoolError: (err) => {
        app.log.error({ err }, "PostgreSQL pool idle client error");
      },
    });
    authRepo = new PgAuthRepository(dbConnection.db);
    lobbyRepo = new PgLobbyRepository(dbConnection.db);
    matchRepo = new PgMatchRepository(dbConnection.db);
    chatRepo = options.chatRepository ?? new PgChatRepository(dbConnection.db);
    moderationRepo = options.moderationRepository ?? new PgModerationRepository(dbConnection.db);
  } else {
    const sharedMatchStore = new InMemoryMatchStore();
    const inMemoryAuth = options.authRepository ?? new InMemoryAuthRepository();
    authRepo = inMemoryAuth;
    lobbyRepo =
      options.lobbyRepository ?? new InMemoryLobbyRepository(inMemoryAuth, now, sharedMatchStore);
    matchRepo = options.matchRepository ?? new InMemoryMatchRepository(sharedMatchStore);
    chatRepo = options.chatRepository ?? new InMemoryChatRepository(now);
    moderationRepo = options.moderationRepository ?? new InMemoryModerationRepository(now);
  }

  const tokenService = createTokenService(config, now);
  const authService = new AuthService(authRepo, tokenService, now);
  const chatService = new DiplomacyChatService({
    repository: chatRepo,
  });
  const matchRuntimeService = new MatchRuntimeService({
    repository: matchRepo,
    clock: options.matchClock,
    chatHook: options.chatMatchHook ?? chatService,
    chatChannelsLoader: (matchId, viewerUserId) =>
      chatService.listChannelsForViewer(matchId, viewerUserId),
    batchChatChannelsLoader: (matchId, viewerUserIds) =>
      chatService.listChannelsForViewers(matchId, viewerUserIds),
    finishedMatchEvictionTtlMs: options.finishedMatchEvictionTtlMs,
  });
  chatService.setMatchContextLoader(async (matchId) => {
    const match = await matchRuntimeService.getMatchForChat(matchId);
    if (!match) return null;
    return {
      matchId: match.matchId,
      status: match.status,
      currentRound: match.currentRound,
      config: match.config,
      provinceIds: new Set(match.mapSnapshot.provinces.map((p) => p.id)),
      players: match.players.map((p) => ({
        userId: p.userId,
        username: p.username,
        warlordId: p.warlordId,
        status: p.status,
      })),
    };
  });
  const moderationService = new ModerationService(moderationRepo, matchRuntimeService, chatRepo);
  const lobbyService = new LobbyService(lobbyRepo, {
    now,
    idleRoomTtlMs: options.lobbyIdleRoomTtlMs,
    sweepIntervalMs: options.lobbySweepIntervalMs,
    onMatchStarted: async (context) => {
      await matchRuntimeService.registerNewMatch(context);
    },
  });
  lobbyService.startSweeper();

  app.decorate("matchRuntime", matchRuntimeService);
  app.decorate("lobbyService", lobbyService);

  const authRateLimiter = new RateLimiter(
    options.authRateLimit ?? { max: 60, windowMs: 60_000 },
    now,
  );
  const mapPreviewRateLimiter = new RateLimiter(
    options.mapPreviewRateLimit ?? { max: 30, windowMs: 60_000 },
    now,
  );
  const moderationRateLimiter = new RateLimiter(
    options.moderationRateLimit ?? { max: 10, windowMs: 60_000 },
    now,
  );
  const idempotencyStore = new IdempotencyStore(10 * 60 * 1000, now);

  app.get("/health", async () => {
    return {
      status: "ok",
      coreVersion: CORE_VERSION,
    };
  });

  app.get("/ready", async (request, reply) => {
    if (!dbConnection) {
      return reply.code(200).send({
        status: "ready",
        db: "in-memory",
      });
    }

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        dbConnection.pool.query("SELECT 1"),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new Error("Readiness DB query timed out."));
          }, READINESS_TIMEOUT_MS);
        }),
      ]);
      return reply.code(200).send({
        status: "ready",
        db: "ok",
      });
    } catch (err) {
      request.log.error({ err }, "Readiness probe failed");
      return reply.code(503).send({
        status: "not_ready",
        db: "error",
      });
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
    }
  });

  registerAuthRoutes(app, authService, authRateLimiter);
  registerLobbyRoutes(app, authService, lobbyService, mapPreviewRateLimiter, idempotencyStore);
  registerMatchRoutes(app, authService, matchRuntimeService);
  registerReplayRoutes(app, authService, matchRuntimeService, matchRepo);
  registerModerationRoutes(
    app,
    authService,
    moderationService,
    moderationRateLimiter,
    idempotencyStore,
  );

  if (options.attachSocket !== false) {
    const io = attachLobbySocketGateway(app, authService, lobbyService, effectiveCorsOrigin, {
      disconnectGraceMs: options.lobbyDisconnectGraceMs,
    });
    attachMatchSocketGateway(io, matchRuntimeService, { logger: app.log });
    attachChatSocketGateway(io, chatService, { logger: app.log });
  }

  app.addHook("onClose", async () => {
    lobbyService.dispose();
    matchRuntimeService.dispose();
  });

  if (dbConnection) {
    const conn = dbConnection;
    app.addHook("onClose", async () => {
      await conn.close();
    });
  }

  return app;
}
