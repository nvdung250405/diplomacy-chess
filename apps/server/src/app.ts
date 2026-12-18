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
  InMemoryMatchRepository,
  InMemoryMatchStore,
  PgMatchRepository,
  createDatabase,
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
  }
}

export interface BuildAppOptions {
  readonly config?: Partial<ServerConfig>;
  readonly authRepository?: AuthRepository;
  readonly lobbyRepository?: LobbyRepository;
  readonly matchRepository?: MatchRepository;
  readonly matchClock?: Clock;
  readonly chatMatchHook?: ChatMatchHook;
  readonly authRateLimit?: RateLimitConfig;
  readonly mapPreviewRateLimit?: RateLimitConfig;
  readonly now?: () => number;
  readonly attachSocket?: boolean;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const baseConfig = loadServerConfig();
  const config: ServerConfig = {
    ...baseConfig,
    ...options.config,
  };
  const now = options.now ?? (() => Date.now());

  const app = Fastify({
    logger: false,
  });

  registerErrorHandler(app);

  app.register(cors, {
    origin: config.corsOrigin,
    credentials: true,
  });

  let dbConnection: DatabaseConnection | null = null;
  let authRepo: AuthRepository;
  let lobbyRepo: LobbyRepository;
  let matchRepo: MatchRepository;

  if (options.authRepository && options.lobbyRepository && options.matchRepository) {
    authRepo = options.authRepository;
    lobbyRepo = options.lobbyRepository;
    matchRepo = options.matchRepository;
  } else if (
    !options.authRepository &&
    !options.lobbyRepository &&
    !options.matchRepository &&
    config.databaseUrl
  ) {
    dbConnection = createDatabase(config.databaseUrl);
    authRepo = new PgAuthRepository(dbConnection.db);
    lobbyRepo = new PgLobbyRepository(dbConnection.db);
    matchRepo = new PgMatchRepository(dbConnection.db);
  } else {
    const sharedMatchStore = new InMemoryMatchStore();
    const inMemoryAuth = options.authRepository ?? new InMemoryAuthRepository();
    authRepo = inMemoryAuth;
    lobbyRepo =
      options.lobbyRepository ?? new InMemoryLobbyRepository(inMemoryAuth, now, sharedMatchStore);
    matchRepo = options.matchRepository ?? new InMemoryMatchRepository(sharedMatchStore);
  }

  const tokenService = createTokenService(config, now);
  const authService = new AuthService(authRepo, tokenService, now);
  const matchRuntimeService = new MatchRuntimeService({
    repository: matchRepo,
    clock: options.matchClock,
    chatHook: options.chatMatchHook,
  });
  const lobbyService = new LobbyService(lobbyRepo, {
    now,
    onMatchStarted: async (context) => {
      await matchRuntimeService.registerNewMatch(context);
    },
  });

  app.decorate("matchRuntime", matchRuntimeService);

  const authRateLimiter = new RateLimiter(
    options.authRateLimit ?? { max: 60, windowMs: 60_000 },
    now,
  );
  const mapPreviewRateLimiter = new RateLimiter(
    options.mapPreviewRateLimit ?? { max: 30, windowMs: 60_000 },
    now,
  );
  const idempotencyStore = new IdempotencyStore(10 * 60 * 1000, now);

  app.get("/health", async () => {
    return {
      status: "ok",
      coreVersion: CORE_VERSION,
    };
  });

  registerAuthRoutes(app, authService, authRateLimiter);
  registerLobbyRoutes(app, authService, lobbyService, mapPreviewRateLimiter, idempotencyStore);
  registerMatchRoutes(app, authService, matchRuntimeService);

  if (options.attachSocket !== false) {
    const io = attachLobbySocketGateway(app, authService, lobbyService, config.corsOrigin);
    attachMatchSocketGateway(io, matchRuntimeService);
  }

  app.addHook("onClose", async () => {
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
