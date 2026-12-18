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
import { createDatabase, type DatabaseConnection } from "./modules/persistence-replay/index.js";
import {
  IdempotencyStore,
  RateLimiter,
  loadServerConfig,
  registerErrorHandler,
  type RateLimitConfig,
  type ServerConfig,
} from "./shared/index.js";

export interface BuildAppOptions {
  readonly config?: Partial<ServerConfig>;
  readonly authRepository?: AuthRepository;
  readonly lobbyRepository?: LobbyRepository;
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

  if (options.authRepository && options.lobbyRepository) {
    authRepo = options.authRepository;
    lobbyRepo = options.lobbyRepository;
  } else if (!options.authRepository && !options.lobbyRepository && config.databaseUrl) {
    dbConnection = createDatabase(config.databaseUrl);
    authRepo = new PgAuthRepository(dbConnection.db);
    lobbyRepo = new PgLobbyRepository(dbConnection.db);
  } else {
    const inMemoryAuth = options.authRepository ?? new InMemoryAuthRepository();
    authRepo = inMemoryAuth;
    lobbyRepo = options.lobbyRepository ?? new InMemoryLobbyRepository(inMemoryAuth, now);
  }

  const tokenService = createTokenService(config, now);
  const authService = new AuthService(authRepo, tokenService, now);
  const lobbyService = new LobbyService(lobbyRepo, { now });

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

  if (options.attachSocket !== false) {
    attachLobbySocketGateway(app, authService, lobbyService, config.corsOrigin);
  }

  if (dbConnection) {
    const conn = dbConnection;
    app.addHook("onClose", async () => {
      await conn.close();
    });
  }

  return app;
}
