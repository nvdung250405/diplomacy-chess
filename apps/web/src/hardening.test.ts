import { resolveMatchConfig } from "@diplomacy-chess/game-core";
import type { Socket } from "socket.io-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_MESSAGES_PER_CHANNEL, useChatStore } from "./modules/chat-overlay/chat-store.js";
import { ApiClient, ApiError, apiClient } from "./modules/lobby-network/api-client.js";
import {
  GameSocketClient,
  gameSocket,
  type ConnectionStatus,
} from "./modules/lobby-network/socket-client.js";
import { resolveSeedUpdate } from "./modules/lobby-network/components/RoomDetailView.js";
import { useLobbyStore } from "./modules/lobby-network/stores/lobby-store.js";
import { applyIncomingMatchState } from "./modules/lobby-network/stores/match-store.js";
import type { AuthResponse, ChatMessageView, RoomDetail } from "./modules/lobby-network/types.js";

function createFakeSocket() {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  const ioHandlers = new Map<string, Array<(...args: unknown[]) => void>>();
  const fake = {
    connected: false,
    auth: {} as Record<string, unknown>,
    emitted: [] as Array<{ event: string; payload: unknown }>,
    connectCalls: 0,
    disconnectCalls: 0,
    on(event: string, fn: (...args: unknown[]) => void) {
      const list = handlers.get(event) ?? [];
      list.push(fn);
      handlers.set(event, list);
      return fake;
    },
    emit(event: string, payload: unknown) {
      fake.emitted.push({ event, payload });
      return fake;
    },
    connect() {
      fake.connectCalls += 1;
      return fake;
    },
    disconnect() {
      fake.disconnectCalls += 1;
      fake.connected = false;
      return fake;
    },
    io: {
      on(event: string, fn: (...args: unknown[]) => void) {
        const list = ioHandlers.get(event) ?? [];
        list.push(fn);
        ioHandlers.set(event, list);
      },
    },
    trigger(event: string, ...args: unknown[]) {
      if (event === "connect") fake.connected = true;
      if (event === "disconnect") fake.connected = false;
      for (const fn of handlers.get(event) ?? []) {
        fn(...args);
      }
    },
    triggerIo(event: string, ...args: unknown[]) {
      for (const fn of ioHandlers.get(event) ?? []) {
        fn(...args);
      }
    },
  };
  return fake;
}

function makeMessage(idx: number, channelId = "ch-1", matchId = "match-1"): ChatMessageView {
  return {
    matchId,
    channelId,
    messageId: `msg-${idx}`,
    senderWarlordId: "DINH_BO_LINH",
    senderDisplayName: "Đinh Bộ Lĩnh",
    content: `Tin nhắn ${idx}`,
    mentionedProvinceIds: [],
    round: 1,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, idx)).toISOString(),
  };
}

