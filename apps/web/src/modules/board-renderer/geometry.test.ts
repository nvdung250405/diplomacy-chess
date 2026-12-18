import { generateValidatedMap } from "@diplomacy-chess/game-core";
import { describe, expect, it } from "vitest";
import {
  buildBoardGeometry,
  buildCoastSmoothPath,
  computeArrowPath,
  traceCellLoops,
} from "./geometry.js";

describe("board-renderer geometry", () => {
  it("traces closed loops and builds valid smooth SVG paths for every province on Map 5 seed 101", () => {
    const map = generateValidatedMap(5, 101);
    const geom = buildBoardGeometry(map, 0.3);

    expect(geom.provinces).toHaveLength(map.provinces.length);
    expect(geom.landmassPath.length).toBeGreaterThan(20);
    expect(geom.landmassPath).not.toContain("NaN");

    for (const prov of geom.provinces) {
      expect(prov.pathD.startsWith("M ")).toBe(true);
      expect(prov.pathD).toContain(" Z");
      expect(prov.pathD).not.toContain("NaN");
      expect(Number.isFinite(prov.cx)).toBe(true);
      expect(Number.isFinite(prov.cy)).toBe(true);
    }

    // Verify direct traceCellLoops & buildCoastSmoothPath produce at least 1 loop on a 2x2 block
    const sampleCells: [number, number][] = [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ];
    const loops = traceCellLoops(sampleCells, (r, c) => r >= 0 && r <= 1 && c >= 0 && c <= 1);
    expect(loops).toHaveLength(1);
    expect(loops[0]!.length).toBe(4);

    const path = buildCoastSmoothPath(
      loops,
      [
        ["LAND", "LAND", "SEA"],
        ["LAND", "LAND", "SEA"],
        ["SEA", "SEA", "SEA"],
      ],
      3,
      3,
      20,
      10,
      0.3,
    );
    expect(path).toContain("Q ");
    expect(path).not.toContain("NaN");
  });

  it("computes straight and curved arrow paths without NaN", () => {
    const straight = computeArrowPath(0, 0, 100, 0, 0);
    expect(straight.pathD).toContain("L ");
    expect(straight.pathD).not.toContain("NaN");

    const curved = computeArrowPath(0, 0, 100, 0, 10);
    expect(curved.pathD).toContain("Q ");
    expect(curved.midY).toBeGreaterThan(0);
  });
});
