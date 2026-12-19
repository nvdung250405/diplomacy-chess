import { describe, expect, it } from "vitest";
import {
  compareAscii,
  resolveMatchConfig,
  type CoreGameState,
  type MapEdge,
  type MapProvince,
  type RelicPluginHooks,
  type WarlordId,
} from "../contracts/index.js";
import { generateValidatedMap, mulberry32 } from "../map-engine/index.js";
import { getValidTargets, resolveOrders, validatePath } from "../rules-engine/index.js";
import { FullRelicPlugin, NoOpRelicPlugin, createRelicPlugin } from "./index.js";

const A: WarlordId = "DINH_BO_LINH";
const B: WarlordId = "PHAM_BACH_HO";

function prov(id: string, sc: MapProvince["sc"] = "none"): MapProvince {
  return {
    id,
    name: id,
    sc,
    owner: null,
    homeFaction: null,
    relicClaimed: sc === "none" ? null : sc !== "neutral",
    cells: [[0, 0]],
    centroid: { r: 0, c: 0, x: 0, y: 0 },
  };
}

function edge(u: string, v: string): MapEdge {
  return {
    u: u < v ? u : v,
    v: u < v ? v : u,
    engineType: "land",
    directLand: true,
    bridges: [],
    riverCrossings: [],
  };
}

