import {
  createRelicPlugin,
  generateValidatedMap,
  getValidTargets,
  resolveMatchConfig,
  type OrderInput,
  type PlayerScopedMatchState,
} from "@diplomacy-chess/game-core";
import { describe, expect, it } from "vitest";
import {
  buildCoreStateFromScoped,
  computeClockOffsetMs,
  removeDraftOrderByOrigin,
  reorderDraftOrdersList,
  upsertDraftOrder,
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
