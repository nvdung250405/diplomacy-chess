import { describe, expect, it } from "vitest";
import {
  resolveMatchConfig,
  type CoreGameState,
  type MapEdge,
  type MapProvince,
  type WarlordId,
} from "../contracts/index.js";
import {
  applyBuildDisband,
  applyPreAdjudicationBuilds,
  computeAutoBuildProvinces,
  computeAutoDisbandProvinces,
  getPendingBuildDelta,
  getValidSpawnProvinces,
  validateBuildDisband,
  validatePartialBuildSelection,
} from "./index.js";

const A: WarlordId = "DINH_BO_LINH";
const B: WarlordId = "PHAM_BACH_HO";

function prov(
  id: string,
  sc: MapProvince["sc"] = "none",
  homeFaction: WarlordId | null = null,
): MapProvince {
  return {
    id,
    name: id,
    sc,
    owner: null,
    homeFaction,
    relicClaimed: sc === "none" ? null : true,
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

describe("rules-engine build/disband", () => {
  it("handles stuck spawn (all home cities occupied) and recalculates delta next round", () => {
    const state: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD", {
        spawnMode: "HOME_CITIES_ONLY",
        armyMode: "CLASSIC_CITY_LINKED",
      }),
      map: {
        provinces: [
          prov("capA", "capital", A),
          prov("h1A", "home", A),
          prov("h2A", "home", A),
          prov("n1", "neutral", null),
        ],
        edges: [edge("capA", "h1A"), edge("capA", "h2A"), edge("h1A", "n1")],
      },
      units: [
        { provinceId: "capA", warlordId: A },
        { provinceId: "h1A", warlordId: A },
        { provinceId: "h2A", warlordId: A },
      ],
      cities: [
        { provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "h1A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "h2A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "n1", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
      ],
      dynamicRelicDrops: [],
      relicBags: {},
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    expect(getPendingBuildDelta(state, A)).toBe(1);
    expect(getValidSpawnProvinces(state, A)).toEqual([]);
    expect(validateBuildDisband(state, A, []).valid).toBe(true);
    expect(validateBuildDisband(state, A, ["n1"]).valid).toBe(false);

    // Next round when h1A becomes empty, spawn is allowed there
    const freedState = {
      ...state,
      units: state.units.filter((u) => u.provinceId !== "h1A"),
    };
    expect(getPendingBuildDelta(freedState, A)).toBe(2);
    expect(getValidSpawnProvinces(freedState, A)).toEqual(["h1A"]);

    // With ALL_EMPTY_CITIES, n1 is also valid
    const allEmptyState = {
      ...state,
      config: resolveMatchConfig("BLITZ", {
        spawnMode: "ALL_EMPTY_CITIES",
        armyMode: "CLASSIC_CITY_LINKED",
      }),
    };
    expect(getValidSpawnProvinces(allEmptyState, A)).toEqual(["n1"]);
  });

  it("auto-builds preferring Capital then nearest home city to enemy", () => {
    const state: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD", { armyMode: "CLASSIC_CITY_LINKED" }),
      map: {
        provinces: [
          prov("capA", "capital", A),
          prov("hFar", "home", A),
          prov("hNear", "home", A),
          prov("b1", "none", null),
        ],
        edges: [edge("hFar", "capA"), edge("capA", "hNear"), edge("hNear", "b1")],
      },
      units: [{ provinceId: "b1", warlordId: B }],
      cities: [
        { provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "hFar", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "hNear", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "b1", ownerWarlordId: B, relicClaimed: true, revealedRelic: null },
      ],
      dynamicRelicDrops: [],
      relicBags: {},
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    expect(computeAutoBuildProvinces(state, A)).toEqual(["capA", "hNear", "hFar"]);
    const after = applyBuildDisband(state, {});
    expect(after.units.filter((u) => u.warlordId === A)).toHaveLength(3);
  });

  it("auto-disbands unit farthest from own cities", () => {
    const state: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD", { armyMode: "CLASSIC_CITY_LINKED" }),
      map: {
        provinces: [prov("cA", "home", A), prov("p1"), prov("p2"), prov("p3")],
        edges: [edge("cA", "p1"), edge("p1", "p2"), edge("p2", "p3")],
      },
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p3", warlordId: A },
      ],
      cities: [{ provinceId: "cA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null }],
      dynamicRelicDrops: [],
      relicBags: {},
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    expect(computeAutoDisbandProvinces(state, A)).toEqual(["p3"]);
    const after = applyBuildDisband(state, {});
    expect(after.units.map((u) => u.provinceId)).toEqual(["p1"]);
  });

  it("enforces ELITE_CAP delta rules (max 1 spawn/round, never disbands, needs empty owned city)", () => {
    const baseMap = {
      provinces: [
        prov("capA", "capital", A),
        prov("h1A", "home", A),
        prov("h2A", "home", A),
        prov("n1", "neutral", null),
        prov("p1"),
        prov("p2"),
        prov("p3"),
        prov("p4"),
        prov("n2", "neutral", null),
        prov("n3", "neutral", null),
        prov("n4", "neutral", null),
        prov("n5", "neutral", null),
        prov("n6", "neutral", null),
        prov("n7", "neutral", null),
      ],
      edges: [edge("capA", "h1A"), edge("capA", "h2A"), edge("h1A", "n1")],
    };
    const eliteConfig = resolveMatchConfig("STANDARD", {
      armyMode: "ELITE_CAP",
      eliteUnitCap: 4,
    });

    // 3 units + empty Capital/Home -> delta === 1
    const threeUnits: CoreGameState = {
      roundNumber: 1,
      config: eliteConfig,
      map: baseMap,
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: A },
        { provinceId: "p3", warlordId: A },
      ],
      cities: [
        { provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "h1A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
      ],
      dynamicRelicDrops: [],
      relicBags: {},
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };
    expect(getPendingBuildDelta(threeUnits, A)).toBe(1);

    // 2 units -> still delta === 1 (max 1 spawn per round)
    const twoUnits: CoreGameState = {
      ...threeUnits,
      units: threeUnits.units.slice(0, 2),
    };
    expect(getPendingBuildDelta(twoUnits, A)).toBe(1);

    // 4 units even with 10 cities -> delta === 0
    const fourUnitsManyCities: CoreGameState = {
      ...threeUnits,
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: A },
        { provinceId: "p3", warlordId: A },
        { provinceId: "p4", warlordId: A },
      ],
      cities: [
        "capA",
        "h1A",
        "h2A",
        "n1",
        "n2",
        "n3",
        "n4",
        "n5",
        "n6",
        "n7",
      ].map((provinceId) => ({
        provinceId,
        ownerWarlordId: A,
        relicClaimed: true,
        revealedRelic: null,
      })),
    };
    expect(getPendingBuildDelta(fourUnitsManyCities, A)).toBe(0);

    // Losing cities down to 1 city with 4 units -> delta === 0 (never disbands)
    const fourUnitsOneCity: CoreGameState = {
      ...fourUnitsManyCities,
      cities: [{ provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null }],
    };
    expect(getPendingBuildDelta(fourUnitsOneCity, A)).toBe(0);
    expect(computeAutoDisbandProvinces(fourUnitsOneCity, A)).toEqual([]);

    // 3 units with 0 valid empty owned cities -> delta === 0
    const threeUnitsBlockedSpawns: CoreGameState = {
      ...threeUnits,
      units: [
        { provinceId: "capA", warlordId: A },
        { provinceId: "h1A", warlordId: A },
        { provinceId: "h2A", warlordId: A },
      ],
      cities: [
        { provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "h1A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "h2A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "n1", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
      ],
    };
    expect(getValidSpawnProvinces(threeUnitsBlockedSpawns, A)).toEqual([]);
    expect(getPendingBuildDelta(threeUnitsBlockedSpawns, A)).toBe(0);
  });

  it("validates partial build/disband draft selections", () => {
    const buildState: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD", {
        spawnMode: "HOME_CITIES_ONLY",
        armyMode: "CLASSIC_CITY_LINKED",
      }),
      map: {
        provinces: [
          prov("capA", "capital", A),
          prov("h1A", "home", A),
          prov("h2A", "home", A),
          prov("n1", "neutral", null),
        ],
        edges: [edge("capA", "h1A"), edge("capA", "h2A")],
      },
      units: [{ provinceId: "n1", warlordId: A }],
      cities: [
        { provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "h1A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "h2A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
      ],
      dynamicRelicDrops: [],
      relicBags: {},
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    // delta = 2, valid spawns = [capA, h1A, h2A]
    expect(validatePartialBuildSelection(buildState, A, []).valid).toBe(true);
    expect(validatePartialBuildSelection(buildState, A, ["h2A"]).valid).toBe(true);
    expect(validatePartialBuildSelection(buildState, A, ["h2A", "h1A"]).valid).toBe(true);
    expect(validatePartialBuildSelection(buildState, A, ["h2A", "h2A"]).valid).toBe(false);
    expect(validatePartialBuildSelection(buildState, A, ["n1"]).valid).toBe(false);
    expect(validatePartialBuildSelection(buildState, A, ["capA", "h1A", "h2A"]).valid).toBe(false);
  });

  it("applies pre-adjudication builds, keeps partial selections, auto-fills without duplicates, and filters spawned/disbanded orders", () => {
    const state: CoreGameState = {
      roundNumber: 2,
      config: resolveMatchConfig("STANDARD", {
        spawnMode: "HOME_CITIES_ONLY",
        armyMode: "CLASSIC_CITY_LINKED",
      }),
      map: {
        provinces: [
          prov("capA", "capital", A),
          prov("h1A", "home", A),
          prov("h2A", "home", A),
          prov("p1"),
          prov("p2"),
          prov("p3"),
          prov("cB", "home", B),
        ],
        edges: [
          edge("capA", "h1A"),
          edge("h1A", "h2A"),
          edge("h2A", "p1"),
          edge("p1", "p2"),
          edge("p2", "p3"),
          edge("cB", "p1"),
        ],
      },
      units: [
        // A has 3 cities, 1 unit at p1 -> delta = +2 (valid: capA, h1A, h2A; auto: capA, h2A)
        { provinceId: "p1", warlordId: A },
        // B has 1 city (cB), 2 units (p2, p3) -> delta = -1 (auto disband: p3)
        { provinceId: "p2", warlordId: B },
        { provinceId: "p3", warlordId: B },
      ],
      cities: [
        { provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "h1A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "h2A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "cB", ownerWarlordId: B, relicClaimed: true, revealedRelic: null },
      ],
      dynamicRelicDrops: [],
      relicBags: {},
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    const result = applyPreAdjudicationBuilds(
      state,
      {
        // A partially picks h1A; remaining 1 slot should auto-fill capA (no duplicate h1A)
        [A]: ["h1A"],
      },
      [
        // Existing unit order for A -> preserved
        {
          warlordId: A,
          unitProvinceId: "p1",
          actionType: "ATTACK",
          targetProvinceId: "p2",
          relic: null,
          orderIndex: 0,
        },
        // Order on newly spawned unit (h1A) -> removed so it holds with SELF_DEFEND
        {
          warlordId: A,
          unitProvinceId: "h1A",
          actionType: "ATTACK",
          targetProvinceId: "h2A",
          relic: null,
          orderIndex: 1,
        },
        // Existing surviving unit order for B -> preserved
        {
          warlordId: B,
          unitProvinceId: "p2",
          actionType: "DEFEND",
          targetProvinceId: "p2",
          relic: null,
          orderIndex: 0,
        },
        // Order on disbanded unit for B (p3) -> removed
        {
          warlordId: B,
          unitProvinceId: "p3",
          actionType: "ATTACK",
          targetProvinceId: "p2",
          relic: null,
          orderIndex: 1,
        },
      ],
    );

    expect(result.spawnedUnits).toEqual([
      { provinceId: "capA", warlordId: A },
      { provinceId: "h1A", warlordId: A },
    ]);
    expect(result.disbandedUnits).toEqual([{ provinceId: "p3", warlordId: B }]);
    expect(result.stateAfterBuild.units.map((u) => u.provinceId)).toEqual([
      "capA",
      "h1A",
      "p1",
      "p2",
    ]);
    expect(result.filteredOrders.map((o) => o.unitProvinceId)).toEqual([
      "p1",
      "p2",
      "capA",
      "h1A",
    ]);
    // Newly spawned units receive explicit SELF_DEFEND orders (1 DEF under GDD v8.0)
    const spawnedOrders = result.filteredOrders.filter(
      (o) => o.unitProvinceId === "capA" || o.unitProvinceId === "h1A",
    );
    expect(spawnedOrders).toEqual([
      {
        warlordId: A,
        unitProvinceId: "capA",
        actionType: "DEFEND",
        targetProvinceId: "capA",
        relic: null,
        orderIndex: 0,
      },
      {
        warlordId: A,
        unitProvinceId: "h1A",
        actionType: "DEFEND",
        targetProvinceId: "h1A",
        relic: null,
        orderIndex: 0,
      },
    ]);
  });

  it("v8.0: newly spawned unit from applyPreAdjudicationBuilds blocks 1 MELEE attacker via auto SELF_DEFEND", async () => {
    const { resolveOrders } = await import("./adjudicator.js");
    const { FullRelicPlugin } = await import("../relic-system/index.js");
    const { mulberry32 } = await import("../map-engine/index.js");

    const state: CoreGameState = {
      roundNumber: 2,
      config: resolveMatchConfig("STANDARD", {
        spawnMode: "HOME_CITIES_ONLY",
        armyMode: "ELITE_CAP",
        eliteUnitCap: 4,
      }),
      map: {
        provinces: [prov("h1A", "home", A), prov("b1")],
        edges: [edge("h1A", "b1")],
      },
      units: [{ provinceId: "b1", warlordId: B }],
      cities: [
        { provinceId: "h1A", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "b1", ownerWarlordId: B, relicClaimed: true, revealedRelic: null },
      ],
      dynamicRelicDrops: [],
      relicBags: {},
      eliminatedWarlords: [],
      stalemateCounter: 0,
    };

    const pre = applyPreAdjudicationBuilds(state, { [A]: ["h1A"] }, [
      {
        warlordId: B,
        unitProvinceId: "b1",
        actionType: "ATTACK",
        targetProvinceId: "h1A",
        relic: null,
        orderIndex: 0,
      },
    ]);
    const res = resolveOrders({
      state: pre.stateAfterBuild,
      orders: pre.filteredOrders,
      hooks: FullRelicPlugin,
      rng: mulberry32(84),
    });

    expect(res.nextState.units.find((u) => u.provinceId === "h1A")?.warlordId).toBe(A);
    expect(res.nextState.units.find((u) => u.provinceId === "b1")?.warlordId).toBe(B);
    expect(res.resolution.destroyedUnits).toHaveLength(0);
  });
});
