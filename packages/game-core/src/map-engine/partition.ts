import type {
  EdgeOrientation,
  GridCellCoord,
  MapEdge,
  ProvinceCentroid,
  Tier2ValidationReport,
} from "../contracts/index.js";
import { bfsGraph, pairKey } from "./graph.js";
import { BinaryMinHeap } from "./heap.js";
import type { PrngFn } from "./prng.js";
import {
  getOwner,
  getTerrain,
  isLand,
  isRiverOrBridge,
  setOwner,
  setTerrain,
  type WorkingMapData,
} from "./types.js";

const ORTHO_DIRS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const ALL_8_DIRS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export function computeVisualPole(
  m: WorkingMapData,
  cells: readonly GridCellCoord[],
  idx: number,
): ProvinceCentroid {
  let avgR = 0;
  let avgC = 0;
  for (const [r, c] of cells) {
    avgR += r;
    avgC += c;
  }
  avgR /= cells.length;
  avgC /= cells.length;

  let best: GridCellCoord = cells[0] ?? [0, 0];
  let bestScore = -Infinity;
  for (const [r, c] of cells) {
    let sameN = 0;
    for (const [dr, dc] of ALL_8_DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < m.rows && nc >= 0 && nc < m.cols && getOwner(m.ownerGrid, nr, nc) === idx) {
        sameN++;
      }
    }
    const score = sameN * 2.2 - Math.hypot(r - avgR, c - avgC) * 1.1;
    if (score > bestScore) {
      bestScore = score;
      best = [r, c];
    }
  }

  return {
    r: best[0],
    c: best[1],
    x: m.pad + best[1] * m.cell + m.cell / 2,
    y: m.pad + best[0] * m.cell + m.cell / 2,
  };
}

export function canRemoveCell(m: WorkingMapData, idx: number, remR: number, remC: number): boolean {
  const R = m.rows;
  const C = m.cols;
  const cells: GridCellCoord[] = [];
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (getOwner(m.ownerGrid, r, c) === idx && !(r === remR && c === remC)) {
        cells.push([r, c]);
      }
    }
  }
  if (cells.length < 3) return false;
  const first = cells[0];
  if (!first) return false;

  const set = new Set(cells.map(([r, c]) => r * C + c));
  const vis = new Set([first[0] * C + first[1]]);
  const q: GridCellCoord[] = [first];
  let h = 0;
  while (h < q.length) {
    const cur = q[h++];
    if (!cur) break;
    const [cr, cc] = cur;
    for (const [dr, dc] of ORTHO_DIRS) {
      const nr = cr + dr;
      const nc = cc + dc;
      const k = nr * C + nc;
      if (nr >= 0 && nr < R && nc >= 0 && nc < C && set.has(k) && !vis.has(k)) {
        vis.add(k);
        q.push([nr, nc]);
      }
    }
  }
  return vis.size === cells.length;
}

