import {
  createRelicPlugin,
  generateValidatedMap,
  getValidSpawnProvinces,
  getValidTargets,
  resolveMatchConfig,
  type OrderInput,
  type PlayerScopedMatchState,
} from "@diplomacy-chess/game-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildPhase1Subtitle } from "../../components/TftPhaseBanner.js";
import { gameSocket } from "./socket-client.js";
import {
  applyIncomingMatchState,
  buildCoreStateFromScoped,
  computeClockOffsetMs,
  removeDraftOrderByOrigin,
  reorderDraftOrdersList,
  upsertDraftOrder,
  useMatchStore,
} from "./stores/match-store.js";

describe("lobby-network match-store pure helpers", () => {
  it("computes clockOffsetMs accurately when server and client clocks differ", () => {
    const localNow = Date.parse("2026-12-18T12:00:00.000Z");
    const serverAhead = "2026-12-18T12:00:05.500Z";
    expect(computeClockOffsetMs(serverAhead, localNow)).toBe(5500);

    const serverBehind = "2026-12-18T11:59:57.000Z";
    expect(computeClockOffsetMs(serverBehind, localNow)).toBe(-3000);
  });

  it("builds CoreGameState from scoped state and matches game-core getValidTargets", () => {
    const map = generateValidatedMap(5, 101);
    const wl = map.factions[0]!.id;
    const cap = map.provinces.find((p) => p.homeFaction === wl && p.sc === "capital")!;
    const config = resolveMatchConfig("BLITZ");

    const scoped: PlayerScopedMatchState = {
      matchId: "11111111-1111-4111-8111-111111111111",
      roomCode: "ABC123",
      matchStatus: "ACTIVE",
      currentRound: 1,
      currentPhase: "PHASE_1_ACTION",
      phaseEndsAt: "2026-12-18T12:01:30.000Z",
      serverTime: "2026-12-18T12:00:00.000Z",
      config,
      mapMeta: { mapSize: 5, mapSeed: 101, generatorVersion: "2.5.0" },
      viewerRole: "PLAYER",
      myWarlordId: wl,
      myRelicBag: [],
      myOrders: [],
      myOrdersLocked: false,
      myPendingBuildDelta: 0,
      myPendingBuildProvinces: [],
      lockProgress: { lockedCount: 0, activeCount: 2 },
      drawVoteStatus: { activeProposal: false, yesVotes: 0, requiredVotes: 2, myVote: null },
      stalemateCounter: 0,
      units: [{ provinceId: cap.id, warlordId: wl }],
      cities: [{ provinceId: cap.id, ownerWarlordId: wl, relicClaimed: true, revealedRelic: null }],
      dynamicRelicDrops: [],
      factions: [
        {
          warlordId: wl,
          displayName: "Hoa Lư",
          status: "ALIVE",
          cityCount: 1,
          unitCount: 1,
          consecutiveAfkRounds: 0,
          isAfkExcludedFromVote: false,
          publicRelicBag: null,
        },
      ],
      chatChannels: [],
      lastRoundResolution: null,
    };

    const core = buildCoreStateFromScoped(map, scoped);
    const hooks = createRelicPlugin(config);
    const targets = getValidTargets(core, wl, cap.id, "ATTACK", null, hooks);

    const landNeighbors = map.edges
      .filter((e) => e.engineType === "land" && (e.u === cap.id || e.v === cap.id))
      .map((e) => (e.u === cap.id ? e.v : e.u))
      .sort();

    expect([...targets].sort()).toEqual(landNeighbors);
  });

  it("upserts BOPLA-safe OrderInput without warlordId and reorders orderIndex sequentially", () => {
    let orders: OrderInput[] = [];
    orders = upsertDraftOrder(orders, {
      unitProvinceId: "p1",
      actionType: "ATTACK",
      targetProvinceId: "t1",
      relic: null,
    });
    orders = upsertDraftOrder(orders, {
      unitProvinceId: "p2",
      actionType: "ATTACK",
      targetProvinceId: "t1",
      relic: null,
    });
    orders = upsertDraftOrder(orders, {
      unitProvinceId: "p3",
      actionType: "DEFEND",
      targetProvinceId: "p3",
      relic: null,
    });

    expect(orders.map((o) => o.orderIndex)).toEqual([0, 1, 2]);
    for (const o of orders) {
      expect("warlordId" in o).toBe(false);
    }

    // Reorder p3 (idx 2) to front (idx 0)
    orders = reorderDraftOrdersList(orders, 2, 0);
    expect(orders.map((o) => o.unitProvinceId)).toEqual(["p3", "p1", "p2"]);
    expect(orders.map((o) => o.orderIndex)).toEqual([0, 1, 2]);

    // Remove p1 (idx 1)
    orders = removeDraftOrderByOrigin(orders, "p1");
    expect(orders.map((o) => o.unitProvinceId)).toEqual(["p3", "p2"]);
    expect(orders.map((o) => o.orderIndex)).toEqual([0, 1]);
  });
});