describe("relic-system", () => {
  it("selects NoOpRelicPlugin for CLASSIC / relicMode OFF and FullRelicPlugin otherwise", () => {
    expect(createRelicPlugin(resolveMatchConfig("CLASSIC")).name).toBe("no-op");
    expect(createRelicPlugin(resolveMatchConfig("STANDARD")).name).toBe("full-relic");
  });

  it("rejects forbidden action-relic pairs (CO_LOA_SEAL + ATTACK, MAGIC_CROSSBOW + DEFEND)", () => {
    const state: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD"),
      map: { provinces: [prov("p1"), prov("p2")], edges: [edge("p1", "p2")] },
      units: [{ provinceId: "p1", warlordId: A }],
      cities: [],
      dynamicRelicDrops: [],
      relicBags: { [A]: ["CO_LOA_SEAL", "MAGIC_CROSSBOW"] },
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    expect(
      validatePath(
        {
          state,
          warlordId: A,
          unitProvinceId: "p1",
          actionType: "ATTACK",
          targetProvinceId: "p2",
          relic: "CO_LOA_SEAL",
        },
        FullRelicPlugin,
      ).reasonCode,
    ).toBe("INVALID_RELIC_PAIR");

    expect(
      validatePath(
        {
          state,
          warlordId: A,
          unitProvinceId: "p1",
          actionType: "DEFEND",
          targetProvinceId: "p1",
          relic: "MAGIC_CROSSBOW",
        },
        FullRelicPlugin,
      ).reasonCode,
    ).toBe("INVALID_RELIC_PAIR");

    expect(
      validatePath(
        {
          state,
          warlordId: A,
          unitProvinceId: "p1",
          actionType: "ATTACK",
          targetProvinceId: "p2",
          relic: "IRON_HORSE",
        },
        NoOpRelicPlugin,
      ).reasonCode,
    ).toBe("INVALID_RELIC_PAIR");
  });

  it("checks IRON_HORSE buffer conditions (empty / friendly allowed, all enemy blocked)", () => {
    const base: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD"),
      map: {
        provinces: [prov("p1"), prov("mid"), prov("p2")],
        edges: [edge("p1", "mid"), edge("mid", "p2")],
      },
      units: [{ provinceId: "p1", warlordId: A }],
      cities: [],
      dynamicRelicDrops: [],
      relicBags: { [A]: ["IRON_HORSE"] },
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    // Empty buffer -> valid
    expect(
      validatePath(
        { state: base, warlordId: A, unitProvinceId: "p1", actionType: "ATTACK", targetProvinceId: "p2", relic: "IRON_HORSE" },
        FullRelicPlugin,
      ).valid,
    ).toBe(true);

    // Friendly buffer -> valid
    const friendlyMid = {
      ...base,
      units: [...base.units, { provinceId: "mid", warlordId: A }],
    };
    expect(
      validatePath(
        { state: friendlyMid, warlordId: A, unitProvinceId: "p1", actionType: "ATTACK", targetProvinceId: "p2", relic: "IRON_HORSE" },
        FullRelicPlugin,
      ).valid,
    ).toBe(true);

    // Enemy buffer -> BLOCKED_BUFFER
    const enemyMid = {
      ...base,
      units: [...base.units, { provinceId: "mid", warlordId: B }],
    };
    expect(
      validatePath(
        { state: enemyMid, warlordId: A, unitProvinceId: "p1", actionType: "ATTACK", targetProvinceId: "p2", relic: "IRON_HORSE" },
        FullRelicPlugin,
      ).reasonCode,
    ).toBe("BLOCKED_BUFFER");
  });

  it("spawns dynamic drops on cadence (1,3,5... or EVERY_ROUND), caps at maxActiveRelicDrops, and picks farthest empty plain tile", () => {
    const state: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD", {
        dynamicRelicCadence: "EVERY_2_ROUNDS",
        maxActiveRelicDrops: 2,
      }),
      map: {
        provinces: [prov("cA", "home"), prov("p1"), prov("p2"), prov("p3"), prov("p4")],
        edges: [edge("cA", "p1"), edge("p1", "p2"), edge("p2", "p3"), edge("p3", "p4")],
      },
      units: [{ provinceId: "cA", warlordId: A }],
      cities: [{ provinceId: "cA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null }],
      dynamicRelicDrops: [],
      relicBags: {},
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    // Round 1 (odd) -> spawns at farthest tile p4
    const r1 = FullRelicPlugin.postResolve({
      previousState: state,
      nextUnits: state.units,
      nextCities: state.cities,
      orders: [],
      outcomes: [],
      rng: mulberry32(1),
    });
    expect(r1.spawnedDynamicDrops).toEqual([{ provinceId: "p4", spawnedRound: 1 }]);

    // Round 2 (even) -> does NOT spawn under EVERY_2_ROUNDS
    const r2 = FullRelicPlugin.postResolve({
      previousState: { ...state, roundNumber: 2, dynamicRelicDrops: r1.dynamicRelicDrops },
      nextUnits: state.units,
      nextCities: state.cities,
      orders: [],
      outcomes: [],
      rng: mulberry32(2),
    });
    expect(r2.spawnedDynamicDrops).toHaveLength(0);

    // Round 2 with EVERY_ROUND -> spawns at p3 (farthest remaining empty plain)
    const r2Every = FullRelicPlugin.postResolve({
      previousState: {
        ...state,
        roundNumber: 2,
        config: resolveMatchConfig("STANDARD", { dynamicRelicCadence: "EVERY_ROUND", maxActiveRelicDrops: 2 }),
        dynamicRelicDrops: r1.dynamicRelicDrops,
      },
      nextUnits: state.units,
      nextCities: state.cities,
      orders: [],
      outcomes: [],
      rng: mulberry32(3),
    });
    expect(r2Every.spawnedDynamicDrops).toEqual([{ provinceId: "p3", spawnedRound: 2 }]);

    // Round 3 at cap (2/2) -> does NOT spawn
    const r3Capped = FullRelicPlugin.postResolve({
      previousState: { ...state, roundNumber: 3, dynamicRelicDrops: r2Every.dynamicRelicDrops },
      nextUnits: state.units,
      nextCities: state.cities,
      orders: [],
      outcomes: [],
      rng: mulberry32(4),
    });
    expect(r3Capped.spawnedDynamicDrops).toHaveLength(0);
  });

  it("keeps relicClaimed=false when bag is full, and standing unit does not auto-claim when bag frees up", () => {
    const state: CoreGameState = {
      roundNumber: 2, // even -> no dynamic spawn interference
      config: resolveMatchConfig("STANDARD", { relicBagCapacity: 1 }),
      map: {
        provinces: [prov("cA", "home"), prov("p1"), prov("n1", "neutral")],
        edges: [edge("cA", "p1"), edge("p1", "n1")],
      },
      units: [{ provinceId: "p1", warlordId: A }],
      cities: [
        { provinceId: "cA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "n1", ownerWarlordId: null, relicClaimed: false, revealedRelic: "CO_LOA_SEAL" },
      ],
      dynamicRelicDrops: [],
      relicBags: { [A]: ["IRON_HORSE"] }, // FULL (1/1)
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    // Enters n1 with full bag -> captures city, does NOT claim relic
    const enterFull = resolveOrders({
      state,
      orders: [{ warlordId: A, unitProvinceId: "p1", actionType: "ATTACK", targetProvinceId: "n1", relic: null, orderIndex: 0 }],
      hooks: FullRelicPlugin,
      rng: mulberry32(10),
    });
    expect(enterFull.resolution.claimedCityRelics).toHaveLength(0);
    expect(enterFull.nextState.cities.find((c) => c.provinceId === "n1")?.relicClaimed).toBe(false);

    // Already standing on n1 when bag is now empty -> STILL does NOT auto-claim
    const standingEmptyBag = resolveOrders({
      state: { ...enterFull.nextState, relicBags: { [A]: [] } },
      orders: [{ warlordId: A, unitProvinceId: "n1", actionType: "DEFEND", targetProvinceId: "n1", relic: null, orderIndex: 0 }],
      hooks: FullRelicPlugin,
      rng: mulberry32(11),
    });
    expect(standingEmptyBag.resolution.claimedCityRelics).toHaveLength(0);
    expect(standingEmptyBag.nextState.cities.find((c) => c.provinceId === "n1")?.relicClaimed).toBe(false);

    // Leaves and re-enters n1 with empty bag -> CLAIMS revealed CO_LOA_SEAL!
    const reEnterState: CoreGameState = {
      ...enterFull.nextState,
      units: [{ provinceId: "p1", warlordId: A }],
      relicBags: { [A]: [] },
    };
    const reEnter = resolveOrders({
      state: reEnterState,
      orders: [{ warlordId: A, unitProvinceId: "p1", actionType: "ATTACK", targetProvinceId: "n1", relic: null, orderIndex: 0 }],
      hooks: FullRelicPlugin,
      rng: mulberry32(12),
    });
    expect(reEnter.resolution.claimedCityRelics).toEqual([
      { provinceId: "n1", warlordId: A, relic: "CO_LOA_SEAL" },
    ]);
    expect(reEnter.nextState.cities.find((c) => c.provinceId === "n1")?.relicClaimed).toBe(true);
  });

  it("enforces relic bag quota when a faction attaches more copies than owned in the same round", () => {
    const state: CoreGameState = {
      roundNumber: 2,
      config: resolveMatchConfig("STANDARD"),
      map: {
        provinces: [prov("cA", "home"), prov("a1"), prov("a2"), prov("x1"), prov("x2")],
        edges: [edge("a1", "x1"), edge("a2", "x2")],
      },
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
      ],
      cities: [{ provinceId: "cA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null }],
      dynamicRelicDrops: [],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] }, // Only 1!
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    const { resolution } = resolveOrders({
      state,
      orders: [
        { warlordId: A, unitProvinceId: "a1", actionType: "ATTACK", targetProvinceId: "x1", relic: "MAGIC_CROSSBOW", orderIndex: 0 },
        { warlordId: A, unitProvinceId: "a2", actionType: "ATTACK", targetProvinceId: "x2", relic: "MAGIC_CROSSBOW", orderIndex: 1 },
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(20),
    });

    expect(resolution.outcomes.find((o) => o.order.unitProvinceId === "a1")?.status).toBe("SUCCEEDED");
    expect(resolution.outcomes.find((o) => o.order.unitProvinceId === "a2")?.status).toBe("INVALID_FALLBACK");
  });

  it("matches validatePath brute-force scan 100% for getValidTargets across all relic pairs", () => {
    const map = generateValidatedMap(5, 101);
    const pIds = map.provinces.map((p) => p.id);
    const origin = pIds[0]!;
    const friendly = pIds[1]!;
    const enemyA = pIds[2]!;
    const enemyB = pIds[3]!;

    const state: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD"),
      map: { provinces: map.provinces, edges: map.edges },
      units: [
        { provinceId: origin, warlordId: A },
        { provinceId: friendly, warlordId: A },
        { provinceId: enemyA, warlordId: B },
        { provinceId: enemyB, warlordId: B },
      ],
      cities: [],
      dynamicRelicDrops: [],
      relicBags: { [A]: ["IRON_HORSE", "MAGIC_CROSSBOW", "CO_LOA_SEAL"] },
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    // Fallback plugin without getValidTargets forces full-province validatePath scan
    const bruteForcePlugin: RelicPluginHooks = {
      name: "full-relic-no-fast-targets",
      validatePath: (input) => FullRelicPlugin.validatePath(input),
      computeStrength: (input) => FullRelicPlugin.computeStrength(input),
      postResolve: (input) => FullRelicPlugin.postResolve(input),
    };

    const cases = [
      { actionType: "ATTACK" as const, relic: "IRON_HORSE" as const },
      { actionType: "DEFEND" as const, relic: "IRON_HORSE" as const },
      { actionType: "ATTACK" as const, relic: "MAGIC_CROSSBOW" as const },
      { actionType: "DEFEND" as const, relic: "MAGIC_CROSSBOW" as const },
      { actionType: "ATTACK" as const, relic: "CO_LOA_SEAL" as const },
      { actionType: "DEFEND" as const, relic: "CO_LOA_SEAL" as const },
    ];

    for (const unit of state.units.filter((u) => u.warlordId === A)) {
      for (const { actionType, relic } of cases) {
        const fast = getValidTargets(state, A, unit.provinceId, actionType, relic, FullRelicPlugin);
        const expected = getValidTargets(
          state,
          A,
          unit.provinceId,
          actionType,
          relic,
          bruteForcePlugin,
        );
        expect(fast).toEqual(expected);
        expect(fast).toEqual([...fast].sort(compareAscii));
      }
    }

    // Explicit check: unknown target returns OUT_OF_RANGE after pair/ownership checks
    expect(
      validatePath(
        {
          state,
          warlordId: A,
          unitProvinceId: origin,
          actionType: "ATTACK",
          targetProvinceId: "non-existent",
          relic: "IRON_HORSE",
        },
        FullRelicPlugin,
      ).reasonCode,
    ).toBe("OUT_OF_RANGE");
    expect(
      validatePath(
        {
          state: { ...state, relicBags: { [A]: [] } },
          warlordId: A,
          unitProvinceId: origin,
          actionType: "ATTACK",
          targetProvinceId: "non-existent",
          relic: "IRON_HORSE",
        },
        FullRelicPlugin,
      ).reasonCode,
    ).toBe("RELIC_NOT_OWNED");
  });

  it("keeps remainingDrops sorted ascending by provinceId (ASCII) after spawning a new drop", () => {
    const state: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD", {
        dynamicRelicCadence: "EVERY_ROUND",
        maxActiveRelicDrops: 3,
      }),
      // Unit at p5, existing drop at p9 -> farthest empty plain is p1 (lexicographically before p9!)
      map: {
        provinces: [prov("p1"), prov("p2"), prov("p3"), prov("p4"), prov("p5"), prov("p9")],
        edges: [
          edge("p1", "p2"),
          edge("p2", "p3"),
          edge("p3", "p4"),
          edge("p4", "p5"),
          edge("p5", "p9"),
        ],
      },
      units: [{ provinceId: "p5", warlordId: A }],
      cities: [],
      dynamicRelicDrops: [{ provinceId: "p9", spawnedRound: 1 }],
      relicBags: {},
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    const res = FullRelicPlugin.postResolve({
      previousState: state,
      nextUnits: state.units,
      nextCities: state.cities,
      orders: [],
      outcomes: [],
      rng: mulberry32(42),
    });

    expect(res.spawnedDynamicDrops).toEqual([{ provinceId: "p1", spawnedRound: 1 }]);
    expect(res.dynamicRelicDrops.map((d) => d.provinceId)).toEqual(["p1", "p9"]);
  });
});
