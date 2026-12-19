import { describe, expect, it } from "vitest";
import {
  FIXED_BENCHMARK_SEEDS,
  MAP_SIZE_SPECS,
  MapSnapshotV25Schema,
  type MapEdge,
  type MapSize,
} from "../contracts/index.js";
import {
  buildMapGraphIndex,
  generateValidatedMap,
  getCrossbowReachable,
  validateMapSnapshot,
} from "./index.js";

describe("map-engine v2.5.0", () => {
  it("generates deterministic identical snapshots for the same mapSize and seed", () => {
    const first = generateValidatedMap(7, 1473);
    const second = generateValidatedMap(7, 1473);
    expect(first).toEqual(second);
  });

  it("passes all 15 fixed benchmark seeds (5 / 7 / 12) and meets Map 12 performance budget", () => {
    const mapSizes: readonly MapSize[] = [5, 7, 12];
    const map12DurationsMs: number[] = [];

    for (const size of mapSizes) {
      const spec = MAP_SIZE_SPECS[size];

      for (const seed of FIXED_BENCHMARK_SEEDS) {
        const t0 = performance.now();
        const snapshot = generateValidatedMap(size, seed);
        const elapsedMs = performance.now() - t0;

        if (size === 12) {
          map12DurationsMs.push(elapsedMs);
        }

        // Schema conformance against OpenAPI MapSnapshotV25
        expect(() => MapSnapshotV25Schema.parse(snapshot)).not.toThrow();

        // Hard Gate 3-Tier Validation
        expect(snapshot.validated).toBe(true);
        expect(snapshot.validationReport.tier1.pass).toBe(true);
        expect(snapshot.validationReport.tier2.pass).toBe(true);
        expect(snapshot.validationReport.tier3.pass).toBe(true);

        // Re-validation matches stored report
        const recheck = validateMapSnapshot(snapshot);
        expect(recheck.validated).toBe(true);

        // Exact counts matching GDD v7.6
        expect(snapshot.provinces).toHaveLength(spec.totalProvinces);
        expect(snapshot.factions).toHaveLength(spec.players);

        const homeProvs = snapshot.provinces.filter(
          (p) => p.sc === "capital" || p.sc === "home",
        );
        const neutralSCs = snapshot.provinces.filter((p) => p.sc === "neutral");

        expect(homeProvs).toHaveLength(spec.players * 3);
        expect(neutralSCs).toHaveLength(spec.neutralSC);

        // All 3xN home cities start with relicClaimed = true; neutral SCs start false
        for (const p of homeProvs) {
          expect(p.relicClaimed).toBe(true);
        }
        for (const p of neutralSCs) {
          expect(p.relicClaimed).toBe(false);
        }
      }
    }

    const avgMap12Ms =
      map12DurationsMs.reduce((sum, ms) => sum + ms, 0) / map12DurationsMs.length;
    expect(avgMap12Ms).toBeLessThan(1000);
  });

  it("enforces Magic Crossbow weights (directLand=1, bridgeOnly=2, riverOnly=2, maxCost=2)", () => {
    const makeProvince = (id: string) => ({
      id,
      name: id,
      sc: "none" as const,
      owner: null,
      homeFaction: null,
      relicClaimed: null,
      cells: [[0, 0] as [number, number]],
      centroid: { r: 0, c: 0, x: 0, y: 0 },
    });

    const edges: MapEdge[] = [
      // A --(directLand=1)--> B --(directLand=1)--> C --(directLand=1)--> D
      { u: "A", v: "B", engineType: "land", directLand: true, bridges: [], riverCrossings: [] },
      { u: "B", v: "C", engineType: "land", directLand: true, bridges: [], riverCrossings: [] },
      { u: "C", v: "D", engineType: "land", directLand: true, bridges: [], riverCrossings: [] },
      // A --(bridgeOnly=2)--> E --(directLand=1)--> F (F must NOT be reachable!)
      {
        u: "A",
        v: "E",
        engineType: "land",
        directLand: false,
        bridges: [{ r: 1, c: 1, orient: "horizontal" }],
        riverCrossings: [],
      },
      { u: "E", v: "F", engineType: "land", directLand: true, bridges: [], riverCrossings: [] },
      // A --(riverOnly=2)--> G --(directLand=1)--> H (H must NOT be reachable!)
      {
        u: "A",
        v: "G",
        engineType: "river",
        directLand: false,
        bridges: [],
        riverCrossings: [{ r: 2, c: 2, orient: "vertical" }],
      },
      { u: "G", v: "H", engineType: "land", directLand: true, bridges: [], riverCrossings: [] },
      // B --(riverOnly=2)--> I (A->B->I would cost 3, must NOT be reachable!)
      {
        u: "B",
        v: "I",
        engineType: "river",
        directLand: false,
        bridges: [],
        riverCrossings: [{ r: 3, c: 3, orient: "vertical" }],
      },
    ];

    const index = buildMapGraphIndex({
      provinces: ["A", "B", "C", "D", "E", "F", "G", "H", "I"].map(makeProvince),
      edges,
    });

    const reach = getCrossbowReachable(index, "A");

    expect(reach.cost1).toEqual(new Set(["B"]));
    expect(reach.cost2).toEqual(new Set(["C", "E", "G"]));
    expect(reach.dist.has("D")).toBe(false);
    expect(reach.dist.has("F")).toBe(false);
    expect(reach.dist.has("H")).toBe(false);
    expect(reach.dist.has("I")).toBe(false);
  });

  it("caches buildMapGraphIndex by (provinces, edges) reference pair across wrapper objects", () => {
    const snapshot = generateValidatedMap(5, 101);
    const wrappedA = { provinces: snapshot.provinces, edges: snapshot.edges };
    const wrappedB = { provinces: snapshot.provinces, edges: snapshot.edges };
    const indexFromSnapshot = buildMapGraphIndex(snapshot);
    const indexA = buildMapGraphIndex(wrappedA);
    const indexB = buildMapGraphIndex(wrappedB);

    expect(indexA).toBe(indexFromSnapshot);
    expect(indexB).toBe(indexFromSnapshot);

    const clonedEdges = { provinces: snapshot.provinces, edges: [...snapshot.edges] };
    expect(buildMapGraphIndex(clonedEdges)).not.toBe(indexFromSnapshot);

    const clonedProvinces = { provinces: [...snapshot.provinces], edges: snapshot.edges };
    expect(buildMapGraphIndex(clonedProvinces)).not.toBe(indexFromSnapshot);
  });
});