describe("Frontend Engineering Hardening (P0 + P1 + P2)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    useChatStore.getState().reset();
  });

  it("caps chat-store messages at 200 per channel on append and history merge", () => {
    const fakeSocket = createFakeSocket();
    const originalOn = gameSocket.on.bind(gameSocket);
    const localListeners = new Map<string, (payload: unknown) => void>();

    vi.spyOn(gameSocket, "on").mockImplementation((event, handler) => {
      localListeners.set(event, handler as (payload: unknown) => void);
      return () => {
        localListeners.delete(event);
      };
    });
    vi.spyOn(gameSocket, "requestChatHistory").mockImplementation(() => undefined);

    const unbind = useChatStore.getState().bindSocketEvents();
    useChatStore.getState().setMatchContext("match-1", [
      { channelId: "ch-1", channelType: "PUBLIC", memberWarlordIds: [], unreadCount: 0 },
    ]);

    const publicHandler = localListeners.get("chat:public:message");
    const historyHandler = localListeners.get("chat:history:result");
    expect(publicHandler).toBeDefined();
    expect(historyHandler).toBeDefined();

    for (let i = 1; i <= 230; i += 1) {
      publicHandler?.(makeMessage(i));
    }

    let msgs = useChatStore.getState().messagesByChannel["ch-1"] ?? [];
    expect(msgs).toHaveLength(MAX_MESSAGES_PER_CHANNEL);
    expect(msgs[0]?.messageId).toBe("msg-31");
    expect(msgs[msgs.length - 1]?.messageId).toBe("msg-230");

    // History merge should also stay capped at 200
    const batch = Array.from({ length: 220 }, (_, i) => makeMessage(i + 500));
    historyHandler?.({ channelId: "ch-1", messages: batch });
    msgs = useChatStore.getState().messagesByChannel["ch-1"] ?? [];
    expect(msgs).toHaveLength(MAX_MESSAGES_PER_CHANNEL);
    expect(msgs[msgs.length - 1]?.messageId).toBe("msg-719");

    unbind();
    expect(originalOn).toBeDefined();
    expect(fakeSocket).toBeDefined();
  });

  it("throws ApiError(408, ERR_TIMEOUT) on request timeout and deduplicates concurrent refresh calls", async () => {
    const client = new ApiClient("http://api.test", { timeoutMs: 25 });

    // Timeout test
    vi.spyOn(globalThis, "fetch").mockImplementationOnce((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });

    await expect(client.getMapPresets()).rejects.toSatisfy(
      (err: unknown) => err instanceof ApiError && err.status === 408 && err.code === "ERR_TIMEOUT",
    );

    // Single-flight refresh test
    let currentAccess = "expired-token";
    let refreshCalls = 0;
    const refreshedAuth: AuthResponse = {
      accessToken: "fresh-token",
      refreshToken: "fresh-refresh",
      expiresInSeconds: 900,
      user: {
        id: "u1",
        email: null,
        username: "Guest1",
        isGuest: true,
        createdAt: new Date().toISOString(),
      },
    };
    const onRefreshed = vi.fn((auth: AuthResponse) => {
      currentAccess = auth.accessToken;
    });
    const onExpired = vi.fn();

    client.setTokenProvider({
      getAccessToken: () => currentAccess,
      getRefreshToken: () => "old-refresh",
      onTokensRefreshed: onRefreshed,
      onAuthExpired: onExpired,
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return new Response(JSON.stringify(refreshedAuth), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (authHeader === "Bearer fresh-token") {
        return new Response(JSON.stringify({ id: "u1", email: null, username: "Guest1", isGuest: true, createdAt: refreshedAuth.user.createdAt }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ code: "ERR_UNAUTHORIZED", message: "Expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });

    const [me1, me2] = await Promise.all([client.getMe(), client.getMe()]);
    expect(me1.id).toBe("u1");
    expect(me2.id).toBe("u1");
    expect(refreshCalls).toBe(1);
    expect(onRefreshed).toHaveBeenCalledTimes(1);
    expect(onExpired).not.toHaveBeenCalled();
  });

  it("tracks socket connection status and refreshes token on connect_error(ERR_UNAUTHORIZED)", async () => {
    const fakeSocket = createFakeSocket();
    const statuses: ConnectionStatus[] = [];
    const client = new GameSocketClient(
      "http://ws.test",
      () => fakeSocket as unknown as Socket,
    );

    const onRefreshToken = vi.fn<() => Promise<string | null>>(async () => "new-jwt-token");
    const onAuthExpired = vi.fn();
    client.setAuthHandlers({ onRefreshToken, onAuthExpired });
    client.onStatusChange((status) => statuses.push(status));

    client.connect("old-jwt-token");
    expect(client.getConnectionStatus()).toBe("reconnecting");

    fakeSocket.trigger("connect");
    expect(client.getConnectionStatus()).toBe("connected");

    // Duplicate unauthorized errors while refresh is in-flight only trigger 1 refresh
    fakeSocket.trigger("connect_error", new Error("ERR_UNAUTHORIZED"));
    fakeSocket.trigger("connect_error", new Error("ERR_UNAUTHORIZED"));
    expect(client.getConnectionStatus()).toBe("reconnecting");
    await Promise.resolve();
    await Promise.resolve();

    expect(onRefreshToken).toHaveBeenCalledTimes(1);
    expect(fakeSocket.auth).toEqual({ token: "new-jwt-token" });
    expect(fakeSocket.connectCalls).toBe(1);
    expect(onAuthExpired).not.toHaveBeenCalled();

    // When refresh returns null -> disconnects & notifies onAuthExpired
    onRefreshToken.mockResolvedValueOnce(null);
    fakeSocket.trigger("connect_error", new Error("ERR_UNAUTHORIZED"));
    await Promise.resolve();
    await Promise.resolve();

    expect(onAuthExpired).toHaveBeenCalledTimes(1);
    expect(client.getConnectionStatus()).toBe("disconnected");
    expect(statuses).toContain("connected");
    expect(statuses).toContain("reconnecting");
    expect(statuses).toContain("disconnected");
  });

  it("passes Idempotency-Key when lobby-store calls createRoom and startMatch", async () => {
    const mockRoom: RoomDetail = {
      roomCode: "ABC123",
      status: "OPEN",
      hostUserId: "host-1",
      isPublic: true,
      mapSeed: 101,
      config: resolveMatchConfig("BLITZ"),
      members: [],
      warningLowPlayers: false,
      matchId: null,
      createdAt: new Date().toISOString(),
    };

    const createSpy = vi.spyOn(apiClient, "createRoom").mockResolvedValue(mockRoom);
    const startSpy = vi
      .spyOn(apiClient, "startMatch")
      .mockResolvedValue({ matchId: "match-uuid", roomCode: "ABC123" });
    vi.spyOn(apiClient, "previewMap").mockResolvedValue({
      generatorVersion: "2.5.0",
      preset: "small_5",
      seed: 101,
      grid: { cols: 1, rows: 1, cellSize: 30, tiles: [["LAND"]] },
      provinces: [],
      factions: [],
      edges: [],
      validation: {
        tier1: { ok: true, landCount: 1, seaCount: 0, riverCount: 0, bridgeCount: 0, mountainCount: 0, minEdgeLand: 0, pinches: 0, riverPools: 0, riverToSea: true },
        tier2: { ok: true, provinceCount: 0, totalSize: 0, minSize: 0, maxSize: 0, avgSize: 0, stdDev: 0, connected: true, bridges: 0, landBridges: 0, isolatedProvinces: 0, articulationPoints: 0 },
        tier3: { ok: true, factionCount: 0, totalSC: 0, neutralSC: 0, capitalMinDist: 0, capitalMaxDist: 0, capitalThreatOverlap: 0, balanceGrade: "S", scSpread: 0 },
      },
    } as never);
    vi.spyOn(gameSocket, "joinRoom").mockImplementation(() => undefined);

    const created = await useLobbyStore.getState().createRoom({ preset: "BLITZ", isPublic: true });
    expect(created?.roomCode).toBe("ABC123");
    expect(createSpy).toHaveBeenCalledTimes(1);
    const createKey = createSpy.mock.calls[0]?.[1];
    expect(typeof createKey).toBe("string");
    expect((createKey ?? "").length).toBeGreaterThanOrEqual(16);

    const startedMatchId = await useLobbyStore.getState().startMatch();
    expect(startedMatchId).toBe("match-uuid");
    expect(startSpy).toHaveBeenCalledTimes(1);
    const startKey = startSpy.mock.calls[0]?.[1];
    expect(typeof startKey).toBe("string");
    expect((startKey ?? "").length).toBeGreaterThanOrEqual(16);
    expect(startKey).not.toBe(createKey);
  });

  it("tracks previewError, preserves stale snapshot while regenerating, and allows retry", async () => {
    useLobbyStore.setState({
      previewSnapshot: null,
      previewKey: null,
      previewLoading: false,
      previewError: null,
      error: null,
    });

    const previewSpy = vi
      .spyOn(apiClient, "previewMap")
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockResolvedValueOnce({ seed: 202 } as never)
      .mockResolvedValueOnce({ seed: 303 } as never);

    // Initial failure records previewError so RoomDetailView renders retry card
    await useLobbyStore.getState().loadPreview(7, 202);
    expect(useLobbyStore.getState().previewSnapshot).toBeNull();
    expect(useLobbyStore.getState().previewLoading).toBe(false);
    expect(useLobbyStore.getState().previewError).toBe("Failed to fetch");

    // Retrying same key re-fetches and clears previewError
    await useLobbyStore.getState().loadPreview(7, 202);
    expect(previewSpy).toHaveBeenCalledTimes(2);
    expect(useLobbyStore.getState().previewError).toBeNull();
    expect(useLobbyStore.getState().previewSnapshot).toEqual({ seed: 202 });

    // Switching key preserves old snapshot while previewLoading=true (for blur overlay)
    const pendingSwitch = useLobbyStore.getState().loadPreview(7, 303);
    expect(useLobbyStore.getState().previewLoading).toBe(true);
    expect(useLobbyStore.getState().previewSnapshot).toEqual({ seed: 202 });
    await pendingSwitch;
    expect(useLobbyStore.getState().previewLoading).toBe(false);
    expect(useLobbyStore.getState().previewSnapshot).toEqual({ seed: 303 });
  });

  it("maps fetch TypeError to ApiError(0, ERR_NETWORK) in Vietnamese", async () => {
    const client = new ApiClient("http://api.test");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(client.getMapPresets()).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ApiError &&
        err.status === 0 &&
        err.code === "ERR_NETWORK" &&
        err.message === "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.",
    );
  });

  it("validates seed updates before committing debounced RoomDetailView changes", () => {
    expect(resolveSeedUpdate("", 1473)).toBeNull();
    expect(resolveSeedUpdate("   ", 1473)).toBeNull();
    expect(resolveSeedUpdate("0", 1473)).toBeNull();
    expect(resolveSeedUpdate("-5", 1473)).toBeNull();
    expect(resolveSeedUpdate("12.5", 1473)).toBeNull();
    expect(resolveSeedUpdate("abc", 1473)).toBeNull();
    expect(resolveSeedUpdate("1473", 1473)).toBeNull();
    expect(resolveSeedUpdate(" 2026 ", 1473)).toBe(2026);
  });

  it("clearCurrentRoom clears local room & preview state and emits socket leave without calling REST leaveRoom", () => {
    const leaveApiSpy = vi.spyOn(apiClient, "leaveRoom");
    const leaveSocketSpy = vi.spyOn(gameSocket, "leaveRoom").mockImplementation(() => undefined);

    const mockRoom: RoomDetail = {
      roomCode: "ROOM99",
      status: "IN_GAME",
      hostUserId: "host-1",
      isPublic: true,
      mapSeed: 777,
      config: resolveMatchConfig("BLITZ"),
      members: [],
      warningLowPlayers: false,
      matchId: "11111111-1111-4111-8111-111111111111",
      createdAt: new Date().toISOString(),
    };

    useLobbyStore.setState({
      currentRoom: mockRoom,
      previewSnapshot: { seed: 777 } as never,
      previewKey: "5:777",
      previewError: "old error",
      error: "old store error",
    });

    useLobbyStore.getState().clearCurrentRoom();

    expect(leaveApiSpy).not.toHaveBeenCalled();
    expect(leaveSocketSpy).toHaveBeenCalledWith("ROOM99");
    expect(useLobbyStore.getState().currentRoom).toBeNull();
    expect(useLobbyStore.getState().previewSnapshot).toBeNull();
    expect(useLobbyStore.getState().previewKey).toBeNull();
    expect(useLobbyStore.getState().previewError).toBeNull();
    expect(useLobbyStore.getState().error).toBeNull();
  });

  it("resets selectedUnitProvinceId, selectedRelic, buildSelection, and buildSubmittedRound on phase/round change", () => {
    const baseScoped = {
      matchId: "m-1",
      roomCode: "ROOM1",
      matchStatus: "ACTIVE" as const,
      currentRound: 1,
      currentPhase: "PHASE_2_BUILD_DISBAND" as const,
      phaseEndsAt: null,
      serverTime: new Date().toISOString(),
      mapMeta: { mapSize: 5 as const, generatorVersion: "2.5.0", mapSeed: 101 },
      config: resolveMatchConfig("BLITZ"),
      viewerRole: "PLAYER" as const,
      myWarlordId: "DINH_BO_LINH" as const,
      myOrders: [],
      myOrdersLocked: false,
      myRelicBag: [],
      myPendingBuildDelta: 1,
      myPendingBuildProvinces: [],
      units: [],
      cities: [],
      dynamicRelicDrops: [],
      factions: [],
      lockProgress: { lockedCount: 0, activeCount: 2 },
      stalemateCounter: 0,
      drawVoteStatus: { activeProposal: false, yesVotes: 0, requiredVotes: 2, myVote: null },
      lastRoundResolution: null,
      chatChannels: [],
    };

    const prev = {
      matchState: baseScoped,
      buildSelection: ["p1"],
      buildSubmittedRound: 1,
      selectedUnitProvinceId: "p1",
      selectedRelic: "IRON_HORSE" as const,
    };

    // Same round & phase preserves UI selection state
    const sameRes = applyIncomingMatchState(prev, {
      ...baseScoped,
      serverTime: new Date().toISOString(),
    });
    expect(sameRes.buildSelection).toEqual(["p1"]);
    expect(sameRes.buildSubmittedRound).toBe(1);
    expect(sameRes.selectedUnitProvinceId).toBe("p1");
    expect(sameRes.selectedRelic).toBe("IRON_HORSE");

    // Transitioning PHASE_2_BUILD_DISBAND -> PHASE_1_ACTION Round 2 resets everything
    const nextRes = applyIncomingMatchState(prev, {
      ...baseScoped,
      currentRound: 2,
      currentPhase: "PHASE_1_ACTION",
      myPendingBuildDelta: 0,
      serverTime: new Date().toISOString(),
    });
    expect(nextRes.buildSelection).toEqual([]);
    expect(nextRes.buildSubmittedRound).toBeNull();
    expect(nextRes.selectedUnitProvinceId).toBeNull();
    expect(nextRes.selectedRelic).toBeNull();
  });
});