export function rebuildGeometryAndGraph(
  m: WorkingMapData,
  autoBridge = false,
  rng: PrngFn | null = null,
): void {
  const R = m.rows;
  const C = m.cols;
  const inB = (r: number, c: number): boolean => r >= 0 && r < R && c >= 0 && c < C;

  for (const p of m.provinces) p.cells = [];
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const idx = getOwner(m.ownerGrid, r, c);
      const prov = m.provinces[idx];
      if (idx >= 0 && prov) prov.cells.push([r, c]);
    }
  }
  for (const p of m.provinces) {
    if (p.cells.length === 0) continue;
    p.pole = computeVisualPole(m, p.cells, p.idx);
  }

  const computeTwoLayerGraph = (): void => {
    m.landAdj = new Map();
    m.anyAdj = new Map();
    m.edgeMap = new Map();
    m.bridges = [];
    m.validBridgeSlots = [];
    for (const p of m.provinces) {
      m.landAdj.set(p.id, new Set());
      m.anyAdj.set(p.id, new Set());
    }

    const getOrCreateEdge = (id1: string, id2: string): MapEdge => {
      const u = id1 < id2 ? id1 : id2;
      const v = id1 < id2 ? id2 : id1;
      const pk = `${u}|${v}`;
      let e = m.edgeMap.get(pk);
      if (!e) {
        e = { u, v, engineType: "river", directLand: false, bridges: [], riverCrossings: [] };
        m.edgeMap.set(pk, e);
      }
      return e;
    };

    // 1. Direct Land contacts
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const i1 = getOwner(m.ownerGrid, r, c);
        if (i1 < 0) continue;
        const p1 = m.provinces[i1];
        if (!p1) continue;
        for (const [dr, dc] of [
          [0, 1],
          [1, 0],
        ] as const) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inB(nr, nc)) continue;
          const i2 = getOwner(m.ownerGrid, nr, nc);
          const p2 = m.provinces[i2];
          if (i2 >= 0 && i2 !== i1 && p2) {
            const e = getOrCreateEdge(p1.id, p2.id);
            e.directLand = true;
            e.engineType = "land";
          }
        }
      }
    }

    // 2. River & Bridge crossings
    let bIdx = 1;
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const t = getTerrain(m.terrain, r, c);
        if (!isRiverOrBridge(t)) continue;
        const isB = t === "BRIDGE";

        const checks: { a: [number, number]; b: [number, number]; orient: EdgeOrientation }[] = [];
        if (
          inB(r, c - 1) &&
          inB(r, c + 1) &&
          getOwner(m.ownerGrid, r, c - 1) >= 0 &&
          getOwner(m.ownerGrid, r, c + 1) >= 0 &&
          getOwner(m.ownerGrid, r, c - 1) !== getOwner(m.ownerGrid, r, c + 1)
        ) {
          checks.push({ a: [r, c - 1], b: [r, c + 1], orient: "horizontal" });
        }
        if (
          inB(r - 1, c) &&
          inB(r + 1, c) &&
          getOwner(m.ownerGrid, r - 1, c) >= 0 &&
          getOwner(m.ownerGrid, r + 1, c) >= 0 &&
          getOwner(m.ownerGrid, r - 1, c) !== getOwner(m.ownerGrid, r + 1, c)
        ) {
          checks.push({ a: [r - 1, c], b: [r + 1, c], orient: "vertical" });
        }

        for (const ch of checks) {
          const p1 = m.provinces[getOwner(m.ownerGrid, ch.a[0], ch.a[1])];
          const p2 = m.provinces[getOwner(m.ownerGrid, ch.b[0], ch.b[1])];
          if (!p1 || !p2) continue;
          const e = getOrCreateEdge(p1.id, p2.id);

          m.validBridgeSlots.push({
            row: r,
            col: c,
            orient: ch.orient,
            from: p1.id,
            to: p2.id,
            active: isB,
          });
          if (isB) {
            e.bridges.push({ r, c, orient: ch.orient });
            e.engineType = "land";
            m.bridges.push({
              id: `b${String(bIdx++).padStart(2, "0")}`,
              row: r,
              col: c,
              orientation: ch.orient,
              from: p1.id,
              to: p2.id,
            });
          } else {
            e.riverCrossings.push({ r, c, orient: ch.orient });
          }
        }
      }
    }

    m.edges = [...m.edgeMap.values()];
    for (const e of m.edges) {
      m.anyAdj.get(e.u)?.add(e.v);
      m.anyAdj.get(e.v)?.add(e.u);
      if (e.engineType === "land") {
        m.landAdj.get(e.u)?.add(e.v);
        m.landAdj.get(e.v)?.add(e.u);
      }
    }
  };

  computeTwoLayerGraph();
  m.threatCache = new Map();

  if (autoBridge && m.provinces.length > 0) {
    const firstProv = m.provinces[0];
    if (!firstProv) return;
    const placed: [number, number][] = [];
    const farEnough = (r: number, c: number, d: number): boolean =>
      placed.every(([pr, pc]) => Math.hypot(r - pr, c - pc) >= d);

    // Phase A: Connect all disconnected components
    for (let guard = 0; guard < 40; guard++) {
      const comp = bfsGraph(m.landAdj, [firstProv.id]);
      if (comp.size === m.provinces.length) break;
      const cands = m.validBridgeSlots.filter(
        (s) => !s.active && comp.has(s.from) !== comp.has(s.to),
      );
      if (cands.length === 0) break;
      const pick = cands[Math.floor((rng ? rng() : 0.5) * cands.length)];
      if (!pick) break;
      setTerrain(m.terrain, pick.row, pick.col, "BRIDGE");
      placed.push([pick.row, pick.col]);
      computeTwoLayerGraph();
    }

    // Phase B: Add strategic redundant bridges so no basin is bottlenecked by 1 bridge
    const targetB = m.mapSize === 5 ? 7 : m.mapSize === 7 ? 10 : 16;
    const shuffled = [...m.validBridgeSlots].sort(() => (rng ? rng() - 0.5 : 0));
    for (const s of shuffled) {
      if (m.bridges.length >= targetB) break;
      if (s.active || m.landAdj.get(s.from)?.has(s.to)) continue;
      if (!farEnough(s.row, s.col, 3.6)) continue;
      setTerrain(m.terrain, s.row, s.col, "BRIDGE");
      placed.push([s.row, s.col]);
      computeTwoLayerGraph();
    }
  }
  m.threatCache = new Map();
}

