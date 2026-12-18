import {
  MAP_SIZE_SPECS,
  type MapSize,
  type MapSnapshotV25,
  type TerrainTile,
} from "@diplomacy-chess/game-core";

export type GridPoint = readonly [number, number];
export type GridLoop = GridPoint[];

function isLandTile(tile: TerrainTile | undefined): boolean {
  return tile === "LAND" || tile === "MOUNTAIN";
}

function isWaterTile(tile: TerrainTile | undefined): boolean {
  return tile === "SEA" || tile === "RIVER" || tile === "BRIDGE";
}

function presetToMapSize(preset: MapSnapshotV25["preset"]): MapSize {
  if (preset === "small_5") return 5;
  if (preset === "medium_7") return 7;
  return 12;
}

/**
 * Ported directly from docs/wf.html (lines 1793-1839):
 * traces closed simplified boundary loops around a set of grid cells.
 */
export function traceCellLoops(
  cells: readonly (readonly [number, number])[],
  matchFn: (r: number, c: number) => boolean,
): GridLoop[] {
  const nextMap = new Map<string, GridPoint[]>();
  const addDir = (x1: number, y1: number, x2: number, y2: number): void => {
    const k = `${x1},${y1}`;
    const list = nextMap.get(k);
    if (list) {
      list.push([x2, y2]);
    } else {
      nextMap.set(k, [[x2, y2]]);
    }
  };

  for (const cell of cells) {
    const r = cell[0];
    const c = cell[1];
    if (!matchFn(r - 1, c)) addDir(c, r, c + 1, r);
    if (!matchFn(r, c + 1)) addDir(c + 1, r, c + 1, r + 1);
    if (!matchFn(r + 1, c)) addDir(c + 1, r + 1, c, r + 1);
    if (!matchFn(r, c - 1)) addDir(c, r + 1, c, r);
  }

  const used = new Set<string>();
  const loops: GridLoop[] = [];

  for (const [startKey, targets] of nextMap.entries()) {
    for (const target of targets) {
      const nx = target[0];
      const ny = target[1];
      const edgeKey = `${startKey}->${nx},${ny}`;
      if (used.has(edgeKey)) continue;

      const startParts = startKey.split(",").map(Number);
      const sx = startParts[0] ?? 0;
      const sy = startParts[1] ?? 0;
      const loop: GridPoint[] = [[sx, sy]];
      let tx = nx;
      let ty = ny;
      used.add(edgeKey);

      let guard = 0;
      while ((tx !== sx || ty !== sy) && guard < 2000) {
        guard += 1;
        loop.push([tx, ty]);
        const curKey = `${tx},${ty}`;
        const candidates = nextMap.get(curKey) ?? [];
        let chosen: GridPoint | null = null;
        for (const cand of candidates) {
          const nextEdgeKey = `${curKey}->${cand[0]},${cand[1]}`;
          if (!used.has(nextEdgeKey)) {
            chosen = cand;
            used.add(nextEdgeKey);
            break;
          }
        }
        if (!chosen) break;
        tx = chosen[0];
        ty = chosen[1];
      }

      const simplified: GridPoint[] = [];
      const n = loop.length;
      for (let i = 0; i < n; i += 1) {
        const prev = loop[(i - 1 + n) % n]!;
        const cur = loop[i]!;
        const next = loop[(i + 1) % n]!;
        const cross =
          (cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]);
        if (cross !== 0) simplified.push(cur);
      }

      if (simplified.length >= 3) {
        loops.push(simplified);
      }
    }
  }

  return loops;
}

function isPureOuterCoastCorner(
  terrain: readonly (readonly TerrainTile[])[],
  rows: number,
  cols: number,
  gx: number,
  gy: number,
): boolean {
  let landCnt = 0;
  const offsets: readonly (readonly [number, number])[] = [
    [gy - 1, gx - 1],
    [gy - 1, gx],
    [gy, gx - 1],
    [gy, gx],
  ];
  for (const [r, c] of offsets) {
    if (r >= 0 && r < rows && c >= 0 && c < cols && isLandTile(terrain[r]?.[c])) {
      landCnt += 1;
    }
  }
  return landCnt === 1;
}

