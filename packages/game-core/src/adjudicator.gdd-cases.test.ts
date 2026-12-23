import { describe, expect, it } from "vitest";
import {
  MatchConfigSchema,
  RoundResolutionSchema,
  resolveMatchConfig,
  type CityOwnershipState,
  type CoreGameState,
  type MapEdge,
  type MapProvince,
  type Order,
  type RelicType,
  type UnitState,
  type WarlordId,
} from "./contracts/index.js";
import {
  applyAfkSurrender,
  updateStalemateCounter,
} from "./match-lifecycle/index.js";
import { mulberry32 } from "./map-engine/index.js";
import { FullRelicPlugin } from "./relic-system/index.js";
import { resolveOrders, validatePath } from "./rules-engine/index.js";

const A: WarlordId = "DINH_BO_LINH";
const B: WarlordId = "PHAM_BACH_HO";
const C: WarlordId = "DO_CANH_THAC";

function makeProv(
  id: string,
  opts?: { sc?: MapProvince["sc"]; owner?: WarlordId | null; homeFaction?: WarlordId | null; relicClaimed?: boolean | null },
): MapProvince {
  const sc = opts?.sc ?? "none";
  return {
    id,
    name: id,
    sc,
    owner: opts?.owner ?? null,
    homeFaction: opts?.homeFaction ?? null,
    relicClaimed: opts?.relicClaimed ?? (sc === "none" ? null : sc !== "neutral"),
    cells: [[0, 0]],
    centroid: { r: 0, c: 0, x: 0, y: 0 },
  };
}

function landEdge(u: string, v: string): MapEdge {
  return {
    u: u < v ? u : v,
    v: u < v ? v : u,
    engineType: "land",
    directLand: true,
    bridges: [],
    riverCrossings: [],
  };
}

function makeState(opts: {
  provinces: MapProvince[];
  edges: MapEdge[];
  units: UnitState[];
  cities?: CityOwnershipState[];
  relicBags?: Partial<Record<WarlordId, RelicType[]>>;
  roundNumber?: number;
  stalemateCounter?: number;
  configPatch?: Parameters<typeof resolveMatchConfig>[1];
}): CoreGameState {
  // Default: ensure every warlord with units has an off-board anchor city so elimination doesn't fire unexpectedly
  const explicitCities = opts.cities ?? [];
  const anchors: MapProvince[] = [];
  const anchorCities: CityOwnershipState[] = [];
  const warlords = new Set<WarlordId>(opts.units.map((u) => u.warlordId));
  for (const wl of warlords) {
    const hasCity = explicitCities.some((c) => c.ownerWarlordId === wl);
    if (!hasCity) {
      const pid = `__anchor_${wl}`;
      anchors.push(makeProv(pid, { sc: "home", owner: wl, homeFaction: wl, relicClaimed: true }));
      anchorCities.push({
        provinceId: pid,
        ownerWarlordId: wl,
        relicClaimed: true,
        revealedRelic: null,
      });
    }
  }

  return {
    roundNumber: opts.roundNumber ?? 1,
    config: resolveMatchConfig("STANDARD", opts.configPatch),
    map: {
      provinces: [...opts.provinces, ...anchors],
      edges: opts.edges,
    },
    units: opts.units,
    cities: [...explicitCities, ...anchorCities],
    dynamicRelicDrops: [],
    relicBags: opts.relicBags ?? {},
    eliminatedWarlords: [],
    stalemateCounter: opts.stalemateCounter ?? 0,
  };
}

function order(
  warlordId: WarlordId,
  unitProvinceId: string,
  actionType: Order["actionType"],
  targetProvinceId: string,
  relic: RelicType | null = null,
  orderIndex = 0,
): Order {
  return { warlordId, unitProvinceId, actionType, targetProvinceId, relic, orderIndex };
}

function unitAt(state: CoreGameState, provinceId: string): WarlordId | undefined {
  return state.units.find((u) => u.provinceId === provinceId)?.warlordId;
}

function outcomeOf(
  res: ReturnType<typeof resolveOrders>["resolution"],
  origin: string,
) {
  return res.outcomes.find((o) => o.order.unitProvinceId === origin);
}

