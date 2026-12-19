import {
  MapSnapshotV25Schema,
  PlayerScopedMatchStateSchema,
  type MapSnapshotV25,
  type PlayerScopedMatchState,
  type RoundResolution,
} from "@diplomacy-chess/game-core";
import type { FastifyInstance } from "fastify";
import { io as createSocketClient, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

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

describe("Match Runtime REST & Socket.IO integration", () => {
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

  it("enforces Fog of Information, anti-BOPLA, immutable /map, and full flow through match:finished", async () => {
    const app = buildApp();
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const host = await createGuest(app, "SecretHostName");
    const guest = await createGuest(app, "SecretGuestName");
    const outsider = await createGuest(app, "OutsiderUser");

    // Create BLITZ room with anonymous=true, relicBagVisibility=HIDDEN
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
    expect(startRes.statusCode).toBe(201);
    const matchId = startRes.json().matchId as string;

    // 1. GET /matches/:matchId/map -> immutable cache; outsider -> 403
    const outsiderMap = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/map`,
      headers: { authorization: `Bearer ${outsider.accessToken}` },
    });
    expect(outsiderMap.statusCode).toBe(403);

    const mapRes = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}/map`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(mapRes.statusCode).toBe(200);
    expect(mapRes.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    expect(String(mapRes.headers.vary ?? "")).toContain("Origin");
    const mapSnapshot = MapSnapshotV25Schema.parse(mapRes.json()) as MapSnapshotV25;

    // 2. GET /matches/:matchId -> PlayerScopedMatchState with mapMeta, NO mapSnapshot
    const hostStateRes = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(hostStateRes.statusCode).toBe(200);
    const hostStateRaw = hostStateRes.json() as Record<string, unknown>;
    expect(hostStateRaw.mapSnapshot).toBeUndefined();
    const hostState = PlayerScopedMatchStateSchema.parse(hostStateRaw);
    expect(hostState.mapMeta).toEqual({
      mapSize: 5,
      mapSeed: 101,
      generatorVersion: "2.5.0",
    });

    // Connect both sockets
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
    const [syncedHost, syncedGuest] = await Promise.all([hostSyncP, guestSyncP]);

    // Anonymous names must hide real usernames while ACTIVE
    for (const faction of syncedGuest.factions) {
      expect(faction.displayName).not.toBe("SecretHostName");
      expect(faction.displayName).not.toBe("SecretGuestName");
      expect(faction.publicRelicBag).toBeNull();
    }

    // 3. Anti-BOPLA: sending warlordId in order:draft:save must emit socket:error ERR_INVALID_ORDER
    const hostUnit = syncedHost.units.find((u) => u.warlordId === syncedHost.myWarlordId)!;
    const boplaErrorP = waitForEvent<{ code: string }>(hostSocket, "socket:error");
    hostSocket.emit("order:draft:save", {
      matchId,
      round: 1,
      orders: [
        {
          warlordId: syncedGuest.myWarlordId,
          unitProvinceId: hostUnit.provinceId,
          actionType: "DEFEND",
          targetProvinceId: hostUnit.provinceId,
          relic: null,
          orderIndex: 0,
        },
      ],
    });
    const boplaErr = await boplaErrorP;
    expect(boplaErr.code).toBe("ERR_INVALID_ORDER");

    // 4. Host saves valid order (try targeting adjacent neutral city to test relic claiming fog)
    const neutralIds = new Set(
      syncedHost.cities.filter((c) => c.ownerWarlordId === null).map((c) => c.provinceId),
    );
    let orderTarget = hostUnit.provinceId;
    let orderAction: "ATTACK" | "DEFEND" = "DEFEND";
    let pickedUnitProvince = hostUnit.provinceId;

    outer: for (const unit of syncedHost.units.filter((u) => u.warlordId === syncedHost.myWarlordId)) {
      for (const edge of mapSnapshot.edges) {
        if (!edge.directLand && edge.engineType !== "land") continue;
        const nb =
          edge.u === unit.provinceId ? edge.v : edge.v === unit.provinceId ? edge.u : null;
        if (nb && neutralIds.has(nb)) {
          pickedUnitProvince = unit.provinceId;
          orderTarget = nb;
          orderAction = "ATTACK";
          break outer;
        }
      }
    }

    const hostSavedP = waitForEvent<PlayerScopedMatchState>(hostSocket, "match:state");
    hostSocket.emit("order:draft:save", {
      matchId,
      round: 1,
      orders: [
        {
          unitProvinceId: pickedUnitProvince,
          actionType: orderAction,
          targetProvinceId: orderTarget,
          relic: null,
          orderIndex: 0,
        },
      ],
    });
    const hostSaved = await hostSavedP;
    expect(hostSaved.myOrders).toHaveLength(1);

    // Guest MUST NOT see host's draft order via REST or Socket match:sync
    const guestRest = await app.inject({
      method: "GET",
      url: `/api/v1/matches/${matchId}`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });
    const guestRestState = PlayerScopedMatchStateSchema.parse(guestRest.json());
    expect(guestRestState.myOrders).toEqual([]);
    expect(guestRestState.lockProgress).toEqual({ lockedCount: 0, activeCount: 2 });

    // 5. Host locks -> guest sees progress { lockedCount: 1, activeCount: 2 }
    const progressP = waitForEvent<{ lockedCount: number; activeCount: number }>(
      guestSocket,
      "order:lock:progress",
    );
    hostSocket.emit("order:lock", { matchId, round: 1 });
    const progress = await progressP;
    expect(progress).toEqual({ round: 1, lockedCount: 1, activeCount: 2 });

    // 6. Guest locks -> both receive phase:resolved & phase:changed
    const hostResolvedP = waitForEvent<{ resolution: RoundResolution }>(hostSocket, "phase:resolved");
    const guestResolvedP = waitForEvent<{ resolution: RoundResolution }>(
      guestSocket,
      "phase:resolved",
    );
    const hostPhaseChangedP = waitForEvent<{ phase: string; state: PlayerScopedMatchState }>(
      hostSocket,
      "phase:changed",
    );
    guestSocket.emit("order:lock", { matchId, round: 1 });

    const [hostResolved, guestResolved, hostPhaseChanged] = await Promise.all([
      hostResolvedP,
      guestResolvedP,
      hostPhaseChangedP,
    ]);
    expect(hostPhaseChanged.state.mapMeta.mapSize).toBe(5);
    expect((hostPhaseChanged.state as unknown as Record<string, unknown>).mapSnapshot).toBeUndefined();

    // Fog check on relic claiming: if host claimed a city relic, host sees relic !== null, guest sees null
    if (hostResolved.resolution.claimedCityRelics.length > 0) {
      expect(hostResolved.resolution.claimedCityRelics[0]!.relic).not.toBeNull();
      expect(guestResolved.resolution.claimedCityRelics[0]!.relic).toBeNull();
    }

    // 7. Explicitly verify runtime Fog projection when a relic is claimed with HIDDEN visibility
    const runtimeSnap = app.matchRuntime.getRuntimeSnapshotForTest(matchId)!;
    if (runtimeSnap.lastRoundResolution && runtimeSnap.lastRoundResolution.claimedCityRelics.length === 0) {
      runtimeSnap.lastRoundResolution = {
        ...runtimeSnap.lastRoundResolution,
        claimedCityRelics: [
          {
            provinceId: "p-test",
            warlordId: syncedHost.myWarlordId!,
            relic: "IRON_HORSE",
          },
        ],
      };
      const hostView = await app.matchRuntime.getPlayerScopedState(matchId, host.user.id);
      const guestView = await app.matchRuntime.getPlayerScopedState(matchId, guest.user.id);
      expect(hostView.lastRoundResolution!.claimedCityRelics[0]!.relic).toBe("IRON_HORSE");
      expect(guestView.lastRoundResolution!.claimedCityRelics[0]!.relic).toBeNull();
    }

    // 8. Guest surrenders -> both receive match:finished with revealedIdentities showing real usernames
    const finishedP = waitForEvent<{
      reason: string;
      winnerWarlordIds: string[];
      revealedIdentities: Array<{ warlordId: string; userId: string; username: string }>;
    }>(hostSocket, "match:finished");
    guestSocket.emit("match:surrender", { matchId });
    const finished = await finishedP;

    expect(finished.reason).toBe("LAST_SURVIVOR");
    expect(finished.winnerWarlordIds).toEqual([syncedHost.myWarlordId]);
    expect(finished.revealedIdentities.map((i) => i.username).sort()).toEqual([
      "SecretGuestName",
      "SecretHostName",
    ]);
  });
});