/**
 * Generates an SVG path string with smooth quadratic curves ONLY on pure outer
 * coastal corners (prevents water-gap artifacts between adjacent provinces).
 */
export function buildCoastSmoothPath(
  loops: readonly GridLoop[],
  terrain: readonly (readonly TerrainTile[])[],
  rows: number,
  cols: number,
  cellSize: number,
  pad: number,
  smoothFactor: number = 0.3,
): string {
  let d = "";
  const radius = cellSize * 0.44 * smoothFactor;

  for (const pts of loops) {
    const n = pts.length;
    const screen = pts.map(([gx, gy]) => ({
      gx,
      gy,
      x: pad + gx * cellSize,
      y: pad + gy * cellSize,
    }));

    for (let i = 0; i < n; i += 1) {
      const prev = screen[(i - 1 + n) % n]!;
      const cur = screen[i]!;
      const next = screen[(i + 1) % n]!;
      const roundThis =
        smoothFactor > 0.01 && isPureOuterCoastCorner(terrain, rows, cols, cur.gx, cur.gy);

      if (!roundThis) {
        d += i === 0 ? `M ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}` : ` L ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`;
      } else {
        const len1 = Math.hypot(cur.x - prev.x, cur.y - prev.y) || 1;
        const len2 = Math.hypot(next.x - cur.x, next.y - cur.y) || 1;
        const cut1 = Math.min(radius, len1 * 0.45);
        const cut2 = Math.min(radius, len2 * 0.45);
        const x1 = cur.x - ((cur.x - prev.x) / len1) * cut1;
        const y1 = cur.y - ((cur.y - prev.y) / len1) * cut1;
        const x2 = cur.x + ((next.x - cur.x) / len2) * cut2;
        const y2 = cur.y + ((next.y - cur.y) / len2) * cut2;
        d += i === 0 ? `M ${x1.toFixed(1)} ${y1.toFixed(1)}` : ` L ${x1.toFixed(1)} ${y1.toFixed(1)}`;
        d += ` Q ${cur.x.toFixed(1)} ${cur.y.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      }
    }
    d += " Z ";
  }

  return d.trim();
}

export interface ProvinceGeometry {
  readonly id: string;
  readonly name: string;
  readonly sc: MapSnapshotV25["provinces"][number]["sc"];
  readonly homeFaction: MapSnapshotV25["provinces"][number]["homeFaction"];
  readonly pathD: string;
  readonly cx: number;
  readonly cy: number;
}

export interface BridgeGeometry {
  readonly key: string;
  readonly row: number;
  readonly col: number;
  readonly orient: "horizontal" | "vertical";
}

export interface RippleGeometry {
  readonly key: string;
  readonly cx: number;
  readonly cy: number;
  readonly isRiver: boolean;
}

export interface MountainGeometry {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}

export interface BoardGeometry {
  readonly cacheKey: string;
  readonly viewW: number;
  readonly viewH: number;
  readonly cellSize: number;
  readonly pad: number;
  readonly landmassPath: string;
  readonly provinces: readonly ProvinceGeometry[];
  readonly provinceById: Readonly<Record<string, ProvinceGeometry>>;
  readonly bridges: readonly BridgeGeometry[];
  readonly ripples: readonly RippleGeometry[];
  readonly mountains: readonly MountainGeometry[];
}

export function buildBoardGeometry(
  mapSnapshot: MapSnapshotV25,
  smoothFactor: number = 0.3,
): BoardGeometry {
  const mapSize = presetToMapSize(mapSnapshot.preset);
  const spec = MAP_SIZE_SPECS[mapSize];
  const cellSize = spec.cellSize;
  const pad = Math.round(cellSize * 0.9);
  const { rows, cols, terrain, provinceGrid } = mapSnapshot.grid;
  const viewW = cols * cellSize + pad * 2;
  const viewH = rows * cellSize + pad * 2;

  const allLandCells: [number, number][] = [];
  const ripples: RippleGeometry[] = [];
  const mountains: MountainGeometry[] = [];

  for (let r = 0; r < rows; r += 1) {
    const rowTiles = terrain[r];
    if (!rowTiles) continue;
    for (let c = 0; c < cols; c += 1) {
      const t = rowTiles[c];
      if (isLandTile(t)) {
        allLandCells.push([r, c]);
      }
      if (t === "MOUNTAIN") {
        mountains.push({
          key: `m-${r}-${c}`,
          x: pad + c * cellSize,
          y: pad + r * cellSize,
        });
      }
      if (isWaterTile(t) && ((r + c) % 2 === 0 || t === "RIVER")) {
        ripples.push({
          key: `w-${r}-${c}`,
          cx: pad + c * cellSize + cellSize / 2,
          cy: pad + r * cellSize + cellSize / 2,
          isRiver: t === "RIVER",
        });
      }
    }
  }

  const unifiedLoops = traceCellLoops(
    allLandCells,
    (r, c) => r >= 0 && r < rows && c >= 0 && c < cols && isLandTile(terrain[r]?.[c]),
  );
  const landmassPath = buildCoastSmoothPath(
    unifiedLoops,
    terrain,
    rows,
    cols,
    cellSize,
    pad,
    smoothFactor,
  );

  const provinces: ProvinceGeometry[] = [];
  const provinceById: Record<string, ProvinceGeometry> = {};

  for (let idx = 0; idx < mapSnapshot.provinces.length; idx += 1) {
    const prov = mapSnapshot.provinces[idx]!;
    if (prov.cells.length === 0) continue;

    // Match cells belonging to this province using provinceGrid (fallback to cell Set)
    const ownerIdx = provinceGrid[prov.cells[0]![0]]?.[prov.cells[0]![1]] ?? idx;
    const loops = traceCellLoops(
      prov.cells,
      (r, c) => r >= 0 && r < rows && c >= 0 && c < cols && provinceGrid[r]?.[c] === ownerIdx,
    );
    const pathD = buildCoastSmoothPath(loops, terrain, rows, cols, cellSize, pad, smoothFactor);

    const cx = pad + prov.centroid.c * cellSize + cellSize / 2;
    const cy = pad + prov.centroid.r * cellSize + cellSize / 2;

    const geom: ProvinceGeometry = {
      id: prov.id,
      name: prov.name,
      sc: prov.sc,
      homeFaction: prov.homeFaction,
      pathD,
      cx,
      cy,
    };
    provinces.push(geom);
    provinceById[prov.id] = geom;
  }

  const seenBridges = new Set<string>();
  const bridges: BridgeGeometry[] = [];
  for (const edge of mapSnapshot.edges) {
    for (const br of edge.bridges) {
      const key = `${br.r}-${br.c}`;
      if (seenBridges.has(key)) continue;
      seenBridges.add(key);
      bridges.push({
        key,
        row: br.r,
        col: br.c,
        orient: br.orient,
      });
    }
  }

  return {
    cacheKey: `${mapSnapshot.preset}:${mapSnapshot.seed}:${smoothFactor}`,
    viewW,
    viewH,
    cellSize,
    pad,
    landmassPath,
    provinces,
    provinceById,
    bridges,
    ripples,
    mountains,
  };
}

export interface CurvedArrowPoints {
  readonly pathD: string;
  readonly midX: number;
  readonly midY: number;
}

/**
 * Computes a line or gently curved quadratic Bezier arrow between two points.
 * Opposing arrows between the same pair of provinces get a perpendicular offset.
 */
export function computeArrowPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  curveOffset: number = 0,
  startTrim: number = 10,
  endTrim: number = 13,
): CurvedArrowPoints {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const sx = x1 + ux * Math.min(startTrim, len * 0.25);
  const sy = y1 + uy * Math.min(startTrim, len * 0.25);
  const ex = x2 - ux * Math.min(endTrim, len * 0.25);
  const ey = y2 - uy * Math.min(endTrim, len * 0.25);

  const cx = (sx + ex) / 2 + nx * curveOffset;
  const cy = (sy + ey) / 2 + ny * curveOffset;

  const pathD =
    Math.abs(curveOffset) < 0.5
      ? `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`
      : `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;

  // Approximate midpoint along curve
  const midX = 0.25 * sx + 0.5 * cx + 0.25 * ex;
  const midY = 0.25 * sy + 0.5 * cy + 0.25 * ey;
  return { pathD, midX, midY };
}
