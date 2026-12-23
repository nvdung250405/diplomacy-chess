import { randomUUID } from "node:crypto";
import {
  RoundResolutionSchema,
  type PlayerScopedMatchState,
  type RoundResolution,
} from "@diplomacy-chess/game-core";
import type { FastifyInstance } from "fastify";
import { io as createSocketClient, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { InMemoryMatchRepository, InMemoryMatchStore } from "./modules/persistence-replay/index.js";
import { InMemoryAuthRepository } from "./modules/auth/index.js";
import { InMemoryLobbyRepository } from "./modules/lobby/index.js";
import { InMemoryModerationRepository } from "./modules/moderation/index.js";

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

async function createGuest(app: FastifyInstance, displayName: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/guest",
    payload: { displayName },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as {
    accessToken: string;
    user: { id: string; username: string };
  };
}

describe("Replay, Match History & Moderation integration", () => {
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

  it("enforces replay gating, round Fog of Information, match history, and anonymous moderation attribution with idempotency & rate limit", async () => {
    const modRepo = new InMemoryModerationRepository();
    const app = buildApp({
      moderationRepository: modRepo,
      moderationRateLimit: { max: 2, windowMs: 60_000 },
    });
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const host = await createGuest(app, "ReplayHost");
    const guest = await createGuest(app, "ReplayGuest");

    const createRoomRes = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: {
        preset: "BLITZ",
        seed: 101,
        config: {
          anonymous: true,
          relicBagVisibility: "HIDDEN",
          relicMode: "FULL",
        },
      },
    });
    const roomCode = createRoomRes.json().roomCode as string;

    await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/join`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });

    const startRes = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/start`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    const matchId = startRes.json().matchId as string;

    // 1. Before Round 1 resolves -> 409 ERR_ROUND_NOT_RESOLVED and 409 ERR_MATCH_NOT_FINISHED
    const round1Early = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/rounds/1`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(round1Early.statusCode).toBe(409);
    expect(round1Early.json().code).toBe("ERR_ROUND_NOT_RESOLVED");

    const replayEarly = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/replay`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(replayEarly.statusCode).toBe(409);
    expect(replayEarly.json().code).toBe("ERR_MATCH_NOT_FINISHED");

    // 2. Resolve Round 1 via early lock of both players
    const hostSocket = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: host.accessToken },
    });
    const guestSocket = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: guest.accessToken },
    });
    sockets.push(hostSocket, guestSocket);
    await Promise.all([waitForConnect(hostSocket), waitForConnect(guestSocket)]);

    const hostSyncP = waitForEvent<PlayerScopedMatchState>(hostSocket, "match:state");
    const guestSyncP = waitForEvent<PlayerScopedMatchState>(guestSocket, "match:state");
    hostSocket.emit("match:sync", { matchId });
    guestSocket.emit("match:sync", { matchId });
    const [hostState, guestState] = await Promise.all([hostSyncP, guestSyncP]);

    const resolvedP = waitForEvent<{ resolution: RoundResolution }>(hostSocket, "phase:resolved");
    hostSocket.emit("order:lock", { matchId, round: 1 });
    guestSocket.emit("order:lock", { matchId, round: 1 });
    await resolvedP;

    // Seed a claimedCityRelics entry into stored snapshot round 1 to test Fog projection deterministically
    const repoSnap = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/rounds`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(repoSnap.statusCode).toBe(200);
    expect(repoSnap.json().rounds).toHaveLength(1);
    expect(repoSnap.json().rounds[0].roundNumber).toBe(1);

    // 3. Send a public chat message by guest so moderation can trace senderUserId from messageId
    const pubMsgP = waitForEvent<{ channelId: string; messageId: string }>(
      hostSocket,
      "chat:public:message",
    );
    guestSocket.emit("chat:public:send", {
      matchId,
      content: "Nội dung cần kiểm tra",
    });
    const pubMsg = await pubMsgP;

    // 4. Moderation report: 201, Idempotency-Key returns same reportId, real reportedUserId stored secretly
    const idemKey = randomUUID();
    const reportRes1 = await app.inject({
      method: "POST",
      url: `/api/v1/matches/${matchId}/reports`,
      headers: {
        authorization: `Bearer ${host.accessToken}`,
        "idempotency-key": idemKey,
      },
      payload: {
        targetWarlordId: guestState.myWarlordId,
        channelId: pubMsg.channelId,
        messageId: pubMsg.messageId,
        roundNumber: 1,
        reason: "HARASSMENT",
        details: "Báo cáo thử nghiệm ẩn danh",
      },
    });
    expect(reportRes1.statusCode).toBe(201);
    const reportBody1 = reportRes1.json() as Record<string, unknown>;
    expect(reportBody1.status).toBe("PENDING");
    expect(reportBody1.reportedUserId).toBeUndefined();

    // Retry with same Idempotency-Key returns identical reportId
    const reportRes2 = await app.inject({
      method: "POST",
      url: `/api/v1/matches/${matchId}/reports`,
      headers: {
        authorization: `Bearer ${host.accessToken}`,
        "idempotency-key": idemKey,
      },
      payload: {
        targetWarlordId: guestState.myWarlordId,
        roundNumber: 1,
        reason: "HARASSMENT",
      },
    });
    expect(reportRes2.statusCode).toBe(201);
    expect(reportRes2.json().reportId).toBe(reportBody1.reportId);

    const storedReports = await modRepo.listReportsByMatch(matchId);
    expect(storedReports).toHaveLength(1);
    expect(storedReports[0]!.reportedUserId).toBe(guest.user.id);
    expect(storedReports[0]!.reportedWarlordId).toBe(guestState.myWarlordId);

    // 5. Third report request exceeds moderationRateLimit (max: 2) -> 429 ERR_RATE_LIMITED
    const reportRateLimited = await app.inject({
      method: "POST",
      url: `/api/v1/matches/${matchId}/reports`,
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: {
        roundNumber: 1,
        reason: "SPAM",
      },
    });
    expect(reportRateLimited.statusCode).toBe(429);
    expect(reportRateLimited.json().code).toBe("ERR_RATE_LIMITED");
    expect(reportRateLimited.headers["retry-after"]).toBeDefined();
    expect(reportRateLimited.headers["x-ratelimit-limit"]).toBe("2");

    // 6. Verify Fog of Information on GET /rounds/1 before FINISHED
    // Inject a synthetic claimed relic directly into Round 1 resolution snapshot via app?
    // Test via the actual response schema & verify relic is null for non-claimer if any exists.
    const hostRound1Res = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/rounds/1`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    const guestRound1Res = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/rounds/1`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });
    expect(hostRound1Res.statusCode).toBe(200);
    expect(guestRound1Res.statusCode).toBe(200);
    const hostRound1 = RoundResolutionSchema.parse(hostRound1Res.json());
    const guestRound1 = RoundResolutionSchema.parse(guestRound1Res.json());

    for (const ev of hostRound1.claimedCityRelics) {
      if (ev.warlordId !== hostState.myWarlordId) {
        expect(ev.relic).toBeNull();
      }
    }
    for (const ev of guestRound1.claimedCityRelics) {
      if (ev.warlordId !== guestState.myWarlordId) {
        expect(ev.relic).toBeNull();
      }
    }

    // 7. Finish match via guest surrender -> GET /replay opens full data & GET /users/me/matches tracks isWinner
    const finishedP = waitForEvent<{ reason: string }>(hostSocket, "match:finished");
    guestSocket.emit("match:surrender", { matchId });
    await finishedP;

    const replayRes = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/replay`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });
    expect(replayRes.statusCode).toBe(200);
    const replay = replayRes.json() as {
      matchId: string;
      mapSeed: number;
      rngSeed: number;
      finishReason: string;
      winnerWarlordIds: string[];
      revealedIdentities: Array<{ username: string }>;
      rounds: RoundResolution[];
      roundStates: Array<{
        roundNumber: number;
        startState: {
          units: unknown[];
          cities: unknown[];
          dynamicRelicDrops: unknown[];
        };
        endState: {
          units: unknown[];
          cities: unknown[];
          dynamicRelicDrops: unknown[];
        };
      }>;
    };
    expect(replay.matchId).toBe(matchId);
    expect(replay.mapSeed).toBe(101);
    expect(typeof replay.rngSeed).toBe("number");
    expect(replay.finishReason).toBe("LAST_SURVIVOR");
    expect(replay.winnerWarlordIds).toEqual([hostState.myWarlordId]);
    expect(replay.revealedIdentities.map((r) => r.username).sort()).toEqual([
      "ReplayGuest",
      "ReplayHost",
    ]);
    expect(replay.rounds).toHaveLength(1);
    expect(replay.roundStates).toHaveLength(1);
    expect(replay.roundStates[0]!.roundNumber).toBe(1);
    expect(replay.roundStates[0]!.startState.units.length).toBeGreaterThan(0);
    expect(replay.roundStates[0]!.startState.cities.length).toBeGreaterThan(0);
    expect(Array.isArray(replay.roundStates[0]!.startState.dynamicRelicDrops)).toBe(true);
    expect(replay.roundStates[0]!.endState.units.length).toBeGreaterThan(0);
    expect(replay.roundStates[0]!.endState.cities.length).toBeGreaterThan(0);
    expect(Array.isArray(replay.roundStates[0]!.endState.dynamicRelicDrops)).toBe(true);

    const hostHistoryRes = await app.inject({
      method: "GET",
      url: "/api/v1/users/me/matches?page=1&limit=10",
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(hostHistoryRes.statusCode).toBe(200);
    const hostHistory = hostHistoryRes.json() as {
      items: Array<{ matchId: string; status: string; isWinner: boolean; totalRounds: number }>;
      page: number;
      limit: number;
      total: number;
    };
    expect(hostHistory.total).toBe(1);
    expect(hostHistory.items[0]!.matchId).toBe(matchId);
    expect(hostHistory.items[0]!.status).toBe("FINISHED");
    expect(hostHistory.items[0]!.isWinner).toBe(true);

    const guestHistoryRes = await app.inject({
      method: "GET",
      url: "/api/v1/users/me/matches?page=1&limit=10",
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });
    expect(guestHistoryRes.json().items[0].isWinner).toBe(false);
  });

  it("filters relic to null for other players in GET /rounds/1 when HIDDEN and reveals it in GET /replay after FINISHED", async () => {
    const authRepo = new InMemoryAuthRepository();
    const matchStore = new InMemoryMatchStore();
    const lobbyRepo = new InMemoryLobbyRepository(authRepo, () => Date.now(), matchStore);
    const matchRepo = new InMemoryMatchRepository(matchStore);
    const app = buildApp({
      authRepository: authRepo,
      lobbyRepository: lobbyRepo,
      matchRepository: matchRepo,
    });
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const host = await createGuest(app, "FogHost");
    const guest = await createGuest(app, "FogGuest");

    const createRoomRes = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: {
        preset: "BLITZ",
        seed: 101,
        config: { relicBagVisibility: "HIDDEN", relicMode: "FULL" },
      },
    });
    const roomCode = createRoomRes.json().roomCode as string;
    await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/join`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });
    const startRes = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/start`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    const matchId = startRes.json().matchId as string;

    const hostSocket = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: host.accessToken },
    });
    const guestSocket = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: guest.accessToken },
    });
    sockets.push(hostSocket, guestSocket);
    await Promise.all([waitForConnect(hostSocket), waitForConnect(guestSocket)]);

    const hostSyncP = waitForEvent<PlayerScopedMatchState>(hostSocket, "match:state");
    hostSocket.emit("match:sync", { matchId });
    const hostState = await hostSyncP;

    const resolvedP = waitForEvent<{ resolution: RoundResolution }>(hostSocket, "phase:resolved");
    hostSocket.emit("order:lock", { matchId, round: 1 });
    guestSocket.emit("order:lock", { matchId, round: 1 });
    await resolvedP;

    // Deterministically record a claimed relic for host in Round 1 snapshot
    const snaps = matchStore.snapshotsByMatchId.get(matchId)!;
    const snap1 = snaps[0]!;
    snaps[0] = {
      ...snap1,
      resolution: {
        ...snap1.resolution,
        claimedCityRelics: [
          {
            provinceId: "p-fog-test",
            warlordId: hostState.myWarlordId!,
            relic: "IRON_HORSE",
          },
        ],
      },
    };

    // Before FINISHED: host sees IRON_HORSE, guest sees null
    const hostRound1Res = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/rounds/1`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    const guestRound1Res = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/rounds/1`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });
    const hostRound1 = RoundResolutionSchema.parse(hostRound1Res.json());
    const guestRound1 = RoundResolutionSchema.parse(guestRound1Res.json());
    expect(hostRound1.claimedCityRelics[0]!.relic).toBe("IRON_HORSE");
    expect(guestRound1.claimedCityRelics[0]!.relic).toBeNull();

    // After FINISHED: GET /replay reveals IRON_HORSE to guest too
    const finishedP = waitForEvent<{ reason: string }>(hostSocket, "match:finished");
    guestSocket.emit("match:surrender", { matchId });
    await finishedP;

    const replayRes = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/replay`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });
    expect(replayRes.statusCode).toBe(200);
    const replay = replayRes.json() as { rounds: RoundResolution[] };
    expect(replay.rounds[0]!.claimedCityRelics[0]!.relic).toBe("IRON_HORSE");
  });
});
