import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { AppError } from "../../shared/errors.js";
import { createRateLimitHook, type RateLimiter } from "../../shared/rate-limit.js";
import type { AuthService } from "./service.js";
import type { AuthenticatedUser } from "./types.js";

const RegisterRequestSchema = z
  .object({
    email: z.string().email(),
    username: z.string().min(3).max(24),
    password: z.string().min(8).max(128),
  })
  .strict();

const LoginRequestSchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(1),
  })
  .strict();

const GuestAuthRequestSchema = z
  .object({
    displayName: z.string().min(2).max(24).optional(),
  })
  .strict();

const UpgradeGuestRequestSchema = z
  .object({
    email: z.string().email(),
    username: z.string().min(3).max(24),
    password: z.string().min(8).max(128),
  })
  .strict();

const RefreshTokenRequestSchema = z
  .object({
    refreshToken: z.string().min(1),
  })
  .strict();

const LogoutRequestSchema = z
  .object({
    refreshToken: z.string().min(1).optional(),
  })
  .strict();

declare module "fastify" {
  interface FastifyRequest {
    authUser?: AuthenticatedUser;
  }
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) return null;
  const parts = authorizationHeader.split(" ");
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== "bearer" || !parts[1]) {
    return null;
  }
  return parts[1].trim();
}

export function createAuthHook(authService: AuthService) {
  return async (request: FastifyRequest): Promise<void> => {
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      throw new AppError(401, "ERR_UNAUTHORIZED", "Missing Bearer access token.");
    }
    request.authUser = await authService.verifyAccessToken(token);
  };
}

export function requireAuthUser(request: FastifyRequest): AuthenticatedUser {
  if (!request.authUser) {
    throw new AppError(401, "ERR_UNAUTHORIZED", "Authentication required.");
  }
  return request.authUser;
}

export function registerAuthRoutes(
  app: FastifyInstance,
  authService: AuthService,
  authRateLimiter: RateLimiter,
): void {
  const rateLimitHook = createRateLimitHook(authRateLimiter, "auth");
  const authHook = createAuthHook(authService);

  app.post(
    "/api/v1/auth/register",
    { preHandler: [rateLimitHook] },
    async (request, reply) => {
      const body = RegisterRequestSchema.parse(request.body);
      const result = await authService.register(body);
      return reply.code(201).send(result);
    },
  );

  app.post(
    "/api/v1/auth/login",
    { preHandler: [rateLimitHook] },
    async (request, reply) => {
      const body = LoginRequestSchema.parse(request.body);
      const result = await authService.login(body);
      return reply.code(200).send(result);
    },
  );

  app.post(
    "/api/v1/auth/guest",
    { preHandler: [rateLimitHook] },
    async (request, reply) => {
      const body = request.body === undefined || request.body === null
        ? {}
        : GuestAuthRequestSchema.parse(request.body);
      const result = await authService.createGuest(body);
      return reply.code(201).send(result);
    },
  );

  app.post(
    "/api/v1/auth/upgrade-guest",
    { preHandler: [rateLimitHook, authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const body = UpgradeGuestRequestSchema.parse(request.body);
      const result = await authService.upgradeGuest(authUser.userId, body);
      return reply.code(200).send(result);
    },
  );

  app.post(
    "/api/v1/auth/refresh",
    { preHandler: [rateLimitHook] },
    async (request, reply) => {
      const body = RefreshTokenRequestSchema.parse(request.body);
      const result = await authService.refresh(body.refreshToken);
      return reply.code(200).send(result);
    },
  );

  app.post(
    "/api/v1/auth/logout",
    { preHandler: [rateLimitHook, authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const body = request.body === undefined || request.body === null
        ? {}
        : LogoutRequestSchema.parse(request.body);
      await authService.logout(authUser.userId, body.refreshToken);
      return reply.code(204).send();
    },
  );

  app.get(
    "/api/v1/users/me",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const profile = await authService.getCurrentUser(authUser.userId);
      return reply.code(200).send(profile);
    },
  );
}
