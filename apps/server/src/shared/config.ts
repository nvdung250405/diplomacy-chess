export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  readonly databaseUrl: string | undefined;
  readonly jwtAccessSecret: string;
  readonly jwtRefreshSecret: string;
  readonly corsOrigin: string;
  readonly accessTokenTtlSeconds: number;
  readonly refreshTokenTtlSeconds: number;
}

const DEFAULT_ACCESS_SECRET = "dev-only-jwt-access-secret-change-in-production-32bytes";
const DEFAULT_REFRESH_SECRET = "dev-only-jwt-refresh-secret-change-in-production-32bytes";

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadServerConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ServerConfig {
  return {
    port: parsePositiveInt(env.PORT, 3000),
    host: env.HOST?.trim() || "0.0.0.0",
    databaseUrl: env.DATABASE_URL?.trim() || undefined,
    jwtAccessSecret: env.JWT_ACCESS_SECRET?.trim() || DEFAULT_ACCESS_SECRET,
    jwtRefreshSecret: env.JWT_REFRESH_SECRET?.trim() || DEFAULT_REFRESH_SECRET,
    corsOrigin: env.CORS_ORIGIN?.trim() || "http://localhost:5173",
    accessTokenTtlSeconds: parsePositiveInt(env.ACCESS_TOKEN_TTL_SECONDS, 15 * 60),
    refreshTokenTtlSeconds: parsePositiveInt(env.REFRESH_TOKEN_TTL_SECONDS, 7 * 24 * 60 * 60),
  };
}
