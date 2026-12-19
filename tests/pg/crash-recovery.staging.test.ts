import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { OrderInput, PlayerScopedMatchState } from "@diplomacy-chess/game-core";
import { io, type Socket } from "socket.io-client";
import { describe, expect, it } from "vitest";

const STAGING_API_URL = (process.env.STAGING_API_URL ?? "http://localhost:3000").replace(/\/$/, "");
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

interface AuthResponse {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly user: { readonly id: string; readonly username: string };
}

interface RoomDetailResponse {
  readonly roomCode: string;
}

interface StartMatchResponse {
  readonly matchId: string;
}

async function apiJson<T>(
  pathname: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (init.token) {
    headers.Authorization = `Bearer ${init.token}`;
  }

  const response = await fetch(`${STAGING_API_URL}${pathname}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`${init.method ?? "GET"} ${pathname} failed (${response.status}): ${text}`);
  }
  return (await response.json()) as T;
}

async function waitForServerHealth(timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${STAGING_API_URL}/health`);
      if (res.ok) return;
    } catch {
      // Server container is still restarting
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Staging server at ${STAGING_API_URL}/health did not recover within ${timeoutMs}ms.`);
}

function connectSocket(token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(STAGING_API_URL, {
      auth: { token },
      transports: ["websocket"],
      reconnection: false,
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error("Timed out connecting staging Socket.IO client."));
    }, 10_000);

    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent<T>(socket: Socket, eventName: string, timeoutMs = 10_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for socket event '${eventName}'.`));
    }, timeoutMs);

    socket.once(eventName, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

describe("Container Crash Recovery (Staging)", () => {
  it("preserves active match state and locked Phase 1 orders across server container restart", async () => {
    await waitForServerHealth();

    // 1. Create two guests and start a BLITZ match
    const guestA = await apiJson<AuthResponse>("/api/v1/auth/guest", {
      method: "POST",
      body: { displayName: "RecoverA" },
    });
    const guestB = await apiJson<AuthResponse>("/api/v1/auth/guest", {
      method: "POST",
      body: { displayName: "RecoverB" },
    });

    const room = await apiJson<RoomDetailResponse>("/api/v1/rooms", {
      method: "POST",
      token: guestA.accessToken,
      body: { preset: "BLITZ", isPublic: true, seed: 202 },
    });

    await apiJson(`/api/v1/rooms/${room.roomCode}/join`, {
      method: "POST",
      token: guestB.accessToken,
    });

    const started = await apiJson<StartMatchResponse>(`/api/v1/rooms/${room.roomCode}/start`, {
      method: "POST",
      token: guestA.accessToken,
    });

    // 2. Player A saves one valid DEFEND order and locks Phase 1 (Player B stays unlocked)
    const socketA = await connectSocket(guestA.accessToken);
    try {
      const initialSyncPromise = waitForEvent<PlayerScopedMatchState>(socketA, "match:state");
      socketA.emit("match:sync", { matchId: started.matchId });
      const initialState = await initialSyncPromise;

      const unitA = initialState.units.find((u) => u.warlordId === initialState.myWarlordId);
      expect(unitA).toBeDefined();

      const orderInput: OrderInput = {
        unitProvinceId: unitA!.provinceId,
        actionType: "DEFEND",
        targetProvinceId: unitA!.provinceId,
        relic: null,
        orderIndex: 0,
      };

      const savedPromise = waitForEvent<PlayerScopedMatchState>(socketA, "match:state");
      socketA.emit("order:draft:save", {
        matchId: started.matchId,
        round: 1,
        orders: [orderInput],
      });
      const savedState = await savedPromise;
      expect(savedState.myOrders).toHaveLength(1);

      const lockProgressPromise = waitForEvent<{ round: number; lockedCount: number; activeCount: number }>(
        socketA,
        "order:lock:progress",
      );
      socketA.emit("order:lock", { matchId: started.matchId, round: 1 });
      const progress = await lockProgressPromise;
      expect(progress.lockedCount).toBe(1);
      expect(progress.activeCount).toBe(2);
    } finally {
      socketA.disconnect();
    }

    // 3. Restart the real server container via Docker Compose
    execFileSync("docker", ["compose", "-f", "docker-compose.staging.yml", "restart", "server"], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });

    await waitForServerHealth(60_000);

    // 4. Verify match recovered from PostgreSQL with Player A's locked order intact
    const stateAAfter = await apiJson<PlayerScopedMatchState>(`/api/v1/matches/${started.matchId}`, {
      token: guestA.accessToken,
    });
    const stateBAfter = await apiJson<PlayerScopedMatchState>(`/api/v1/matches/${started.matchId}`, {
      token: guestB.accessToken,
    });

    expect(stateAAfter.matchStatus).toBe("ACTIVE");
    expect(stateAAfter.currentRound).toBe(1);
    expect(stateAAfter.currentPhase).toBe("PHASE_1_ACTION");
    expect(stateAAfter.myOrdersLocked).toBe(true);
    expect(stateAAfter.myOrders).toHaveLength(1);
    expect(stateAAfter.lockProgress).toEqual({ lockedCount: 1, activeCount: 2 });

    // Fog of Information must still hold after restart
    expect(stateBAfter.myOrdersLocked).toBe(false);
    expect(stateBAfter.myOrders).toHaveLength(0);
    expect(stateBAfter.lockProgress).toEqual({ lockedCount: 1, activeCount: 2 });

    // Also verify match:sync over Socket.IO works cleanly post-restart
    const socketAAfter = await connectSocket(guestA.accessToken);
    try {
      const resyncPromise = waitForEvent<PlayerScopedMatchState>(socketAAfter, "match:state");
      socketAAfter.emit("match:sync", { matchId: started.matchId });
      const resyncState = await resyncPromise;
      expect(resyncState.myOrdersLocked).toBe(true);
      expect(resyncState.myOrders).toHaveLength(1);
      const factionA = resyncState.factions.find((f) => f.warlordId === resyncState.myWarlordId);
      expect(factionA?.consecutiveAfkRounds).toBe(0);
    } finally {
      socketAAfter.disconnect();
    }
  });
});