describe("unified Phase 1 build/disband and ELITE_CAP web behavior", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useMatchStore.getState().leaveMatch();
  });

  function makeScopedFixture(overrides: Partial<PlayerScopedMatchState> = {}) {
    const map = generateValidatedMap(5, 101);
    const wl = map.factions[0]!.id;
    const homeCities = map.provinces
      .filter((p) => p.homeFaction === wl && (p.sc === "capital" || p.sc === "home"))
      .sort((a, b) => a.id.localeCompare(b.id));
    const cap = homeCities.find((p) => p.sc === "capital")!;
    const homeOther = homeCities.filter((p) => p.id !== cap.id);
    const nonCity = map.provinces.find((p) => p.homeFaction === wl && p.sc === "none")!;
    const config = resolveMatchConfig("BLITZ");

    const base: PlayerScopedMatchState = {
      matchId: "11111111-1111-4111-8111-111111111111",
      roomCode: "ABC123",
      matchStatus: "ACTIVE",
      currentRound: 2,
      currentPhase: "PHASE_1_ACTION",
      phaseEndsAt: "2026-12-18T12:01:30.000Z",
      serverTime: "2026-12-18T12:00:00.000Z",
      config,
      mapMeta: { mapSize: 5, mapSeed: 101, generatorVersion: "2.5.0" },
      viewerRole: "PLAYER",
      myWarlordId: wl,
      myRelicBag: [],
      myOrders: [],
      myOrdersLocked: false,
      myPendingBuildDelta: 0,
      myPendingBuildProvinces: [],
      lockProgress: { lockedCount: 0, activeCount: 2 },
      drawVoteStatus: { activeProposal: false, yesVotes: 0, requiredVotes: 2, myVote: null },
      stalemateCounter: 0,
      units: [{ provinceId: cap.id, warlordId: wl }],
      cities: homeCities.map((c) => ({
        provinceId: c.id,
        ownerWarlordId: wl,
        relicClaimed: true,
        revealedRelic: null,
      })),
      dynamicRelicDrops: [],
      factions: [
        {
          warlordId: wl,
          displayName: "Hoa Lư",
          status: "ALIVE",
          cityCount: homeCities.length,
          unitCount: 1,
          consecutiveAfkRounds: 0,
          isAfkExcludedFromVote: false,
          publicRelicBag: null,
        },
      ],
      chatChannels: [],
      lastRoundResolution: null,
    };

    const matchState: PlayerScopedMatchState = { ...base, ...overrides };
    return { map, wl, cap, homeOther, nonCity, matchState };
  }

  it("syncs buildSelection from myPendingBuildProvinces and clears on round change", () => {
    const { map, cap, matchState: baseMatchState } = makeScopedFixture({
      myPendingBuildDelta: 1,
    });
    const matchState: PlayerScopedMatchState = {
      ...baseMatchState,
      myPendingBuildProvinces: [cap.id],
    };
    useMatchStore.setState({
      matchId: matchState.matchId,
      mapSnapshot: map,
      matchState,
      buildSelection: [cap.id],
      selectedUnitProvinceId: cap.id,
    });

    const nextSameRound = applyIncomingMatchState(useMatchStore.getState(), {
      ...matchState,
      myPendingBuildProvinces: [cap.id],
    });
    expect(nextSameRound.buildSelection).toEqual([cap.id]);
    expect(nextSameRound.selectedUnitProvinceId).toBe(cap.id);

    const nextRound = applyIncomingMatchState(useMatchStore.getState(), {
      ...matchState,
      currentRound: 3,
      myPendingBuildDelta: 0,
      myPendingBuildProvinces: [],
    });
    expect(nextRound.buildSelection).toEqual([]);
    expect(nextRound.selectedUnitProvinceId).toBeNull();
  });

  it("handles spawn toggle in PHASE_1_ACTION including ELITE_CAP max 1/round and emits submitBuild", () => {
    const submitSpy = vi.spyOn(gameSocket, "submitBuild").mockImplementation(() => undefined);
    const { map, wl, homeOther, matchState } = makeScopedFixture({
      config: { ...resolveMatchConfig("BLITZ"), armyMode: "ELITE_CAP", eliteUnitCap: 4 },
      myPendingBuildDelta: 1,
    });
    const core = buildCoreStateFromScoped(map, matchState);
    const validSpawns = getValidSpawnProvinces(core, wl);
    expect(validSpawns.length).toBeGreaterThanOrEqual(2);

    useMatchStore.setState({
      matchId: matchState.matchId,
      mapSnapshot: map,
      matchState,
      buildSelection: [],
      draftOrders: [],
    });

    // Select first spawn city
    useMatchStore.getState().toggleBuildProvince(validSpawns[0]!);
    expect(useMatchStore.getState().buildSelection).toEqual([validSpawns[0]!]);
    expect(submitSpy).toHaveBeenLastCalledWith(matchState.matchId, 2, [validSpawns[0]!]);

    // Attempting to add a second spawn city in ELITE_CAP is capped at 1
    useMatchStore.getState().toggleBuildProvince(validSpawns[1] ?? homeOther[0]!.id);
    expect(useMatchStore.getState().buildSelection).toEqual([validSpawns[0]!]);
    expect(submitSpy).toHaveBeenCalledTimes(1);

    // Toggling the selected spawn city removes it and emits empty array
    useMatchStore.getState().toggleBuildProvince(validSpawns[0]!);
    expect(useMatchStore.getState().buildSelection).toEqual([]);
    expect(submitSpy).toHaveBeenLastCalledWith(matchState.matchId, 2, []);
  });

  it("handles disband toggle in PHASE_1_ACTION, removes matching draft order, and guards when locked", () => {
    const submitSpy = vi.spyOn(gameSocket, "submitBuild").mockImplementation(() => undefined);
    const saveDraftSpy = vi
      .spyOn(gameSocket, "saveDraftOrders")
      .mockImplementation(() => undefined);

    const { map, wl, cap, homeOther, matchState } = makeScopedFixture({
      cities: [], // 0 cities, 2 units -> delta = -2
      myPendingBuildDelta: -2,
    });
    const units = [
      { provinceId: cap.id, warlordId: wl },
      { provinceId: homeOther[0]!.id, warlordId: wl },
    ];
    const draftOrder: OrderInput = {
      unitProvinceId: cap.id,
      actionType: "DEFEND",
      targetProvinceId: cap.id,
      relic: null,
      orderIndex: 0,
    };

    const activeState: PlayerScopedMatchState = {
      ...matchState,
      config: { ...matchState.config, armyMode: "CLASSIC_CITY_LINKED" },
      units,
      cities: [],
    };
    useMatchStore.setState({
      matchId: activeState.matchId,
      mapSnapshot: map,
      matchState: activeState,
      draftOrders: [draftOrder],
      selectedUnitProvinceId: cap.id,
      buildSelection: [],
    });

    // Marking unit with existing draft order drops the draft order and emits both events
    useMatchStore.getState().toggleBuildProvince(cap.id);
    expect(useMatchStore.getState().buildSelection).toEqual([cap.id]);
    expect(useMatchStore.getState().draftOrders).toEqual([]);
    expect(useMatchStore.getState().selectedUnitProvinceId).toBeNull();
    expect(saveDraftSpy).toHaveBeenCalledWith({
      matchId: activeState.matchId,
      round: 2,
      orders: [],
    });
    expect(submitSpy).toHaveBeenCalledWith(activeState.matchId, 2, [cap.id]);

    // When locked, toggleBuildProvince is ignored completely
    submitSpy.mockClear();
    saveDraftSpy.mockClear();
    useMatchStore.setState({
      matchState: { ...activeState, myOrdersLocked: true },
    });
    useMatchStore.getState().toggleBuildProvince(homeOther[0]!.id);
    expect(useMatchStore.getState().buildSelection).toEqual([cap.id]);
    expect(submitSpy).not.toHaveBeenCalled();
    expect(saveDraftSpy).not.toHaveBeenCalled();
  });

  it("formats TftPhaseBanner build/disband hints in Phase 1 subtitle", () => {
    expect(buildPhase1Subtitle(null, 0)).toBeNull();
    expect(buildPhase1Subtitle(null, 2)).toBe("+Sinh 2 quân");
    expect(buildPhase1Subtitle(null, -1)).toBe("Cần giải tán 1 quân");
    expect(
      buildPhase1Subtitle(
        {
          roundNumber: 1,
          orders: [],
          outcomes: [],
          destroyedUnits: [{ provinceId: "p1", warlordId: "DINH_BO_LINH" }],
          cityOwnershipChanges: [],
          claimedCityRelics: [],
          pickedDynamicDrops: [],
          spawnedDynamicDrops: [],
          eliminatedWarlords: [],
          stalemateCounterAfter: 1,
        },
        1,
      ),
    ).toBe("1 quân bị diệt • +Sinh 1 quân");
  });
});
