import type { FastifyInstance } from "fastify";
import type { IdempotencyStore } from "../../shared/idempotency.js";
import { createRateLimitHook, type RateLimiter } from "../../shared/rate-limit.js";
import { createAuthHook, requireAuthUser, type AuthService } from "../auth/index.js";
import {
  CreateRoomBodySchema,
  ListRoomsQuerySchema,
  MapPreviewQuerySchema,
  RoomCodeParamSchema,
  UpdateRoomConfigBodySchema,
} from "./schemas.js";
import type { LobbyService } from "./service.js";

const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

export function registerLobbyRoutes(
  app: FastifyInstance,
  authService: AuthService,
  lobbyService: LobbyService,
  mapPreviewRateLimiter: RateLimiter,
  idempotencyStore: IdempotencyStore,
): void {
  const authHook = createAuthHook(authService);
  const previewRateLimitHook = createRateLimitHook(mapPreviewRateLimiter, "map-preview");

  // Maps endpoints (public)
  app.get("/api/v1/maps/presets", async (_request, reply) => {
    return reply.code(200).send(lobbyService.listMapPresets());
  });

  app.get(
    "/api/v1/maps/preview",
    { preHandler: [previewRateLimitHook] },
    async (request, reply) => {
      const query = MapPreviewQuerySchema.parse(request.query);
      const snapshot = lobbyService.previewMap(query.mapSize, query.seed);
      reply.header("Cache-Control", IMMUTABLE_CACHE_CONTROL);
      reply.header("Vary", "Origin");
      return reply.code(200).send(snapshot);
    },
  );

  // Rooms / Lobby endpoints (bearerAuth required)
  app.get(
    "/api/v1/rooms",
    { preHandler: [authHook] },
    async (request, reply) => {
      const query = ListRoomsQuerySchema.parse(request.query);
      const result = await lobbyService.listRooms(query);
      return reply.code(200).send(result);
    },
  );

  app.post(
    "/api/v1/rooms",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const idempotencyKey = idempotencyStore.parseHeaderKey(request.headers["idempotency-key"]);
      if (idempotencyKey) {
        const cached = idempotencyStore.get(
          authUser.userId,
          request.method,
          request.url,
          idempotencyKey,
        );
        if (cached) {
          return reply.code(cached.statusCode).send(cached.body);
        }
      }

      const body = CreateRoomBodySchema.parse(request.body ?? {});
      const detail = await lobbyService.createRoom(authUser, body);

      if (idempotencyKey) {
        idempotencyStore.set(
          authUser.userId,
          request.method,
          request.url,
          idempotencyKey,
          201,
          detail,
        );
      }

      return reply.code(201).send(detail);
    },
  );

  app.get(
    "/api/v1/rooms/:roomCode",
    { preHandler: [authHook] },
    async (request, reply) => {
      const params = RoomCodeParamSchema.parse(request.params);
      const detail = await lobbyService.getRoom(params.roomCode);
      return reply.code(200).send(detail);
    },
  );

  app.patch(
    "/api/v1/rooms/:roomCode/config",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const params = RoomCodeParamSchema.parse(request.params);
      const body = UpdateRoomConfigBodySchema.parse(request.body ?? {});
      const detail = await lobbyService.updateRoomConfig(authUser, params.roomCode, body);
      return reply.code(200).send(detail);
    },
  );

  app.post(
    "/api/v1/rooms/:roomCode/join",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const params = RoomCodeParamSchema.parse(request.params);
      const detail = await lobbyService.joinRoom(authUser, params.roomCode);
      return reply.code(200).send(detail);
    },
  );

  app.post(
    "/api/v1/rooms/:roomCode/leave",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const params = RoomCodeParamSchema.parse(request.params);
      const result = await lobbyService.leaveRoom(authUser, params.roomCode);
      return reply.code(200).send(result);
    },
  );

  app.post(
    "/api/v1/rooms/:roomCode/start",
    { preHandler: [authHook] },
    async (request, reply) => {
      const authUser = requireAuthUser(request);
      const params = RoomCodeParamSchema.parse(request.params);
      const idempotencyKey = idempotencyStore.parseHeaderKey(request.headers["idempotency-key"]);
      if (idempotencyKey) {
        const cached = idempotencyStore.get(
          authUser.userId,
          request.method,
          request.url,
          idempotencyKey,
        );
        if (cached) {
          return reply.code(cached.statusCode).send(cached.body);
        }
      }

      const started = await lobbyService.startMatch(authUser, params.roomCode);

      if (idempotencyKey) {
        idempotencyStore.set(
          authUser.userId,
          request.method,
          request.url,
          idempotencyKey,
          201,
          started,
        );
      }

      return reply.code(201).send(started);
    },
  );
}
