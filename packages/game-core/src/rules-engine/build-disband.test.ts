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
  computeAutoBuildProvinces,
  computeAutoDisbandProvinces,
  getPendingBuildDelta,
  getValidSpawnProvinces,
  validateBuildDisband,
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
      config: resolveMatchConfig("STANDARD", { spawnMode: "HOME_CITIES_ONLY" }),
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
      config: resolveMatchConfig("BLITZ", { spawnMode: "ALL_EMPTY_CITIES" }),
    };
    expect(getValidSpawnProvinces(allEmptyState, A)).toEqual(["n1"]);
  });

  it("auto-builds preferring Capital then nearest home city to enemy", () => {
    const state: CoreGameState = {
      roundNumber: 1,
      config: resolveMatchConfig("STANDARD"),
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
      config: resolveMatchConfig("STANDARD"),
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
});
