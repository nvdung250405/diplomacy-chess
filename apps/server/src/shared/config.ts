export interface ServerConfig {
  readonly nodeEnv: string;
  readonly port: number;
  readonly host: string;
  readonly databaseUrl: string | undefined;
  readonly jwtAccessSecret: string;
  readonly jwtRefreshSecret: string;
  readonly corsOrigin: string | readonly string[];
  readonly corsOrigins: readonly string[];
  readonly trustProxy: boolean;
  readonly accessTokenTtlSeconds: number;
  readonly refreshTokenTtlSeconds: number;
}

const DEFAULT_ACCESS_SECRET = "dev-only-jwt-access-secret-change-in-production-32bytes";
const DEFAULT_REFRESH_SECRET = "dev-only-jwt-refresh-secret-change-in-production-32bytes";
const MIN_JWT_SECRET_LENGTH = 32;

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  return fallback;
}

function resolveJwtSecret(
  envValue: string | undefined,
  defaultValue: string,
  name: string,
  isProduction: boolean,
): string {
  const trimmed = envValue?.trim();
  if (!isProduction) {
    return trimmed || defaultValue;
  }

  if (!trimmed || trimmed === defaultValue || trimmed.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `${name} must be set to a non-default secret of at least ${MIN_JWT_SECRET_LENGTH} characters in production.`,
    );
  }
  return trimmed;
}

const DEFAULT_CORS_ORIGINS: readonly string[] = ["http://localhost:5173"];

function parseCorsOrigins(value: string | undefined): readonly string[] {
  if (!value) return DEFAULT_CORS_ORIGINS;
  const parsed = value
    .split(",")
    .map((entry) => entry.trim().replace(/\/+$/, ""))
    .filter((entry) => entry.length > 0);
  return parsed.length > 0 ? parsed : DEFAULT_CORS_ORIGINS;
}

export function loadServerConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ServerConfig {
  const nodeEnv = env.NODE_ENV?.trim() || "development";
  const isProduction = nodeEnv === "production";
  const corsOrigins = parseCorsOrigins(env.CORS_ORIGIN);
  const [singleOrigin] = corsOrigins;
  const corsOrigin = corsOrigins.length === 1 && singleOrigin !== undefined ? singleOrigin : corsOrigins;

  return {
    nodeEnv,
    port: parsePositiveInt(env.PORT, 3000),
    host: env.HOST?.trim() || "0.0.0.0",
    databaseUrl: env.DATABASE_URL?.trim() || undefined,
    jwtAccessSecret: resolveJwtSecret(
      env.JWT_ACCESS_SECRET,
      DEFAULT_ACCESS_SECRET,
      "JWT_ACCESS_SECRET",
      isProduction,
    ),
    jwtRefreshSecret: resolveJwtSecret(
      env.JWT_REFRESH_SECRET,
      DEFAULT_REFRESH_SECRET,
      "JWT_REFRESH_SECRET",
      isProduction,
    ),
    corsOrigin,
    corsOrigins,
    trustProxy: parseBoolean(env.TRUST_PROXY, true),
    accessTokenTtlSeconds: parsePositiveInt(env.ACCESS_TOKEN_TTL_SECONDS, 15 * 60),
    refreshTokenTtlSeconds: parsePositiveInt(env.REFRESH_TOKEN_TTL_SECONDS, 7 * 24 * 60 * 60),
  };
}
