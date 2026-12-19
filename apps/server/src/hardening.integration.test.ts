import { Server as SocketIOServer } from "socket.io";
import { io as createSocketClient, type Socket } from "socket.io-client";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { DiplomacyChatService, InMemoryChatRepository, attachChatSocketGateway } from "./modules/diplomacy-chat/index.js";
import { FakeClock } from "./modules/match-runtime/clock.js";
import { MatchRuntimeService, attachMatchSocketGateway } from "./modules/match-runtime/index.js";
import { InMemoryMatchRepository } from "./modules/persistence-replay/index.js";
import { IdempotencyStore, RateLimiter, isPgUniqueViolation, loadServerConfig } from "./shared/index.js";

function waitForConnect(socket: Socket, timeoutMs = 4000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for socket connect"));
    }, timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for socket event '${event}'`));
    }, timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

describe("Backend Engineering Hardening (P0 + P1 + P2)", () => {
  const apps: FastifyInstance[] = [];
  const sockets: Socket[] = [];

  afterEach(async () => {
    for (const sock of sockets) {
      sock.disconnect();
    }
    sockets.length = 0;

    while (apps.length > 0) {
      const app = apps.pop();
      if (app) await app.close();
    }
  });

  describe("P0: Config, Readiness & Error Safety", () => {
    it("fails fast in production when JWT secrets are missing, default, or too short", () => {
      expect(() => loadServerConfig({ NODE_ENV: "production" })).toThrow(/JWT_ACCESS_SECRET/);
      expect(() =>
        loadServerConfig({
          NODE_ENV: "production",
          JWT_ACCESS_SECRET: "dev-only-jwt-access-secret-change-in-production-32bytes",
          JWT_REFRESH_SECRET: "a-very-strong-production-refresh-secret-32-chars",
        }),
      ).toThrow(/JWT_ACCESS_SECRET/);
      expect(() =>
        loadServerConfig({
          NODE_ENV: "production",
          JWT_ACCESS_SECRET: "short",
          JWT_REFRESH_SECRET: "a-very-strong-production-refresh-secret-32-chars",
        }),
      ).toThrow(/JWT_ACCESS_SECRET/);
      expect(() =>
        loadServerConfig({
          NODE_ENV: "production",
          JWT_ACCESS_SECRET: "a-very-strong-production-access-secret-32-chars",
          JWT_REFRESH_SECRET: "too-short",
        }),
      ).toThrow(/JWT_REFRESH_SECRET/);

      const validProd = loadServerConfig({
        NODE_ENV: "production",
        JWT_ACCESS_SECRET: "prod-access-secret-at-least-32-characters-long",
        JWT_REFRESH_SECRET: "prod-refresh-secret-at-least-32-characters-long",
      });
      expect(validProd.nodeEnv).toBe("production");
      expect(validProd.trustProxy).toBe(true);
    });

    it("normalizes CORS_ORIGIN list and allows PATCH in CORS preflight", async () => {
      const multi = loadServerConfig({
        CORS_ORIGIN: "https://a.com/, http://localhost:4173/ , , https://b.vn///",
      });
      expect(multi.corsOrigins).toEqual([
        "https://a.com",
        "http://localhost:4173",
        "https://b.vn",
      ]);
      expect(multi.corsOrigin).toEqual([
        "https://a.com",
        "http://localhost:4173",
        "https://b.vn",
      ]);

      const defaulted = loadServerConfig({ CORS_ORIGIN: "   " });
      expect(defaulted.corsOrigins).toEqual(["http://localhost:5173"]);
      expect(defaulted.corsOrigin).toBe("http://localhost:5173");

      const app = buildApp({
        config: {
          corsOrigins: multi.corsOrigins,
          corsOrigin: multi.corsOrigin,
        },
      });
      apps.push(app);

      const preflight = await app.inject({
        method: "OPTIONS",
        url: "/api/v1/rooms/ABC123/config",
        headers: {
          origin: "http://localhost:4173",
          "access-control-request-method": "PATCH",
          "access-control-request-headers": "authorization,content-type",
        },
      });

      expect(preflight.statusCode).toBe(204);
      expect(preflight.headers["access-control-allow-origin"]).toBe("http://localhost:4173");
      expect(String(preflight.headers["access-control-allow-methods"] ?? "")).toContain("PATCH");
    });

    it("returns 200 on GET /ready in in-memory mode", async () => {
      const app = buildApp();
      apps.push(app);

      const response = await app.inject({ method: "GET", url: "/ready" });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        status: "ready",
        db: "in-memory",
      });
    });

    it("does not leak internal SQL/runtime error messages over Socket.IO", async () => {
      const app = buildApp({ attachSocket: false });
      apps.push(app);

      const io = new SocketIOServer(app.server, { cors: { origin: "*" } });
      app.addHook("onClose", async () => {
        await new Promise<void>((resolve) => io.close(() => resolve()));
      });
      const address = await app.listen({ port: 0, host: "127.0.0.1" });

      const fakeMatchRuntime = new MatchRuntimeService({
        repository: new InMemoryMatchRepository(),
      });
      vi.spyOn(fakeMatchRuntime, "getPlayerScopedState").mockRejectedValue(
        new Error("FATAL: password authentication failed for user postgres"),
      );

      const fakeChatService = new DiplomacyChatService({
        repository: new InMemoryChatRepository(),
        matchContextLoader: async () => {
          throw new Error("SELECT secret FROM internal_table failed");
        },
      });

      io.use((socket, next) => {
        (socket.data as { authUser?: { userId: string; isGuest: boolean } }).authUser = {
          userId: "11111111-1111-4111-8111-111111111111",
          isGuest: true,
        };
        next();
      });
      attachMatchSocketGateway(io, fakeMatchRuntime, {
        draftSaveRateLimit: { max: 5, windowMs: 10_000 },
      });
      attachChatSocketGateway(io, fakeChatService, {
        messageRateLimit: { max: 2, windowMs: 10_000 },
      });

      const client = createSocketClient(address, {
        transports: ["websocket"],
        reconnection: false,
      });
      sockets.push(client);
      await waitForConnect(client);

      const matchErrPromise = waitForEvent<{ code: string; message: string }>(
        client,
        "socket:error",
      );
      client.emit("match:sync", { matchId: "22222222-2222-4222-8222-222222222222" });
      const matchErr = await matchErrPromise;
      expect(matchErr.code).toBe("ERR_INTERNAL");
      expect(matchErr.message).toBe("Internal server error.");

      const chatErrPromise = waitForEvent<{ code: string; message: string }>(
        client,
        "socket:error",
      );
      client.emit("chat:public:send", {
        matchId: "22222222-2222-4222-8222-222222222222",
        content: "hello",
      });
      const chatErr = await chatErrPromise;
      expect(chatErr.code).toBe("ERR_INTERNAL");
      expect(chatErr.message).toBe("Internal server error.");

      // Verify WebSocket rate limit triggers ERR_RATE_LIMITED
      const chatErr2 = waitForEvent<{ code: string; message: string }>(client, "socket:error");
      client.emit("chat:public:send", {
        matchId: "22222222-2222-4222-8222-222222222222",
        content: "second",
      });
      await chatErr2;

      const rateLimitErrPromise = waitForEvent<{ code: string; message: string }>(
        client,
        "socket:error",
      );
      client.emit("chat:public:send", {
        matchId: "22222222-2222-4222-8222-222222222222",
        content: "third",
      });
      const rateLimitErr = await rateLimitErrPromise;
      expect(rateLimitErr.code).toBe("ERR_RATE_LIMITED");
    });
  });

  describe("P1: Concurrency & Eviction", () => {
    it("allows only one match creation on concurrent double startMatch", async () => {
      const app = buildApp();
      apps.push(app);

      const host = (
        await app.inject({ method: "POST", url: "/api/v1/auth/guest", payload: { displayName: "Host" } })
      ).json();
      const guest = (
        await app.inject({ method: "POST", url: "/api/v1/auth/guest", payload: { displayName: "Guest" } })
      ).json();

      const room = (
        await app.inject({
          method: "POST",
          url: "/api/v1/rooms",
          headers: { authorization: `Bearer ${host.accessToken}` },
          payload: { preset: "BLITZ", seed: 101 },
        })
      ).json();

      await app.inject({
        method: "POST",
        url: `/api/v1/rooms/${room.roomCode}/join`,
        headers: { authorization: `Bearer ${guest.accessToken}` },
      });

      const [res1, res2] = await Promise.all([
        app.inject({
          method: "POST",
          url: `/api/v1/rooms/${room.roomCode}/start`,
          headers: { authorization: `Bearer ${host.accessToken}` },
        }),
        app.inject({
          method: "POST",
          url: `/api/v1/rooms/${room.roomCode}/start`,
          headers: { authorization: `Bearer ${host.accessToken}` },
        }),
      ]);

      const statuses = [res1.statusCode, res2.statusCode].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const conflictRes = res1.statusCode === 409 ? res1 : res2;
      expect(conflictRes.json().code).toBe("ERR_ROOM_NOT_OPEN");
    });

    it("prevents concurrent joinRoom from exceeding maxPlayers", async () => {
      const app = buildApp();
      apps.push(app);

      const tokens: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        const auth = (
          await app.inject({
            method: "POST",
            url: "/api/v1/auth/guest",
            payload: { displayName: `Player${i}` },
          })
        ).json();
        tokens.push(auth.accessToken as string);
      }

      // mapSize = 5 => maxPlayers = 5; host occupies slot 1
      const room = (
        await app.inject({
          method: "POST",
          url: "/api/v1/rooms",
          headers: { authorization: `Bearer ${tokens[0]}` },
          payload: { preset: "BLITZ", seed: 101 },
        })
      ).json();

      // Fill slots 2, 3, 4
      for (let i = 1; i <= 3; i += 1) {
        const joinRes = await app.inject({
          method: "POST",
          url: `/api/v1/rooms/${room.roomCode}/join`,
          headers: { authorization: `Bearer ${tokens[i]}` },
        });
        expect(joinRes.statusCode).toBe(200);
      }

      // Concurrent race for slot 5
      const [race1, race2] = await Promise.all([
        app.inject({
          method: "POST",
          url: `/api/v1/rooms/${room.roomCode}/join`,
          headers: { authorization: `Bearer ${tokens[4]}` },
        }),
        app.inject({
          method: "POST",
          url: `/api/v1/rooms/${room.roomCode}/join`,
          headers: { authorization: `Bearer ${tokens[5]}` },
        }),
      ]);

      const statuses = [race1.statusCode, race2.statusCode].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const fullRes = race1.statusCode === 409 ? race1 : race2;
      expect(fullRes.json().code).toBe("ERR_ROOM_FULL");

      const detail = (
        await app.inject({
          method: "GET",
          url: `/api/v1/rooms/${room.roomCode}`,
          headers: { authorization: `Bearer ${tokens[0]}` },
        })
      ).json();
      expect(detail.members).toHaveLength(5);
    });

    it("evicts finished match from RAM after TTL while replay/state reads still succeed from repository", async () => {
      const clock = new FakeClock(Date.UTC(2026, 0, 1, 0, 0, 0));
      const app = buildApp({
        matchClock: clock,
        finishedMatchEvictionTtlMs: 60_000,
      });
      apps.push(app);

      const host = (
        await app.inject({ method: "POST", url: "/api/v1/auth/guest", payload: { displayName: "Host" } })
      ).json();
      const guest = (
        await app.inject({ method: "POST", url: "/api/v1/auth/guest", payload: { displayName: "Guest" } })
      ).json();

      const room = (
        await app.inject({
          method: "POST",
          url: "/api/v1/rooms",
          headers: { authorization: `Bearer ${host.accessToken}` },
          payload: { preset: "BLITZ", seed: 101 },
        })
      ).json();
      await app.inject({
        method: "POST",
        url: `/api/v1/rooms/${room.roomCode}/join`,
        headers: { authorization: `Bearer ${guest.accessToken}` },
      });
      const started = (
        await app.inject({
          method: "POST",
          url: `/api/v1/rooms/${room.roomCode}/start`,
          headers: { authorization: `Bearer ${host.accessToken}` },
        })
      ).json();
      const matchId = started.matchId as string;

      // Finish match via surrender
      const surrenderResult = await app.matchRuntime.surrender(matchId, guest.user.id);
      expect(surrenderResult.finished).toBe(true);
      expect(app.matchRuntime.getRuntimeSnapshotForTest(matchId)).not.toBeNull();

      // Advance clock past TTL -> evicted from activeMatches
      clock.advanceBy(60_001);
      expect(app.matchRuntime.getRuntimeSnapshotForTest(matchId)).toBeNull();

      // Reads still succeed via repository fallback
      const stateRes = await app.inject({
        method: "GET",
        url: `/api/v1/matches/${matchId}`,
        headers: { authorization: `Bearer ${host.accessToken}` },
      });
      expect(stateRes.statusCode).toBe(200);
      expect(stateRes.json().matchStatus).toBe("FINISHED");

      const replayRes = await app.inject({
        method: "GET",
        url: `/api/v1/matches/${matchId}/replay`,
        headers: { authorization: `Bearer ${host.accessToken}` },
      });
      expect(replayRes.statusCode).toBe(200);
      expect(replayRes.json().matchId).toBe(matchId);

      // Should not re-cache FINISHED match in activeMatches
      expect(app.matchRuntime.getRuntimeSnapshotForTest(matchId)).toBeNull();
    });
  });

  describe("P2: Defense-in-Depth", () => {
    it("rejects outsider joining a private room over Socket.IO with ERR_FORBIDDEN and emits room:state only to joiner", async () => {
      const app = buildApp();
      apps.push(app);
      const address = await app.listen({ port: 0, host: "127.0.0.1" });

      const host = (
        await app.inject({ method: "POST", url: "/api/v1/auth/guest", payload: { displayName: "PrivHost" } })
      ).json();
      const member = (
        await app.inject({ method: "POST", url: "/api/v1/auth/guest", payload: { displayName: "PrivMember" } })
      ).json();
      const outsider = (
        await app.inject({ method: "POST", url: "/api/v1/auth/guest", payload: { displayName: "Outsider" } })
      ).json();

      const room = (
        await app.inject({
          method: "POST",
          url: "/api/v1/rooms",
          headers: { authorization: `Bearer ${host.accessToken}` },
          payload: { preset: "BLITZ", seed: 101, isPublic: false },
        })
      ).json();
      await app.inject({
        method: "POST",
        url: `/api/v1/rooms/${room.roomCode}/join`,
        headers: { authorization: `Bearer ${member.accessToken}` },
      });

      const hostSocket = createSocketClient(address, {
        transports: ["websocket"],
        reconnection: false,
        auth: { token: host.accessToken },
      });
      const memberSocket = createSocketClient(address, {
        transports: ["websocket"],
        reconnection: false,
        auth: { token: member.accessToken },
      });
      const outsiderSocket = createSocketClient(address, {
        transports: ["websocket"],
        reconnection: false,
        auth: { token: outsider.accessToken },
      });
      sockets.push(hostSocket, memberSocket, outsiderSocket);
      await Promise.all([
        waitForConnect(hostSocket),
        waitForConnect(memberSocket),
        waitForConnect(outsiderSocket),
      ]);

      // Host joins room first
      const hostInitialState = waitForEvent<{ roomCode: string }>(hostSocket, "room:state");
      hostSocket.emit("room:join", { roomCode: room.roomCode });
      await hostInitialState;

      // Track if host receives spurious room:state when member joins socket room
      let hostReceivedExtraState = false;
      hostSocket.on("room:state", () => {
        hostReceivedExtraState = true;
      });

      const memberState = waitForEvent<{ roomCode: string }>(memberSocket, "room:state");
      memberSocket.emit("room:join", { roomCode: room.roomCode });
      expect((await memberState).roomCode).toBe(room.roomCode);

      // Outsider is rejected with ERR_FORBIDDEN
      const outsiderError = waitForEvent<{ code: string; message: string }>(
        outsiderSocket,
        "socket:error",
      );
      outsiderSocket.emit("room:join", { roomCode: room.roomCode });
      expect((await outsiderError).code).toBe("ERR_FORBIDDEN");
      expect(hostReceivedExtraState).toBe(false);
    });

    it("returns 409 ERR_CONFLICT (never 500) on concurrent duplicate email register", async () => {
      const app = buildApp();
      apps.push(app);

      const payload = {
        email: "race@daiviet.vn",
        username: "RaceUser",
        password: "StrongPassword123!",
      };
      const [r1, r2] = await Promise.all([
        app.inject({ method: "POST", url: "/api/v1/auth/register", payload }),
        app.inject({ method: "POST", url: "/api/v1/auth/register", payload }),
      ]);

      const statuses = [r1.statusCode, r2.statusCode].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);
      const conflict = r1.statusCode === 409 ? r1 : r2;
      expect(conflict.json().code).toBe("ERR_CONFLICT");

      expect(isPgUniqueViolation({ code: "23505" })).toBe(true);
      expect(isPgUniqueViolation({ cause: { code: "23505" } })).toBe(true);
      expect(isPgUniqueViolation({ code: "22P02" })).toBe(false);
    });

    it("bounds memory for RateLimiter and IdempotencyStore via maxEntries pruning", () => {
      let nowMs = 1_000;
      const limiter = new RateLimiter({ max: 5, windowMs: 1_000, maxEntries: 3 }, () => nowMs);
      limiter.consume("a");
      limiter.consume("b");
      limiter.consume("c");
      expect(limiter.getSize()).toBe(3);
      limiter.consume("d");
      expect(limiter.getSize()).toBe(3);

      nowMs += 2_000;
      limiter.consume("e");
      expect(limiter.getSize()).toBeLessThanOrEqual(3);

      const idem = new IdempotencyStore(1_000, () => nowMs, 3);
      idem.set("u1", "POST", "/r", "k1", 201, { ok: 1 });
      idem.set("u2", "POST", "/r", "k2", 201, { ok: 2 });
      idem.set("u3", "POST", "/r", "k3", 201, { ok: 3 });
      expect(idem.getSize()).toBe(3);
      idem.set("u4", "POST", "/r", "k4", 201, { ok: 4 });
      expect(idem.getSize()).toBe(3);
    });
  });
});