describe("GDD v7.6 Section 5.1 — 40 mandatory Adjudicator test cases", () => {
  it("Case 01: Domino train succeeds when predecessor moves out", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("p2"), makeProv("p3")],
      edges: [landEdge("p1", "p2"), landEdge("p2", "p3")],
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: A },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "p2", "ATTACK", "p3", null, 0),
        order(A, "p1", "ATTACK", "p2", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(1),
    });
    expect(RoundResolutionSchema.parse(resolution)).toBeTruthy();
    expect(unitAt(nextState, "p3")).toBe(A);
    expect(unitAt(nextState, "p2")).toBe(A);
    expect(unitAt(nextState, "p1")).toBeUndefined();
    expect(outcomeOf(resolution, "p1")?.status).toBe("SUCCEEDED");
    expect(outcomeOf(resolution, "p2")?.status).toBe("SUCCEEDED");
  });

  it("Case 02: Domino train is blocked when predecessor bounces", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("p2"), makeProv("p3")],
      edges: [landEdge("p1", "p2"), landEdge("p2", "p3")],
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: A },
        { provinceId: "p3", warlordId: B },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "p2", "ATTACK", "p3", null, 0),
        order(A, "p1", "ATTACK", "p2", null, 1),
        order(B, "p3", "DEFEND", "p3"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(2),
    });
    expect(unitAt(nextState, "p1")).toBe(A);
    expect(unitAt(nextState, "p2")).toBe(A);
    expect(unitAt(nextState, "p3")).toBe(B);
    expect(outcomeOf(resolution, "p2")?.status).toBe("BOUNCED_TILE");
    expect(outcomeOf(resolution, "p1")?.status).toBe("BLOCKED_DOMINO");
  });

  it("Case 03: Domino train is blocked when predecessor is destroyed in place by Crossbow", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("p2"), makeProv("b1"), makeProv("b2")],
      edges: [landEdge("p1", "p2"), landEdge("p2", "b1"), landEdge("p2", "b2")],
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      relicBags: { [B]: ["MAGIC_CROSSBOW", "MAGIC_CROSSBOW"] },
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "p1", "ATTACK", "p2"),
        order(A, "p2", "DEFEND", "p2"),
        order(B, "b1", "ATTACK", "p2", "MAGIC_CROSSBOW", 0),
        order(B, "b2", "ATTACK", "p2", "MAGIC_CROSSBOW", 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(3),
    });
    expect(outcomeOf(resolution, "p2")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "p1")?.status).toBe("BLOCKED_DOMINO");
    expect(unitAt(nextState, "p1")).toBe(A);
    expect(unitAt(nextState, "p2")).toBeUndefined();
  });

  it("Case 04: Friendly swap 1 <-> 2 succeeds simultaneously", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("p2")],
      edges: [landEdge("p1", "p2")],
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: A },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "p1", "ATTACK", "p2", null, 0),
        order(A, "p2", "ATTACK", "p1", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(4),
    });
    expect(outcomeOf(resolution, "p1")?.movedTo).toBe("p2");
    expect(outcomeOf(resolution, "p2")?.movedTo).toBe("p1");
    expect(unitAt(nextState, "p1")).toBe(A);
    expect(unitAt(nextState, "p2")).toBe(A);
  });

  it("Case 05: Friendly 3-cycle 1 -> 2 -> 3 -> 1 succeeds simultaneously", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("p2"), makeProv("p3")],
      edges: [landEdge("p1", "p2"), landEdge("p2", "p3"), landEdge("p3", "p1")],
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: A },
        { provinceId: "p3", warlordId: A },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "p1", "ATTACK", "p2", null, 0),
        order(A, "p2", "ATTACK", "p3", null, 1),
        order(A, "p3", "ATTACK", "p1", null, 2),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(5),
    });
    expect(outcomeOf(resolution, "p1")?.movedTo).toBe("p2");
    expect(outcomeOf(resolution, "p2")?.movedTo).toBe("p3");
    expect(outcomeOf(resolution, "p3")?.movedTo).toBe("p1");
    expect(nextState.units.filter((u) => u.warlordId === A)).toHaveLength(3);
  });

  it("Case 06: 3-cycle is blocked when an outside attack contests a tile in the cycle (v8.0: flanked p2 has 0 DEF)", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("p2"), makeProv("p3"), makeProv("b1")],
      edges: [
        landEdge("p1", "p2"),
        landEdge("p2", "p3"),
        landEdge("p3", "p1"),
        landEdge("b1", "p2"),
      ],
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: A },
        { provinceId: "p3", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "p1", "ATTACK", "p2", null, 0),
        order(A, "p2", "ATTACK", "p3", null, 1),
        order(A, "p3", "ATTACK", "p1", null, 2),
        order(B, "b1", "ATTACK", "p2", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(6),
    });
    expect(outcomeOf(resolution, "p1")?.movedTo).toBeNull();
    expect(outcomeOf(resolution, "p2")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "p3")?.movedTo).toBeNull();
    expect(outcomeOf(resolution, "b1")?.movedTo).toBe("p2");
    expect(unitAt(nextState, "p2")).toBe(B);
  });

  it("Case 07: Head-on equal Melee edge combat mutually destroys both units (v8.0)", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("p2")],
      edges: [landEdge("p1", "p2")],
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: B },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [order(A, "p1", "ATTACK", "p2"), order(B, "p2", "ATTACK", "p1")],
      hooks: FullRelicPlugin,
      rng: mulberry32(7),
    });
    expect(outcomeOf(resolution, "p1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "p2")?.status).toBe("DESTROYED");
    expect(unitAt(nextState, "p1")).toBeUndefined();
    expect(unitAt(nextState, "p2")).toBeUndefined();
  });

  it("Case 08: Unequal Melee edge combat bounces weaker and lets stronger advance", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("b1")],
      edges: [landEdge("a1", "b1"), landEdge("a2", "b1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1", null, 0),
        order(A, "a2", "ATTACK", "b1", null, 1),
        order(B, "b1", "ATTACK", "a1", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(8),
    });
    // b1 loses edge combat (1 vs 2) -> bounced back to b1 where A (2 vs 1) DESTROYs b1 and advances
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(resolution.destroyedUnits).toEqual([{ provinceId: "b1", warlordId: B }]);
    expect(outcomeOf(resolution, "a1")?.movedTo).toBe("b1");
    expect(unitAt(nextState, "b1")).toBe(A);
  });

  it("Case 09: Edge combat bounce at original Capital defends with strength 1 at tile step (v8.0)", () => {
    const state = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("capB", { sc: "capital", owner: B, homeFaction: B }),
      ],
      edges: [landEdge("a1", "capB"), landEdge("a2", "capB")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "capB", warlordId: B },
      ],
      cities: [
        { provinceId: "capB", ownerWarlordId: B, relicClaimed: true, revealedRelic: null },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "capB", null, 0),
        order(A, "a2", "ATTACK", "capB", null, 1),
        order(B, "capB", "ATTACK", "a1", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(9),
    });
    // v8.0: B loses edge combat (1 vs 2) -> BOUNCED_EDGE back to capB where ATTACK gives 0 self-def + 1 Capital = 1 DEF
    // At tile step: A strength 2 > B defense 1 -> B is DESTROYED and A captures capB!
    expect(outcomeOf(resolution, "capB")?.status).toBe("DESTROYED");
    expect(unitAt(nextState, "capB")).toBe(A);
    expect(resolution.destroyedUnits).toEqual([{ provinceId: "capB", warlordId: B }]);
  });

  it("Case 10: Melee vs Raid does not trigger Edge Combat", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("m"), makeProv("b1")],
      edges: [landEdge("a1", "m"), landEdge("m", "b1"), landEdge("a1", "b1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
      relicBags: { [B]: ["IRON_HORSE"] },
    });
    // Remove direct edge a1-b1 so B's shortest land distance to a1 is strictly 2 via m
    const stateDist2 = {
      ...state,
      map: {
        provinces: state.map.provinces,
        edges: [landEdge("a1", "m"), landEdge("m", "b1")],
      },
    };
    const { nextState, resolution } = resolveOrders({
      state: stateDist2,
      orders: [
        order(A, "a1", "ATTACK", "m"),
        order(B, "b1", "ATTACK", "a1", "IRON_HORSE"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(10),
    });
    expect(outcomeOf(resolution, "a1")?.status).toBe("SUCCEEDED");
    expect(outcomeOf(resolution, "b1")?.status).toBe("SUCCEEDED");
    expect(unitAt(nextState, "m")).toBe(A);
    expect(unitAt(nextState, "a1")).toBe(B);
  });

  it("Case 11: Melee vs Crossbow does not trigger Edge Combat", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("b1")],
      edges: [landEdge("a1", "b1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
      relicBags: { [B]: ["MAGIC_CROSSBOW"] },
    });
    const { resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1"),
        order(B, "b1", "ATTACK", "a1", "MAGIC_CROSSBOW"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(11),
    });
    expect(outcomeOf(resolution, "a1")?.status).not.toBe("BOUNCED_EDGE");
    expect(outcomeOf(resolution, "b1")?.status).not.toBe("BOUNCED_EDGE");
  });

  it("Case 12: Crossbow does not change edge combat strength but contributes at tile step", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("b1")],
      edges: [landEdge("a1", "b1"), landEdge("a2", "b1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] },
    });
    const { resolution, nextState } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1", null, 0),
        order(A, "a2", "ATTACK", "b1", "MAGIC_CROSSBOW", 1),
        order(B, "b1", "ATTACK", "a1", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(12),
    });
    // v8.0 Edge combat: Melee 1 vs Melee 1 -> BOTH a1 & b1 mutually DESTROYED (Option A: a1 loses tile contribution)
    expect(outcomeOf(resolution, "a1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(unitAt(nextState, "a1")).toBeUndefined();
    expect(unitAt(nextState, "b1")).toBeUndefined();
  });

  it("Case 13: Combined Melee + Crossbow destroys defending unit and Melee enters", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("b1")],
      edges: [landEdge("a1", "b1"), landEdge("a2", "b1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] },
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1", null, 0),
        order(A, "a2", "ATTACK", "b1", "MAGIC_CROSSBOW", 1),
        order(B, "b1", "DEFEND", "b1"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(13),
    });
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "a1")?.movedTo).toBe("b1");
    expect(unitAt(nextState, "b1")).toBe(A);
  });

  it("Case 14: Two friendly units attacking one tile select smallest orderIndex", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("b1")],
      edges: [landEdge("a1", "b1"), landEdge("a2", "b1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a2", "ATTACK", "b1", null, 0),
        order(A, "a1", "ATTACK", "b1", null, 1),
        order(B, "b1", "DEFEND", "b1"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(14),
    });
    expect(outcomeOf(resolution, "a2")?.movedTo).toBe("b1");
    expect(outcomeOf(resolution, "a1")?.movedTo).toBeNull();
    expect(unitAt(nextState, "a1")).toBe(A);
    expect(unitAt(nextState, "b1")).toBe(A);
  });

  it("Case 15: When smallest orderIndex attacker loses edge combat and is destroyed, next eligible enters", () => {
    // A attacks x with a1 (Melee, orderIndex 0), a2 (Melee, orderIndex 1), a3 (Crossbow, orderIndex 2).
    // B counter-attacks a1 with x (Melee), b2 (Melee), b3 (Melee) -> edge (a1, x): A=2 vs B=3.
    // a1 is edge-bounced back to a1 and DESTROYED by B (3 vs 1); x advances into a1,
    // and a2 (promoted after a1 is disqualified) advances into x.
    const state = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("a3"),
        makeProv("x"),
        makeProv("b2"),
        makeProv("b3"),
      ],
      edges: [
        landEdge("a1", "x"),
        landEdge("a2", "x"),
        landEdge("a3", "x"),
        landEdge("b2", "a1"),
        landEdge("b3", "a1"),
      ],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "a3", warlordId: A },
        { provinceId: "x", warlordId: B },
        { provinceId: "b2", warlordId: B },
        { provinceId: "b3", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] },
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "x", null, 0),
        order(A, "a2", "ATTACK", "x", null, 1),
        order(A, "a3", "ATTACK", "x", "MAGIC_CROSSBOW", 2),
        order(B, "x", "ATTACK", "a1", null, 0),
        order(B, "b2", "ATTACK", "a1", null, 1),
        order(B, "b3", "ATTACK", "a1", null, 2),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(15),
    });
    expect(outcomeOf(resolution, "a1")?.status).toBe("DESTROYED");
    expect(resolution.destroyedUnits).toEqual([{ provinceId: "a1", warlordId: A }]);
    expect(outcomeOf(resolution, "a2")?.movedTo).toBe("x");
    expect(unitAt(nextState, "x")).toBe(A);
    expect(unitAt(nextState, "a1")).toBe(B);
  });

  it("Case 16: Two friendly units entering empty tile -> only smallest orderIndex enters", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("empty")],
      edges: [landEdge("a1", "empty"), landEdge("a2", "empty")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "empty", null, 1),
        order(A, "a2", "ATTACK", "empty", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(16),
    });
    expect(outcomeOf(resolution, "a2")?.movedTo).toBe("empty");
    expect(outcomeOf(resolution, "a1")?.movedTo).toBeNull();
    expect(unitAt(nextState, "empty")).toBe(A);
    expect(unitAt(nextState, "a1")).toBe(A);
  });

  it("Case 17: Crossbow-only wins occupied city -> defender destroyed, city empty, owner unchanged", () => {
    const state = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("cityB", { sc: "home", owner: B, homeFaction: B }),
      ],
      edges: [landEdge("a1", "cityB"), landEdge("a2", "cityB")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "cityB", warlordId: B },
      ],
      cities: [
        { provinceId: "cityB", ownerWarlordId: B, relicClaimed: true, revealedRelic: null },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW", "MAGIC_CROSSBOW"] },
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "cityB", "MAGIC_CROSSBOW", 0),
        order(A, "a2", "ATTACK", "cityB", "MAGIC_CROSSBOW", 1),
        order(B, "cityB", "DEFEND", "cityB"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(17),
    });
    expect(outcomeOf(resolution, "cityB")?.status).toBe("DESTROYED");
    expect(unitAt(nextState, "cityB")).toBeUndefined();
    expect(nextState.cities.find((c) => c.provinceId === "cityB")?.ownerWarlordId).toBe(B);
  });

  it("Case 18: Crossbow-only wins empty tile -> enemy vanguard destroyed, tile stays empty", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("b1"), makeProv("empty")],
      edges: [landEdge("a1", "empty"), landEdge("a2", "empty"), landEdge("b1", "empty")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW", "MAGIC_CROSSBOW"] },
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "empty", "MAGIC_CROSSBOW", 0),
        order(A, "a2", "ATTACK", "empty", "MAGIC_CROSSBOW", 1),
        order(B, "b1", "ATTACK", "empty", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(18),
    });
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(resolution.destroyedUnits).toEqual([{ provinceId: "b1", warlordId: B }]);
    expect(unitAt(nextState, "b1")).toBeUndefined();
    expect(unitAt(nextState, "empty")).toBeUndefined();
  });

  it("Case 19: Three-way contested tile -> equal tie bounces all; unique highest destroys losing vanguards", () => {
    const tieState = makeState({
      provinces: [makeProv("a1"), makeProv("b1"), makeProv("c1"), makeProv("mid")],
      edges: [landEdge("a1", "mid"), landEdge("b1", "mid"), landEdge("c1", "mid")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "c1", warlordId: C },
      ],
    });
    const tieRes = resolveOrders({
      state: tieState,
      orders: [
        order(A, "a1", "ATTACK", "mid"),
        order(B, "b1", "ATTACK", "mid"),
        order(C, "c1", "ATTACK", "mid"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(19),
    });
    expect(unitAt(tieRes.nextState, "mid")).toBeUndefined();
    // v8.0: 1 vs 1 vs 1 tie on empty tile mutually destroys all 3 vanguards
    expect(tieRes.resolution.destroyedUnits).toHaveLength(3);
    expect(outcomeOf(tieRes.resolution, "a1")?.status).toBe("DESTROYED");
    expect(outcomeOf(tieRes.resolution, "b1")?.status).toBe("DESTROYED");
    expect(outcomeOf(tieRes.resolution, "c1")?.status).toBe("DESTROYED");

    // Unique highest winner: 2 vs 1 vs 1 -> A takes mid, B & C vanguards destroyed
    const winState = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("b1"),
        makeProv("c1"),
        makeProv("mid"),
      ],
      edges: [
        landEdge("a1", "mid"),
        landEdge("a2", "mid"),
        landEdge("b1", "mid"),
        landEdge("c1", "mid"),
      ],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "c1", warlordId: C },
      ],
    });
    const winRes = resolveOrders({
      state: winState,
      orders: [
        order(A, "a1", "ATTACK", "mid", null, 0),
        order(A, "a2", "ATTACK", "mid", null, 1),
        order(B, "b1", "ATTACK", "mid", null, 0),
        order(C, "c1", "ATTACK", "mid", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(19),
    });
    expect(unitAt(winRes.nextState, "mid")).toBe(A);
    expect(outcomeOf(winRes.resolution, "a1")?.movedTo).toBe("mid");
    expect(outcomeOf(winRes.resolution, "b1")?.status).toBe("DESTROYED");
    expect(outcomeOf(winRes.resolution, "c1")?.status).toBe("DESTROYED");
    expect(winRes.resolution.destroyedUnits).toEqual([
      { provinceId: "b1", warlordId: B },
      { provinceId: "c1", warlordId: C },
    ]);
  });

  it("Case 20: Target leaves successfully -> attacker enters vacated tile", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("b1"), makeProv("b2")],
      edges: [landEdge("a1", "b1"), landEdge("b1", "b2")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
    });
    const { nextState } = resolveOrders({
      state,
      orders: [order(A, "a1", "ATTACK", "b1"), order(B, "b1", "ATTACK", "b2")],
      hooks: FullRelicPlugin,
      rng: mulberry32(20),
    });
    expect(unitAt(nextState, "b1")).toBe(A);
    expect(unitAt(nextState, "b2")).toBe(B);
  });

  it("Case 21: Target tries to leave and dies in 1v1 tie at x (v8.0)", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("b1"), makeProv("c1"), makeProv("x")],
      edges: [landEdge("a1", "b1"), landEdge("b1", "x"), landEdge("c1", "x")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "c1", warlordId: C },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1"),
        order(B, "b1", "ATTACK", "x"),
        order(C, "c1", "ATTACK", "x"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(21),
    });
    // v8.0: b1 and c1 tie 1v1 at x -> both DESTROYED; b1 does NOT defend b1 against a1 (0 DEF) -> A enters b1!
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "c1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "a1")?.movedTo).toBe("b1");
    expect(unitAt(nextState, "b1")).toBe(A);
  });

  it("Case 22: Melee cuts standard Support", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("a3"), makeProv("b1"), makeProv("b2")],
      edges: [
        landEdge("a1", "b1"),
        landEdge("a2", "b1"),
        landEdge("a3", "b2"),
        landEdge("b2", "b1"),
      ],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "a3", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1", null, 0),
        order(A, "a2", "ATTACK", "b1", null, 1),
        order(A, "a3", "ATTACK", "b2", null, 2),
        order(B, "b1", "DEFEND", "b1"),
        order(B, "b2", "DEFEND", "b1"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(22),
    });
    expect(outcomeOf(resolution, "b2")?.status).toBe("CUT");
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(unitAt(nextState, "b1")).toBe(A);
  });

  it("Case 23: Crossbow cuts Iron Horse Reinforce", () => {
    const state = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("a3"),
        makeProv("b1"),
        makeProv("mid"),
        makeProv("b2"),
      ],
      edges: [
        landEdge("a1", "b1"),
        landEdge("a2", "b1"),
        landEdge("a3", "b2"),
        landEdge("b2", "mid"),
        landEdge("mid", "b1"),
      ],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "a3", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"], [B]: ["IRON_HORSE"] },
    });
    const { resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1", null, 0),
        order(A, "a2", "ATTACK", "b1", null, 1),
        order(A, "a3", "ATTACK", "b2", "MAGIC_CROSSBOW", 2),
        order(B, "b1", "DEFEND", "b1"),
        order(B, "b2", "DEFEND", "b1", "IRON_HORSE"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(23),
    });
    expect(outcomeOf(resolution, "b2")?.status).toBe("CUT");
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
  });

  it("Case 24: Crossbow attack is never cut by incoming Melee", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("b1"), makeProv("b2")],
      edges: [landEdge("a1", "b1"), landEdge("a2", "b1"), landEdge("b2", "a2")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] },
    });
    const { resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1", null, 0),
        order(A, "a2", "ATTACK", "b1", "MAGIC_CROSSBOW", 1),
        order(B, "b1", "DEFEND", "b1"),
        order(B, "b2", "ATTACK", "a2"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(24),
    });
    expect(outcomeOf(resolution, "a2")?.status).not.toBe("CUT");
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
  });

  it("Case 25: Support does not transfer when the originally supported unit leaves", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("b1"), makeProv("b2"), makeProv("x")],
      edges: [landEdge("a1", "b1"), landEdge("b2", "b1"), landEdge("b1", "x")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
    });
    const { nextState } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1"),
        order(B, "b1", "ATTACK", "x"),
        order(B, "b2", "DEFEND", "b1"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(25),
    });
    expect(unitAt(nextState, "b1")).toBe(A);
    expect(unitAt(nextState, "x")).toBe(B);
  });

  it("Case 26: Capital bonus applies to original owner, lost when captured, regained when reclaimed", () => {
    const provs = [
      makeProv("capA", { sc: "capital", owner: A, homeFaction: A }),
      makeProv("b1"),
      makeProv("b2"),
      makeProv("a1"),
      makeProv("a2"),
    ];
    const edges = [
      landEdge("capA", "b1"),
      landEdge("capA", "b2"),
      landEdge("capA", "a1"),
      landEdge("capA", "a2"),
    ];
    // Phase 1: B captures capA (3? No, 2 bounces against A's defense 2!)
    const state1 = makeState({
      provinces: provs,
      edges,
      units: [
        { provinceId: "capA", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      cities: [{ provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null }],
    });
    const holdRes = resolveOrders({
      state: state1,
      orders: [
        order(A, "capA", "DEFEND", "capA"),
        order(B, "b1", "ATTACK", "capA", null, 0),
        order(B, "b2", "ATTACK", "capA", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(26),
    });
    expect(unitAt(holdRes.nextState, "capA")).toBe(A);

    // Phase 2: B holds capA -> NO capital bonus, so A recaptures with 2 vs 1
    const state2 = makeState({
      provinces: provs,
      edges,
      units: [
        { provinceId: "capA", warlordId: B },
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
      ],
      cities: [{ provinceId: "capA", ownerWarlordId: B, relicClaimed: true, revealedRelic: null }],
    });
    const recapRes = resolveOrders({
      state: state2,
      orders: [
        order(B, "capA", "DEFEND", "capA"),
        order(A, "a1", "ATTACK", "capA", null, 0),
        order(A, "a2", "ATTACK", "capA", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(26),
    });
    expect(unitAt(recapRes.nextState, "capA")).toBe(A);
    expect(recapRes.nextState.cities.find((c) => c.provinceId === "capA")?.ownerWarlordId).toBe(A);
  });

  it("Case 27: CO_LOA_SEAL on cut Support still grants +1 to its own self-defense", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("b1"), makeProv("b2")],
      edges: [landEdge("a1", "b2"), landEdge("a2", "b2"), landEdge("b2", "b1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      relicBags: { [B]: ["CO_LOA_SEAL"] },
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b2", null, 0),
        order(A, "a2", "ATTACK", "b2", null, 1),
        order(B, "b2", "DEFEND", "b1", "CO_LOA_SEAL"),
        order(B, "b1", "DEFEND", "b1"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(27),
    });
    // b2 is cut -> reverts to self-defend with CO_LOA_SEAL = defense 2 -> survives A's attack 2!
    expect(outcomeOf(resolution, "b2")?.status).toBe("CUT");
    expect(unitAt(nextState, "b2")).toBe(B);
    expect(nextState.relicBags[B]).toEqual([]); // consumed even though cut
  });

  it("Case 28: Option A — Melee bounced on edge loses attack contribution at target tile", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("b1")],
      edges: [landEdge("a1", "b1"), landEdge("a2", "b1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] },
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1", null, 0),
        order(A, "a2", "ATTACK", "b1", "MAGIC_CROSSBOW", 1),
        order(B, "b1", "ATTACK", "a1", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(28),
    });
    // v8.0: Melee 1 vs Melee 1 on edge mutually destroys both a1 & b1
    expect(outcomeOf(resolution, "a1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(unitAt(nextState, "a1")).toBeUndefined();
    expect(unitAt(nextState, "b1")).toBeUndefined();
  });

  it("Case 29: Supporting Melee counts toward edge combat; Raid/Crossbow/third faction do not", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("a2"), makeProv("b1"), makeProv("c1")],
      edges: [landEdge("a1", "b1"), landEdge("a2", "b1"), landEdge("c1", "a1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "c1", warlordId: C },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1", null, 0),
        order(A, "a2", "ATTACK", "b1", null, 1), // supporting Melee
        order(B, "b1", "ATTACK", "a1", null, 0),
        order(C, "c1", "ATTACK", "a1", null, 0), // third faction does NOT help B on edge!
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(29),
    });
    // b1 loses edge combat (1 vs 2; C does not help B) -> bounced back and DESTROYED by A (2 vs 1)
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(resolution.destroyedUnits).toEqual([{ provinceId: "b1", warlordId: B }]);
    expect(outcomeOf(resolution, "a1")?.movedTo).toBe("b1");
    expect(unitAt(nextState, "b1")).toBe(A);
  });

  it("Case 30: Empty original Capital has base defense 1 -> single attack bounces", () => {
    const state = makeState({
      provinces: [
        makeProv("capA", { sc: "capital", owner: A, homeFaction: A }),
        makeProv("b1"),
      ],
      edges: [landEdge("capA", "b1")],
      units: [{ provinceId: "b1", warlordId: B }],
      cities: [{ provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null }],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [order(B, "b1", "ATTACK", "capA")],
      hooks: FullRelicPlugin,
      rng: mulberry32(30),
    });
    expect(outcomeOf(resolution, "b1")?.status).toBe("BOUNCED_TILE");
    expect(unitAt(nextState, "capA")).toBeUndefined();
    expect(nextState.cities.find((c) => c.provinceId === "capA")?.ownerWarlordId).toBe(A);
  });

  it("Case 31: Empty original Capital beaten by strength 2; Crossbow-only does not capture", () => {
    const provs = [
      makeProv("capA", { sc: "capital", owner: A, homeFaction: A }),
      makeProv("b1"),
      makeProv("b2"),
    ];
    const edges = [landEdge("capA", "b1"), landEdge("capA", "b2")];

    // Melee 2 captures
    const stateMelee = makeState({
      provinces: provs,
      edges,
      units: [
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      cities: [{ provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null }],
    });
    const resMelee = resolveOrders({
      state: stateMelee,
      orders: [
        order(B, "b1", "ATTACK", "capA", null, 0),
        order(B, "b2", "ATTACK", "capA", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(31),
    });
    expect(unitAt(resMelee.nextState, "capA")).toBe(B);
    expect(resMelee.nextState.cities.find((c) => c.provinceId === "capA")?.ownerWarlordId).toBe(B);

    // Crossbow-only 2 does NOT capture
    const stateCb = makeState({
      provinces: provs,
      edges,
      units: [
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      cities: [{ provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null }],
      relicBags: { [B]: ["MAGIC_CROSSBOW", "MAGIC_CROSSBOW"] },
    });
    const resCb = resolveOrders({
      state: stateCb,
      orders: [
        order(B, "b1", "ATTACK", "capA", "MAGIC_CROSSBOW", 0),
        order(B, "b2", "ATTACK", "capA", "MAGIC_CROSSBOW", 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(31),
    });
    expect(unitAt(resCb.nextState, "capA")).toBeUndefined();
    expect(resCb.nextState.cities.find((c) => c.provinceId === "capA")?.ownerWarlordId).toBe(A);
  });

  it("Case 32: Original owner entering empty Capital same round defends with strength 2", () => {
    const state = makeState({
      provinces: [
        makeProv("capA", { sc: "capital", owner: A, homeFaction: A }),
        makeProv("a1"),
        makeProv("b1"),
        makeProv("b2"),
      ],
      edges: [landEdge("capA", "a1"), landEdge("capA", "b1"), landEdge("capA", "b2")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      cities: [{ provinceId: "capA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null }],
    });
    const { nextState } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "capA"),
        order(B, "b1", "ATTACK", "capA", null, 0),
        order(B, "b2", "ATTACK", "capA", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(32),
    });
    // B strength 2 vs owner entering capital defense 2 -> B bounces, A enters!
    expect(unitAt(nextState, "capA")).toBe(A);
    expect(nextState.cities.find((c) => c.provinceId === "capA")?.ownerWarlordId).toBe(A);
  });

  it("Case 33: Captured Capital gives no +1 bonus to former owner trying to recapture", () => {
    const state = makeState({
      provinces: [
        makeProv("capA", { sc: "capital", owner: B, homeFaction: A }),
        makeProv("a1"),
        makeProv("a2"),
      ],
      edges: [landEdge("capA", "a1"), landEdge("capA", "a2")],
      units: [
        { provinceId: "capA", warlordId: B },
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
      ],
      cities: [{ provinceId: "capA", ownerWarlordId: B, relicClaimed: true, revealedRelic: null }],
    });
    const { nextState } = resolveOrders({
      state,
      orders: [
        order(B, "capA", "DEFEND", "capA"),
        order(A, "a1", "ATTACK", "capA", null, 0),
        order(A, "a2", "ATTACK", "capA", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(33),
    });
    expect(unitAt(nextState, "capA")).toBe(A);
  });

  it("Case 34: Home cities start with relicClaimed = true and never grant free relics on re-entry", () => {
    const state = makeState({
      provinces: [
        makeProv("homeA", { sc: "home", owner: A, homeFaction: A, relicClaimed: true }),
        makeProv("p2"),
      ],
      edges: [landEdge("homeA", "p2")],
      units: [{ provinceId: "p2", warlordId: A }],
      cities: [
        { provinceId: "homeA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [order(A, "p2", "ATTACK", "homeA")],
      hooks: FullRelicPlugin,
      rng: mulberry32(34),
    });
    expect(resolution.claimedCityRelics).toHaveLength(0);
    expect(nextState.relicBags[A] ?? []).toHaveLength(0);
  });

  it("Case 35: Cross-tile dependency — changing B's orderIndex into X changes whether A2's Raid captures T", () => {
    const provs = [
      makeProv("T"),
      makeProv("U"),
      makeProv("X"),
      makeProv("M"),
      makeProv("V"),
    ];
    const edges = [
      landEdge("T", "X"),
      landEdge("U", "X"),
      landEdge("V", "M"),
      landEdge("M", "T"),
    ];
    const baseState = makeState({
      provinces: provs,
      edges,
      units: [
        { provinceId: "T", warlordId: B },
        { provinceId: "U", warlordId: B },
        { provinceId: "V", warlordId: A },
      ],
      relicBags: { [A]: ["IRON_HORSE"] },
    });

    // Subcase A: B1(T) has orderIndex 0 -> leaves T to X -> A2 raids empty T!
    const run1 = resolveOrders({
      state: baseState,
      orders: [
        order(B, "T", "ATTACK", "X", null, 0),
        order(B, "U", "ATTACK", "X", null, 1),
        order(A, "V", "ATTACK", "T", "IRON_HORSE", 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(35),
    });
    expect(unitAt(run1.nextState, "X")).toBe(B);
    expect(unitAt(run1.nextState, "T")).toBe(A);

    // Subcase B: B2(U) has orderIndex 0 -> B1 stays at T with ATTACK (0 DEF in v8.0!) -> A2's Raid captures T!
    const run2 = resolveOrders({
      state: baseState,
      orders: [
        order(B, "U", "ATTACK", "X", null, 0),
        order(B, "T", "ATTACK", "X", null, 1),
        order(A, "V", "ATTACK", "T", "IRON_HORSE", 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(35),
    });
    expect(unitAt(run2.nextState, "X")).toBe(B);
    expect(unitAt(run2.nextState, "T")).toBe(A);
    expect(outcomeOf(run2.resolution, "T")?.status).toBe("DESTROYED");
    expect(unitAt(run2.nextState, "V")).toBeUndefined();
  });

  it("Case 36: Iron Horse Raid on triangle graph rejects direct neighbor (shortest land dist 1)", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("p2"), makeProv("p3")],
      edges: [landEdge("p1", "p2"), landEdge("p2", "p3"), landEdge("p1", "p3")],
      units: [{ provinceId: "p1", warlordId: A }],
      relicBags: { [A]: ["IRON_HORSE"] },
    });
    const res = validatePath(
      {
        state,
        warlordId: A,
        unitProvinceId: "p1",
        actionType: "ATTACK",
        targetProvinceId: "p2",
        relic: "IRON_HORSE",
      },
      FullRelicPlugin,
    );
    expect(res.valid).toBe(false);
    expect(res.reasonCode).toBe("OUT_OF_RANGE");
  });

  it("Case 37: Iron Horse Reinforce requires shortest land dist === 2 and valid buffer", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("mid"), makeProv("p2")],
      edges: [landEdge("p1", "mid"), landEdge("mid", "p2")],
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "mid", warlordId: B }, // enemy blocks buffer
        { provinceId: "p2", warlordId: A },
      ],
      relicBags: { [A]: ["IRON_HORSE"] },
    });
    const blocked = validatePath(
      {
        state,
        warlordId: A,
        unitProvinceId: "p1",
        actionType: "DEFEND",
        targetProvinceId: "p2",
        relic: "IRON_HORSE",
      },
      FullRelicPlugin,
    );
    expect(blocked.valid).toBe(false);
    expect(blocked.reasonCode).toBe("BLOCKED_BUFFER");
  });

  it("Case 38: Magic Crossbow targeting friendly unit at start of round is rejected", () => {
    const state = makeState({
      provinces: [makeProv("p1"), makeProv("p2")],
      edges: [landEdge("p1", "p2")],
      units: [
        { provinceId: "p1", warlordId: A },
        { provinceId: "p2", warlordId: A },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] },
    });
    const res = validatePath(
      {
        state,
        warlordId: A,
        unitProvinceId: "p1",
        actionType: "ATTACK",
        targetProvinceId: "p2",
        relic: "MAGIC_CROSSBOW",
      },
      FullRelicPlugin,
    );
    expect(res.valid).toBe(false);
    expect(res.reasonCode).toBe("SELF_CROSSBOW_FORBIDDEN");
  });

  it("Case 39: Custom win threshold accepts 4..totalSC and rejects 1..3 or > totalSC", () => {
    const base = resolveMatchConfig("STANDARD");
    expect(() =>
      MatchConfigSchema.parse({ ...base, mapSize: 5, winCondition: "CUSTOM", customWinThreshold: 3 }),
    ).toThrow();
    expect(() =>
      MatchConfigSchema.parse({ ...base, mapSize: 5, winCondition: "CUSTOM", customWinThreshold: 25 }),
    ).toThrow();
    expect(
      MatchConfigSchema.parse({ ...base, mapSize: 5, winCondition: "CUSTOM", customWinThreshold: 4 })
        .customWinThreshold,
    ).toBe(4);
    expect(
      MatchConfigSchema.parse({ ...base, mapSize: 5, winCondition: "CUSTOM", customWinThreshold: 24 })
        .customWinThreshold,
    ).toBe(24);
  });

  it("Case 40: AFK auto-surrender turning cities neutral does not reset stalemate counter", () => {
    const state = makeState({
      provinces: [makeProv("cA", { sc: "home", owner: A, homeFaction: A }), makeProv("cB", { sc: "home", owner: B, homeFaction: B })],
      edges: [landEdge("cA", "cB")],
      units: [
        { provinceId: "cA", warlordId: A },
        { provinceId: "cB", warlordId: B },
      ],
      cities: [
        { provinceId: "cA", ownerWarlordId: A, relicClaimed: true, revealedRelic: null },
        { provinceId: "cB", ownerWarlordId: B, relicClaimed: true, revealedRelic: null },
      ],
      stalemateCounter: 7,
    });
    const afterAfk = applyAfkSurrender(state, B);
    expect(afterAfk.stalemateCounter).toBe(7);
    expect(afterAfk.cities.find((c) => c.provinceId === "cB")?.ownerWarlordId).toBeNull();
    expect(
      updateStalemateCounter(7, [
        { provinceId: "cB", previousOwner: B, newOwner: null },
      ]),
    ).toBe(8);
    expect(
      updateStalemateCounter(7, [
        { provinceId: "cB", previousOwner: null, newOwner: A },
      ]),
    ).toBe(0);
  });

  it("is 100% invariant to input ordering of units and orders", () => {
    const provs = [makeProv("a1"), makeProv("a2"), makeProv("b1"), makeProv("c1"), makeProv("mid")];
    const edges = [
      landEdge("a1", "b1"),
      landEdge("a2", "b1"),
      landEdge("b1", "mid"),
      landEdge("c1", "mid"),
    ];
    const units1: UnitState[] = [
      { provinceId: "a1", warlordId: A },
      { provinceId: "a2", warlordId: A },
      { provinceId: "b1", warlordId: B },
      { provinceId: "c1", warlordId: C },
    ];
    const units2 = [...units1].reverse();

    const orders1: Order[] = [
      order(A, "a1", "ATTACK", "b1", null, 0),
      order(A, "a2", "ATTACK", "b1", null, 1),
      order(B, "b1", "ATTACK", "mid", null, 0),
      order(C, "c1", "ATTACK", "mid", null, 0),
    ];
    const orders2 = [orders1[3]!, orders1[1]!, orders1[2]!, orders1[0]!];

    const r1 = resolveOrders({
      state: makeState({ provinces: provs, edges, units: units1 }),
      orders: orders1,
      hooks: FullRelicPlugin,
      rng: mulberry32(99),
    });
    const r2 = resolveOrders({
      state: makeState({ provinces: provs, edges, units: units2 }),
      orders: orders2,
      hooks: FullRelicPlugin,
      rng: mulberry32(99),
    });

    expect(r1.nextState.units).toEqual(r2.nextState.units);
    expect(r1.resolution.outcomes).toEqual(r2.resolution.outcomes);
  });

  it("allows stationary MAGIC_CROSSBOW unit to receive Support/Reinforce defense bonus", () => {
    const state = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("target"),
        makeProv("b1"),
        makeProv("b2"),
      ],
      edges: [
        landEdge("a1", "target"),
        landEdge("a2", "a1"),
        landEdge("b1", "a1"),
        landEdge("b2", "a1"),
      ],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] },
    });

    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "target", "MAGIC_CROSSBOW", 0),
        order(A, "a2", "DEFEND", "a1", null, 1), // Supports stationary crossbow unit
        order(B, "b1", "ATTACK", "a1", null, 0),
        order(B, "b2", "ATTACK", "a1", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(41),
    });

    // v8.0: Crossbow unit stays at a1 with 0 self-defense + 1 support = 1 DEF
    // Against 2 attackers (2 > 1), a1 is destroyed; support gives exactly 1 DEF vs 1 attacker.
    expect(unitAt(nextState, "a1")).toBe(B);
    expect(outcomeOf(resolution, "a1")?.status).toBe("DESTROYED");
    expect(nextState.relicBags[A]).toEqual([]); // valid crossbow was still consumed

    const oneAtkRes = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "target", "MAGIC_CROSSBOW", 0),
        order(A, "a2", "DEFEND", "a1", null, 1),
        order(B, "b1", "ATTACK", "a1", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(41),
    });
    expect(unitAt(oneAtkRes.nextState, "a1")).toBe(A);
    expect(outcomeOf(oneAtkRes.resolution, "a1")?.status).toBe("SUCCEEDED");
    expect(oneAtkRes.resolution.destroyedUnits).toHaveLength(0);
  });

  it("reports DESTROYED over INVALID_FALLBACK and does NOT consume the invalid order's relic", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("b1"), makeProv("b2")],
      edges: [landEdge("a1", "b1"), landEdge("a1", "b2")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      relicBags: { [A]: ["CO_LOA_SEAL"] },
    });

    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        // Forbidden pair CO_LOA_SEAL + ATTACK -> INVALID_FALLBACK
        order(A, "a1", "ATTACK", "b1", "CO_LOA_SEAL", 0),
        order(B, "b1", "ATTACK", "a1", null, 0),
        order(B, "b2", "ATTACK", "a1", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(42),
    });

    expect(outcomeOf(resolution, "a1")?.status).toBe("DESTROYED");
    expect(resolution.destroyedUnits).toEqual([{ provinceId: "a1", warlordId: A }]);
    // Because the order was invalid (INVALID_FALLBACK), CO_LOA_SEAL must NOT be consumed!
    expect(nextState.relicBags[A]).toEqual(["CO_LOA_SEAL"]);
  });

  it("Overwhelm empty tile: Melee + Crossbow (2) vs Melee (1) + Train destroys loser vanguard and keeps Train BLOCKED_DOMINO", () => {
    const state = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("b1"),
        makeProv("b2"),
        makeProv("empty"),
      ],
      edges: [
        landEdge("a1", "empty"),
        landEdge("a2", "empty"),
        landEdge("b1", "empty"),
        landEdge("b2", "b1"),
      ],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] },
    });

    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "empty", null, 0),
        order(A, "a2", "ATTACK", "empty", "MAGIC_CROSSBOW", 1),
        order(B, "b1", "ATTACK", "empty", null, 0),
        order(B, "b2", "ATTACK", "b1", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(43),
    });

    expect(unitAt(nextState, "empty")).toBe(A);
    expect(outcomeOf(resolution, "a1")?.movedTo).toBe("empty");
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "b2")?.status).toBe("BLOCKED_DOMINO");
    expect(resolution.destroyedUnits).toEqual([{ provinceId: "b1", warlordId: B }]);
    expect(unitAt(nextState, "b1")).toBeUndefined();
    expect(unitAt(nextState, "b2")).toBe(B);
  });

  it("v8.0: 2 vs 2 tie on empty tile destroys vanguard (#1) of each faction while #2 survive", () => {
    const state = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("b1"),
        makeProv("b2"),
        makeProv("empty"),
      ],
      edges: [
        landEdge("a1", "empty"),
        landEdge("a2", "empty"),
        landEdge("b1", "empty"),
        landEdge("b2", "empty"),
      ],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
    });

    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "empty", null, 0),
        order(A, "a2", "ATTACK", "empty", null, 1),
        order(B, "b1", "ATTACK", "empty", null, 0),
        order(B, "b2", "ATTACK", "empty", null, 1),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(44),
    });

    // v8.0: 2 vs 2 tie destroys vanguard (orderIndex 0) of EACH tied faction while #2 units survive
    expect(unitAt(nextState, "empty")).toBeUndefined();
    expect(resolution.destroyedUnits).toEqual([
      { provinceId: "a1", warlordId: A },
      { provinceId: "b1", warlordId: B },
    ]);
    expect(outcomeOf(resolution, "a1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "a2")?.status).toBe("BOUNCED_TILE");
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "b2")?.status).toBe("BOUNCED_TILE");
  });

  it("Overwhelm empty tile: 3 vs 2 destroys only loser vanguard (smallest orderIndex) while second loser unit survives", () => {
    const state = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("a3"),
        makeProv("b1"),
        makeProv("b2"),
        makeProv("empty"),
      ],
      edges: [
        landEdge("a1", "empty"),
        landEdge("a2", "empty"),
        landEdge("a3", "empty"),
        landEdge("b1", "empty"),
        landEdge("b2", "empty"),
      ],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "a3", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
      ],
    });

    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "empty", null, 0),
        order(A, "a2", "ATTACK", "empty", null, 1),
        order(A, "a3", "ATTACK", "empty", null, 2),
        order(B, "b2", "ATTACK", "empty", null, 0), // vanguard (orderIndex 0)
        order(B, "b1", "ATTACK", "empty", null, 1), // rear support (orderIndex 1)
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(45),
    });

    expect(unitAt(nextState, "empty")).toBe(A);
    expect(outcomeOf(resolution, "a1")?.movedTo).toBe("empty");
    expect(outcomeOf(resolution, "b2")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "b1")?.status).toBe("BOUNCED_TILE");
    expect(resolution.destroyedUnits).toEqual([{ provinceId: "b2", warlordId: B }]);
    expect(unitAt(nextState, "b2")).toBeUndefined();
    expect(unitAt(nextState, "b1")).toBe(B);
  });

  it("v8.0: IDLE unit has 0 DEF and is destroyed by 1 MELEE attacker", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("b1")],
      edges: [landEdge("a1", "b1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [order(A, "a1", "ATTACK", "b1")], // B submits NO order -> IDLE (0 ATK / 0 DEF)
      hooks: FullRelicPlugin,
      rng: mulberry32(80),
    });
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "a1")?.movedTo).toBe("b1");
    expect(unitAt(nextState, "b1")).toBe(A);
  });

  it("v8.0: ATTACK unit flanked from behind has 0 DEF and is destroyed by 1 MELEE attacker", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("b1"), makeProv("c1")],
      edges: [landEdge("a1", "b1"), landEdge("b1", "c1")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "c1", warlordId: C },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "b1"),
        order(B, "b1", "ATTACK", "c1"),
        order(C, "c1", "DEFEND", "c1"),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(82),
    });
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(unitAt(nextState, "b1")).toBe(A);
    expect(unitAt(nextState, "c1")).toBe(C);
  });

  it("v8.0: 2 ATK vs 2 ATK on an occupied tile destroys 1 vanguard per attacking faction while defender survives", () => {
    const state = makeState({
      provinces: [
        makeProv("a1"),
        makeProv("a2"),
        makeProv("b1"),
        makeProv("b2"),
        makeProv("def"),
      ],
      edges: [
        landEdge("a1", "def"),
        landEdge("a2", "def"),
        landEdge("b1", "def"),
        landEdge("b2", "def"),
      ],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "a2", warlordId: A },
        { provinceId: "b1", warlordId: B },
        { provinceId: "b2", warlordId: B },
        { provinceId: "def", warlordId: C },
      ],
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "def", null, 0),
        order(A, "a2", "ATTACK", "def", null, 1),
        order(B, "b1", "ATTACK", "def", null, 0),
        order(B, "b2", "ATTACK", "def", null, 1),
        order(C, "def", "DEFEND", "def", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(83),
    });
    expect(unitAt(nextState, "def")).toBe(C);
    expect(outcomeOf(resolution, "def")?.status).toBe("SUCCEEDED");
    expect(resolution.destroyedUnits).toEqual([
      { provinceId: "a1", warlordId: A },
      { provinceId: "b1", warlordId: B },
    ]);
    expect(unitAt(nextState, "a2")).toBe(A);
    expect(unitAt(nextState, "b2")).toBe(B);
  });

  it("v8.0 (Option 1): 1 MAGIC_CROSSBOW vs 1 MELEE on empty tile destroys MELEE, consumes relic, crossbow survives, tile stays empty", () => {
    const state = makeState({
      provinces: [makeProv("a1"), makeProv("b1"), makeProv("empty")],
      edges: [landEdge("a1", "empty"), landEdge("b1", "empty")],
      units: [
        { provinceId: "a1", warlordId: A },
        { provinceId: "b1", warlordId: B },
      ],
      relicBags: { [A]: ["MAGIC_CROSSBOW"] },
    });
    const { nextState, resolution } = resolveOrders({
      state,
      orders: [
        order(A, "a1", "ATTACK", "empty", "MAGIC_CROSSBOW", 0),
        order(B, "b1", "ATTACK", "empty", null, 0),
      ],
      hooks: FullRelicPlugin,
      rng: mulberry32(84),
    });
    expect(unitAt(nextState, "empty")).toBeUndefined();
    expect(outcomeOf(resolution, "b1")?.status).toBe("DESTROYED");
    expect(outcomeOf(resolution, "a1")?.status).toBe("SUCCEEDED");
    expect(outcomeOf(resolution, "a1")?.movedTo).toBeNull();
    expect(resolution.destroyedUnits).toEqual([{ provinceId: "b1", warlordId: B }]);
    expect(unitAt(nextState, "a1")).toBe(A);
    expect(unitAt(nextState, "b1")).toBeUndefined();
    expect(nextState.relicBags[A]).toEqual([]);
  });
});