export function validateTier2(m: WorkingMapData): Tier2ValidationReport {
  const target = m.cfg.totalProvinces;
  const count = m.provinces.length;
  const minCells = count > 0 ? Math.min(...m.provinces.map((p) => p.cells.length)) : 0;
  const firstProv = m.provinces[0];
  const reach = firstProv ? bfsGraph(m.landAdj, [firstProv.id]).size : 0;
  const pass = count === target && minCells >= 3 && reach === count;
  return { pass, count, target, minCells, reach };
}

export function partitionProvincesTier2(m: WorkingMapData, rng: PrngFn): boolean {
  const R = m.rows;
  const C = m.cols;
  const inB = (r: number, c: number): boolean => r >= 0 && r < R && c >= 0 && c < C;
  const target = m.cfg.totalProvinces;

  // Reset any existing bridges back to river before partitioning
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (getTerrain(m.terrain, r, c) === "BRIDGE") setTerrain(m.terrain, r, c, "RIVER");
    }
  }

  // Find land basins
  const vis: boolean[][] = Array.from({ length: R }, () => Array<boolean>(C).fill(false));
  const basins: GridCellCoord[][] = [];
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (isLand(getTerrain(m.terrain, r, c)) && !vis[r]?.[c]) {
        const cells: GridCellCoord[] = [];
        const q: GridCellCoord[] = [[r, c]];
        const vr = vis[r];
        if (vr) vr[c] = true;
        let h = 0;
        while (h < q.length) {
          const cur = q[h++];
          if (!cur) break;
          const [cr, cc] = cur;
          cells.push([cr, cc]);
          for (const [dr, dc] of ORTHO_DIRS) {
            const nr = cr + dr;
            const nc = cc + dc;
            const nvr = vis[nr];
            if (inB(nr, nc) && nvr && !nvr[nc] && isLand(getTerrain(m.terrain, nr, nc))) {
              nvr[nc] = true;
              q.push([nr, nc]);
            }
          }
        }
        basins.push(cells);
      }
    }
  }

  const maxPossible = basins.reduce((s, b) => s + Math.floor(b.length / 3), 0);
  if (maxPossible < target) return false;

  const totalLand = basins.reduce((s, b) => s + b.length, 0);
  const quotas = basins.map((b) =>
    Math.max(1, Math.min(Math.floor(b.length / 3), Math.round((b.length / totalLand) * target))),
  );
  let sumQ = quotas.reduce((a, b) => a + b, 0);
  while (sumQ < target) {
    let bestI = -1;
    let bestR = -1;
    for (let i = 0; i < basins.length; i++) {
      const basin = basins[i];
      const qi = quotas[i];
      if (!basin || qi === undefined) continue;
      if (qi < Math.floor(basin.length / 3)) {
        const ratio = basin.length / (qi + 1);
        if (ratio > bestR) {
          bestR = ratio;
          bestI = i;
        }
      }
    }
    if (bestI === -1) return false;
    quotas[bestI] = (quotas[bestI] ?? 0) + 1;
    sumQ++;
  }
  while (sumQ > target) {
    let bestI = -1;
    let worstR = Infinity;
    for (let i = 0; i < basins.length; i++) {
      const basin = basins[i];
      const qi = quotas[i];
      if (!basin || qi === undefined) continue;
      if (qi > 1) {
        const ratio = basin.length / qi;
        if (ratio < worstR) {
          worstR = ratio;
          bestI = i;
        }
      }
    }
    if (bestI === -1) return false;
    quotas[bestI] = (quotas[bestI] ?? 1) - 1;
    sumQ--;
  }

  m.ownerGrid = Array.from({ length: R }, () => Array<number>(C).fill(-1));
  const seeds: { idx: number; r: number; c: number; size: number }[] = [];
  let pIdx = 0;

  for (let b = 0; b < basins.length; b++) {
    const cells = basins[b];
    const k = quotas[b];
    if (!cells || k === undefined || cells.length === 0) continue;
    const initial = cells[Math.floor(rng() * cells.length)];
    if (!initial) continue;
    const chosen: GridCellCoord[] = [initial];
    const minD2 = new Float64Array(cells.length).fill(Infinity);
    for (let s = 1; s < k; s++) {
      const last = chosen[chosen.length - 1];
      if (!last) break;
      const [lr, lc] = last;
      let bestCell: GridCellCoord = initial;
      let bestScore = -1;
      for (let ci = 0; ci < cells.length; ci++) {
        const cell = cells[ci];
        if (!cell) continue;
        const [r, c] = cell;
        const d = (r - lr) * (r - lr) + (c - lc) * (c - lc);
        const curMin = minD2[ci] ?? Infinity;
        if (d < curMin) minD2[ci] = d;
        const score = (minD2[ci] ?? Infinity) * (0.85 + rng() * 0.3);
        if (score > bestScore) {
          bestScore = score;
          bestCell = [r, c];
        }
      }
      chosen.push(bestCell);
    }
    for (const [sr, sc] of chosen) {
      setOwner(m.ownerGrid, sr, sc, pIdx);
      seeds.push({ idx: pIdx, r: sr, c: sc, size: 1 });
      pIdx++;
    }
  }

  // BinaryMinHeap + Float32Array bestCost with lazy deletion
  const heap = new BinaryMinHeap<{ r: number; c: number; idx: number; cost: number }>();
  const bestCost = new Float32Array(R * C).fill(Infinity);
  const pushNbrs = (r: number, c: number, idx: number): void => {
    const ps = seeds[idx];
    if (!ps) return;
    for (const [dr, dc] of ORTHO_DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (
        !inB(nr, nc) ||
        !isLand(getTerrain(m.terrain, nr, nc)) ||
        getOwner(m.ownerGrid, nr, nc) !== -1
      ) {
        continue;
      }
      const flat = nr * C + nc;
      const dist = Math.hypot(nr - ps.r, nc - ps.c);
      const cost = Math.fround(ps.size * 0.72 + dist * 0.9 + rng() * 0.55);
      if (cost < (bestCost[flat] ?? Infinity)) {
        bestCost[flat] = cost;
        heap.push({ r: nr, c: nc, idx, cost });
      }
    }
  };

  for (const ps of seeds) pushNbrs(ps.r, ps.c, ps.idx);

  while (heap.size > 0) {
    const item = heap.pop();
    if (!item) break;
    const flat = item.r * C + item.c;
    if (getOwner(m.ownerGrid, item.r, item.c) !== -1 || item.cost > (bestCost[flat] ?? Infinity)) {
      continue;
    }
    const seed = seeds[item.idx];
    if (!seed) continue;
    setOwner(m.ownerGrid, item.r, item.c, item.idx);
    seed.size++;
    pushNbrs(item.r, item.c, item.idx);
  }

  // Rebalance any province < 3 cells
  for (let pass = 0; pass < 6; pass++) {
    let anySmall = false;
    for (let i = 0; i < seeds.length; i++) {
      const targetSeed = seeds[i];
      if (!targetSeed || targetSeed.size >= 3) continue;
      anySmall = true;
      for (let r = 0; r < R && targetSeed.size < 3; r++) {
        for (let c = 0; c < C && targetSeed.size < 3; c++) {
          if (getOwner(m.ownerGrid, r, c) !== i) continue;
          for (const [dr, dc] of ORTHO_DIRS) {
            const nr = r + dr;
            const nc = c + dc;
            if (!inB(nr, nc)) continue;
            const donor = getOwner(m.ownerGrid, nr, nc);
            const donorSeed = seeds[donor];
            if (
              donor >= 0 &&
              donor !== i &&
              donorSeed &&
              donorSeed.size >= 4 &&
              canRemoveCell(m, donor, nr, nc)
            ) {
              setOwner(m.ownerGrid, nr, nc, i);
              targetSeed.size++;
              donorSeed.size--;
              break;
            }
          }
        }
      }
    }
    if (!anySmall) break;
  }

  if (seeds.some((s) => s.size < 3)) return false;

  m.provinces = seeds.map((_s, idx) => ({
    idx,
    id: `p${String(idx + 1).padStart(2, "0")}`,
    name: `Tỉnh ${idx + 1}`,
    cells: [],
    sc: "none",
    owner: null,
    homeFaction: null,
    relicClaimed: null,
    pole: { r: 0, c: 0, x: 0, y: 0 },
  }));

  rebuildGeometryAndGraph(m, true, rng);
  return validateTier2(m).pass;
}

export function buildPairKeyHelper(a: string, b: string): string {
  return pairKey(a, b);
}
