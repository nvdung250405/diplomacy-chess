import { randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { AppError } from "../../shared/errors.js";
import type { ServerConfig } from "../../shared/config.js";
import type { AuthenticatedUser } from "./types.js";

export interface TokenPair {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresInSeconds: number;
  readonly refreshExpiresAt: Date;
}

export interface TokenService {
  issueTokenPair(user: AuthenticatedUser): Promise<TokenPair>;
  verifyAccessToken(token: string): Promise<AuthenticatedUser>;
  verifyRefreshToken(token: string): Promise<AuthenticatedUser>;
}

export function createTokenService(
  config: Pick<
    ServerConfig,
    "jwtAccessSecret" | "jwtRefreshSecret" | "accessTokenTtlSeconds" | "refreshTokenTtlSeconds"
  >,
  now: () => number = () => Date.now(),
): TokenService {
  const accessKey = new TextEncoder().encode(config.jwtAccessSecret);
  const refreshKey = new TextEncoder().encode(config.jwtRefreshSecret);

  return {
    async issueTokenPair(user: AuthenticatedUser): Promise<TokenPair> {
      const nowSeconds = Math.floor(now() / 1000);
      const accessExp = nowSeconds + config.accessTokenTtlSeconds;
      const refreshExp = nowSeconds + config.refreshTokenTtlSeconds;

      const accessToken = await new SignJWT({
        isGuest: user.isGuest,
        typ: "access",
      })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(user.userId)
        .setJti(randomUUID())
        .setIssuedAt(nowSeconds)
        .setExpirationTime(accessExp)
        .sign(accessKey);

      const refreshToken = await new SignJWT({
        isGuest: user.isGuest,
        typ: "refresh",
      })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(user.userId)
        .setJti(randomUUID())
        .setIssuedAt(nowSeconds)
        .setExpirationTime(refreshExp)
        .sign(refreshKey);

      return {
        accessToken,
        refreshToken,
        expiresInSeconds: config.accessTokenTtlSeconds,
        refreshExpiresAt: new Date(refreshExp * 1000),
      };
    },

    async verifyAccessToken(token: string): Promise<AuthenticatedUser> {
      try {
        const { payload } = await jwtVerify(token, accessKey, {
          algorithms: ["HS256"],
          currentDate: new Date(now()),
        });
        if (payload.typ !== "access" || typeof payload.sub !== "string") {
          throw new AppError(401, "ERR_UNAUTHORIZED", "Invalid access token.");
        }
        return {
          userId: payload.sub,
          isGuest: Boolean(payload.isGuest),
        };
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(401, "ERR_UNAUTHORIZED", "Invalid or expired access token.");
      }
    },

    async verifyRefreshToken(token: string): Promise<AuthenticatedUser> {
      try {
        const { payload } = await jwtVerify(token, refreshKey, {
          algorithms: ["HS256"],
          currentDate: new Date(now()),
        });
        if (payload.typ !== "refresh" || typeof payload.sub !== "string") {
          throw new AppError(401, "ERR_UNAUTHORIZED", "Invalid refresh token.");
        }
        return {
          userId: payload.sub,
          isGuest: Boolean(payload.isGuest),
        };
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(401, "ERR_UNAUTHORIZED", "Invalid or expired refresh token.");
      }
    },
  };
}
