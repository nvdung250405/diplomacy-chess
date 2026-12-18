import type { TerrainTile, Tier1HydroReport, Tier1ValidationReport } from "../contracts/index.js";
import type { PrngFn } from "./prng.js";
import {
  getTerrain,
  isLand,
  isRiverOrBridge,
  isWater,
  setTerrain,
  type WorkingMapData,
} from "./types.js";

const ORTHO_DIRS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

type CardinalDir = "E" | "S" | "N" | "W";

const OPP_DIR: Record<CardinalDir, CardinalDir> = {
  E: "W",
  W: "E",
  N: "S",
  S: "N",
};

export function countEdgeLand(m: WorkingMapData): number {
  let cnt = 0;
  const R = m.rows;
  const C = m.cols;
  for (let r = 0; r < R; r++) {
    if (isLand(getTerrain(m.terrain, r, 0))) cnt++;
    if (isLand(getTerrain(m.terrain, r, C - 1))) cnt++;
  }
  for (let c = 1; c < C - 1; c++) {
    if (isLand(getTerrain(m.terrain, 0, c))) cnt++;
    if (isLand(getTerrain(m.terrain, R - 1, c))) cnt++;
  }
  return cnt;
}

export function count2x2Pinches(m: WorkingMapData): number {
  let cnt = 0;
  for (let r = 0; r < m.rows - 1; r++) {
    for (let c = 0; c < m.cols - 1; c++) {
      const t00 = getTerrain(m.terrain, r, c);
      const t01 = getTerrain(m.terrain, r, c + 1);
      const t10 = getTerrain(m.terrain, r + 1, c);
      const t11 = getTerrain(m.terrain, r + 1, c + 1);
      const w00 = isWater(t00);
      const w01 = isWater(t01);
      const w10 = isWater(t10);
      const w11 = isWater(t11);
      const l00 = isLand(t00);
      const l01 = isLand(t01);
      const l10 = isLand(t10);
      const l11 = isLand(t11);
      if ((w00 && w11 && l01 && l10) || (l00 && l11 && w01 && w10)) cnt++;
    }
  }
  return cnt;
}

export function count2x2RiverPools(m: WorkingMapData): number {
  let cnt = 0;
  for (let r = 0; r < m.rows - 1; r++) {
    for (let c = 0; c < m.cols - 1; c++) {
      if (
        isRiverOrBridge(getTerrain(m.terrain, r, c)) &&
        isRiverOrBridge(getTerrain(m.terrain, r, c + 1)) &&
        isRiverOrBridge(getTerrain(m.terrain, r + 1, c)) &&
        isRiverOrBridge(getTerrain(m.terrain, r + 1, c + 1))
      ) {
        cnt++;
      }
    }
  }
  return cnt;
}

export function checkRiverToSea(m: WorkingMapData): Tier1HydroReport {
  const R = m.rows;
  const C = m.cols;
  const inB = (r: number, c: number): boolean => r >= 0 && r < R && c >= 0 && c < C;
  const reach: boolean[][] = Array.from({ length: R }, () => Array<boolean>(C).fill(false));
  const seaQ: [number, number][] = [];

  for (let r = 0; r < R; r++) {
    if (getTerrain(m.terrain, r, C - 1) === "SEA" && !reach[r]?.[C - 1]) {
      const row = reach[r];
      if (row) row[C - 1] = true;
      seaQ.push([r, C - 1]);
    }
  }
  for (let c = 0; c < C; c++) {
    if (getTerrain(m.terrain, R - 1, c) === "SEA" && !reach[R - 1]?.[c]) {
      const row = reach[R - 1];
      if (row) row[c] = true;
      seaQ.push([R - 1, c]);
    }
  }

  let h = 0;
  while (h < seaQ.length) {
    const cur = seaQ[h++];
    if (!cur) break;
    const [cr, cc] = cur;
    for (const [dr, dc] of ORTHO_DIRS) {
      const nr = cr + dr;
      const nc = cc + dc;
      const reachRow = reach[nr];
      if (inB(nr, nc) && reachRow && !reachRow[nc] && getTerrain(m.terrain, nr, nc) === "SEA") {
        reachRow[nc] = true;
        seaQ.push([nr, nc]);
      }
    }
  }

  let totalRiver = 0;
  let reachedRiver = 0;
  let inlandSea = 0;
  const riverQ: [number, number][] = [];
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const tile = getTerrain(m.terrain, r, c);
      if (tile === "SEA") {
        if (reach[r]?.[c]) riverQ.push([r, c]);
        else inlandSea++;
      } else if (isRiverOrBridge(tile)) {
        totalRiver++;
      }
    }
  }

  h = 0;
  while (h < riverQ.length) {
    const cur = riverQ[h++];
    if (!cur) break;
    const [cr, cc] = cur;
    for (const [dr, dc] of ORTHO_DIRS) {
      const nr = cr + dr;
      const nc = cc + dc;
      const reachRow = reach[nr];
      if (
        inB(nr, nc) &&
        reachRow &&
        !reachRow[nc] &&
        isRiverOrBridge(getTerrain(m.terrain, nr, nc))
      ) {
        reachRow[nc] = true;
        reachedRiver++;
        riverQ.push([nr, nc]);
      }
    }
  }

  return {
    totalRiver,
    reachedRiver,
    inlandSea,
    ok: totalRiver > 0 && reachedRiver === totalRiver && inlandSea === 0,
  };
}

export function validateTier1(m: WorkingMapData): Tier1ValidationReport {
  const edgeLand = countEdgeLand(m);
  const pinches = count2x2Pinches(m);
  const pools = count2x2RiverPools(m);
  const hydro = checkRiverToSea(m);
  const pass = edgeLand === 0 && pinches === 0 && pools === 0 && hydro.ok;
  return { pass, edgeLand, pinches, pools, hydro };
}

export function generateTerrainTier1(m: WorkingMapData, rng: PrngFn): boolean {
  const R = m.rows;
  const C = m.cols;
  const inB = (r: number, c: number): boolean => r >= 0 && r < R && c >= 0 && c < C;

  m.terrain = Array.from({ length: R }, () => Array<TerrainTile>(C).fill("LAND"));
  const p1 = rng() * 6.28;
  const p2 = rng() * 6.28;
  const p3 = rng() * 6.28;
  const p4 = rng() * 6.28;
  const p5 = rng() * 6.28;
  const p6 = rng() * 6.28;
  const sealRows = m.mapSize === 12 ? 5 : 4;
  const sealCols = m.mapSize === 12 ? 8 : 7;

  for (let r = 0; r < R; r++) {
    const ny = r / (R - 1);
    const eastSeaCol = Math.min(
      C - 2,
      C - 2.6 - ny * 1.8 + Math.sin(ny * 4.5 + p1) * 1.2 + Math.cos(ny * 8.1 + p2) * 0.45,
    );
    const westMtnCol = Math.max(1, 1.5 + (1 - ny) * 1.35 + Math.sin(ny * 4.2 + p3) * 0.85);
    for (let c = 0; c < C; c++) {
      const nx = c / (C - 1);
      const southSeaRow = Math.min(
        R - 2,
        R - 2.6 - nx * 1.3 + Math.sin(nx * 4.8 + p5) * 1.1 + Math.cos(nx * 8.2 + p6) * 0.45,
      );
      const northMtnRow = Math.max(
        1,
        1.45 + Math.sin(nx * 4.7 + p4) * 0.85 + (nx < 0.22 ? (0.22 - nx) * 2.5 : 0),
      );
      const inSeal = r >= R - sealRows && c >= C - sealCols;

      if (inSeal || c >= eastSeaCol || r >= southSeaRow) setTerrain(m.terrain, r, c, "SEA");
      else if (c < westMtnCol || r < northMtnRow) setTerrain(m.terrain, r, c, "MOUNTAIN");
      else setTerrain(m.terrain, r, c, "LAND");
    }
  }

  // Carve 4-connected orthogonal rivers guaranteed to flow toward Sea
  const carveRiver = (sr: number, sc: number, biasS: number, biasE: number): void => {
    let r = sr;
    let c = sc;
    let steps = 0;
    let lastDir: CardinalDir | null = null;

    while (inB(r, c) && steps++ < (R + C) * 2) {
      if (getTerrain(m.terrain, r, c) === "SEA") break;
      setTerrain(m.terrain, r, c, "RIVER");

      if (
        ORTHO_DIRS.some(
          ([dr, dc]) => inB(r + dr, c + dc) && getTerrain(m.terrain, r + dr, c + dc) === "SEA",
        )
      ) {
        break;
      }

      const dirs: { dr: number; dc: number; w: number; name: CardinalDir }[] = [
        { dr: 0, dc: 1, w: biasE, name: "E" },
        { dr: 1, dc: 0, w: biasS, name: "S" },
        { dr: -1, dc: 0, w: 0.12, name: "N" },
        { dr: 0, dc: -1, w: 0.06, name: "W" },
      ];
      const valid: { dr: number; dc: number; w: number; name: CardinalDir; nr: number; nc: number }[] =
        [];
      let totalW = 0;
      for (const d of dirs) {
        if (lastDir && d.name === OPP_DIR[lastDir]) continue;
        const nr = r + d.dr;
        const nc = c + d.dc;
        if (!inB(nr, nc) || nr <= 1 || nc <= 1) continue;
        if (steps > 3 && getTerrain(m.terrain, nr, nc) === "MOUNTAIN") continue;
        let riverAdj = 0;
        for (const [ar, ac] of ORTHO_DIRS) {
          if (inB(nr + ar, nc + ac) && getTerrain(m.terrain, nr + ar, nc + ac) === "RIVER") {
            riverAdj++;
          }
        }
        if (riverAdj >= 2 && getTerrain(m.terrain, nr, nc) !== "RIVER") continue;
        const w = d.w * (0.7 + rng() * 0.6);
        valid.push({ ...d, nr, nc, w });
        totalW += w;
      }
      if (valid.length === 0) break;
      const joinExisting =
        steps > 4 && valid.find((v) => getTerrain(m.terrain, v.nr, v.nc) === "RIVER");
      if (joinExisting) break;

      let pick = rng() * totalW;
      let chosen = valid[0];
      if (!chosen) break;
      for (const v of valid) {
        pick -= v.w;
        if (pick <= 0) {
          chosen = v;
          break;
        }
      }
      r = chosen.nr;
      c = chosen.nc;
      lastDir = chosen.name;
    }
  };

  // Main river from NW mountains
  carveRiver(
    Math.max(2, Math.floor(R * (0.16 + rng() * 0.08))),
    Math.max(2, Math.floor(C * (0.2 + rng() * 0.08))),
    0.6,
    0.72,
  );
  for (let rv = 1; rv < m.cfg.rivers; rv++) {
    const frac = rv / m.cfg.rivers;
    const sr = Math.max(
      2,
      Math.min(R - 6, Math.floor(R * (0.14 + frac * 0.42 + (rng() - 0.5) * 0.08))),
    );
    const sc = Math.max(
      3,
      Math.min(C - 8, Math.floor(C * (0.22 + frac * 0.28 + (rng() - 0.5) * 0.08))),
    );
    const goSouth = rv % 2 === 1;
    carveRiver(sr, sc, goSouth ? 0.82 : 0.42, goSouth ? 0.44 : 0.85);
  }

  const isProtected = (r: number, c: number): boolean =>
    r <= 0 || c <= 0 || r >= R - 2 || c >= C - 2;

  const countLandNbr = (r: number, c: number): number => {
    let cnt = 0;
    for (const [dr, dc] of ORTHO_DIRS) {
      if (inB(r + dr, c + dc) && isLand(getTerrain(m.terrain, r + dr, c + dc))) cnt++;
    }
    return cnt;
  };

  const getOuterSea = (): boolean[][] => {
    const outer: boolean[][] = Array.from({ length: R }, () => Array<boolean>(C).fill(false));
    const sq: [number, number][] = [];
    for (let r = 0; r < R; r++) {
      if (getTerrain(m.terrain, r, C - 1) === "SEA" && !outer[r]?.[C - 1]) {
        const row = outer[r];
        if (row) row[C - 1] = true;
        sq.push([r, C - 1]);
      }
    }
    for (let c = 0; c < C; c++) {
      if (getTerrain(m.terrain, R - 1, c) === "SEA" && !outer[R - 1]?.[c]) {
        const row = outer[R - 1];
        if (row) row[c] = true;
        sq.push([R - 1, c]);
      }
    }
    let sh = 0;
    while (sh < sq.length) {
      const cur = sq[sh++];
      if (!cur) break;
      const [cr, cc] = cur;
      for (const [dr, dc] of ORTHO_DIRS) {
        const nr = cr + dr;
        const nc = cc + dc;
        const row = outer[nr];
        if (inB(nr, nc) && row && !row[nc] && getTerrain(m.terrain, nr, nc) === "SEA") {
          row[nc] = true;
          sq.push([nr, nc]);
        }
      }
    }
    return outer;
  };

  const creates2x2RiverAt = (r: number, c: number): boolean => {
    for (let pr = r - 1; pr <= r; pr++) {
      for (let pc = c - 1; pc <= c; pc++) {
        if (pr >= 0 && pr < R - 1 && pc >= 0 && pc < C - 1) {
          if (
            isRiverOrBridge(getTerrain(m.terrain, pr, pc)) &&
            isRiverOrBridge(getTerrain(m.terrain, pr, pc + 1)) &&
            isRiverOrBridge(getTerrain(m.terrain, pr + 1, pc)) &&
            isRiverOrBridge(getTerrain(m.terrain, pr + 1, pc + 1))
          ) {
            return true;
          }
        }
      }
    }
    return false;
  };

  for (let iter = 0; iter < 12; iter++) {
    // 1. Remove 2x2 inland river pools
    for (let r = 1; r < R - 2; r++) {
      for (let c = 1; c < C - 2; c++) {
        if (
          getTerrain(m.terrain, r, c) === "RIVER" &&
          getTerrain(m.terrain, r, c + 1) === "RIVER" &&
          getTerrain(m.terrain, r + 1, c) === "RIVER" &&
          getTerrain(m.terrain, r + 1, c + 1) === "RIVER"
        ) {
          const corners: [number, number][] = [
            [r, c],
            [r, c + 1],
            [r + 1, c],
            [r + 1, c + 1],
          ];
          corners.sort((a, b) => countLandNbr(b[0], b[1]) - countLandNbr(a[0], a[1]));
          const first = corners[0];
          if (first && !isProtected(first[0], first[1])) {
            setTerrain(m.terrain, first[0], first[1], "LAND");
          }
        }
      }
    }

    // 2. Eliminate 2x2 diagonal pinches
    let pinchPass = 0;
    let changed = true;
    while (changed && pinchPass++ < 30) {
      changed = false;
      for (let r = 0; r < R - 1; r++) {
        for (let c = 0; c < C - 1; c++) {
          const t00 = getTerrain(m.terrain, r, c);
          const t01 = getTerrain(m.terrain, r, c + 1);
          const t10 = getTerrain(m.terrain, r + 1, c);
          const t11 = getTerrain(m.terrain, r + 1, c + 1);
          const w00 = isWater(t00);
          const w01 = isWater(t01);
          const w10 = isWater(t10);
          const w11 = isWater(t11);
          const l00 = isLand(t00);
          const l01 = isLand(t01);
          const l10 = isLand(t10);
          const l11 = isLand(t11);
          if (w00 && w11 && l01 && l10) {
            if (!isProtected(r, c) && t00 === "RIVER") setTerrain(m.terrain, r, c, "LAND");
            else if (!isProtected(r + 1, c + 1) && t11 === "RIVER") {
              setTerrain(m.terrain, r + 1, c + 1, "LAND");
            } else {
              setTerrain(m.terrain, r, c + 1, t00 === "SEA" || t11 === "SEA" ? "SEA" : "RIVER");
            }
            changed = true;
          } else if (l00 && l11 && w01 && w10) {
            if (!isProtected(r, c + 1) && t01 === "RIVER") {
              setTerrain(m.terrain, r, c + 1, "LAND");
            } else if (!isProtected(r + 1, c) && t10 === "RIVER") {
              setTerrain(m.terrain, r + 1, c, "LAND");
            } else {
              setTerrain(m.terrain, r + 1, c + 1, t01 === "SEA" || t10 === "SEA" ? "SEA" : "RIVER");
            }
            changed = true;
          }
        }
      }
    }

    // 3. Remove tiny land islands (< 3 tiles) without creating inland SEA lakes
    const outerSea = getOuterSea();
    const visL: boolean[][] = Array.from({ length: R }, () => Array<boolean>(C).fill(false));
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        if (isLand(getTerrain(m.terrain, r, c)) && !visL[r]?.[c]) {
          const comp: [number, number][] = [];
          const q: [number, number][] = [[r, c]];
          const startRow = visL[r];
          if (startRow) startRow[c] = true;
          let qh = 0;
          while (qh < q.length) {
            const cur = q[qh++];
            if (!cur) break;
            const [cr, cc] = cur;
            comp.push([cr, cc]);
            for (const [dr, dc] of ORTHO_DIRS) {
              const nr = cr + dr;
              const nc = cc + dc;
              const vr = visL[nr];
              if (inB(nr, nc) && vr && !vr[nc] && isLand(getTerrain(m.terrain, nr, nc))) {
                vr[nc] = true;
                q.push([nr, nc]);
              }
            }
          }
          if (comp.length < 3) {
            const touchesOuterSea = comp.some(([cr, cc]) =>
              ORTHO_DIRS.some(([dr, dc]) => inB(cr + dr, cc + dc) && outerSea[cr + dr]?.[cc + dc]),
            );
            if (touchesOuterSea) {
              for (const [cr, cc] of comp) {
                setTerrain(m.terrain, cr, cc, "SEA");
                const osRow = outerSea[cr];
                if (osRow) osRow[cc] = true;
              }
            } else {
              const touchesRiver = comp.some(([cr, cc]) =>
                ORTHO_DIRS.some(
                  ([dr, dc]) =>
                    inB(cr + dr, cc + dc) && isRiverOrBridge(getTerrain(m.terrain, cr + dr, cc + dc)),
                ),
              );
              if (!touchesRiver) {
                for (const [cr, cc] of comp) setTerrain(m.terrain, cr, cc, "MOUNTAIN");
              } else {
                for (const [cr, cc] of comp) {
                  setTerrain(m.terrain, cr, cc, "RIVER");
                  if (creates2x2RiverAt(cr, cc)) {
                    setTerrain(m.terrain, cr, cc, "MOUNTAIN");
                  }
                }
              }
            }
          }
        }
      }
    }

    // 4. Reverse BFS from outer-edge SEA only: any RIVER tile not connected to outer SEA becomes LAND
    const seaReach = getOuterSea();
    const sq: [number, number][] = [];
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        if (seaReach[r]?.[c]) sq.push([r, c]);
      }
    }
    let sh = 0;
    while (sh < sq.length) {
      const cur = sq[sh++];
      if (!cur) break;
      const [cr, cc] = cur;
      for (const [dr, dc] of ORTHO_DIRS) {
        const nr = cr + dr;
        const nc = cc + dc;
        const sr = seaReach[nr];
        if (inB(nr, nc) && sr && !sr[nc] && isRiverOrBridge(getTerrain(m.terrain, nr, nc))) {
          sr[nc] = true;
          sq.push([nr, nc]);
        }
      }
    }
    let fixedRiver = false;
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        if (isRiverOrBridge(getTerrain(m.terrain, r, c)) && !seaReach[r]?.[c]) {
          setTerrain(m.terrain, r, c, "LAND");
          fixedRiver = true;
        }
      }
    }
    if (!fixedRiver && count2x2Pinches(m) === 0 && count2x2RiverPools(m) === 0) break;
  }

  return validateTier1(m).pass;
}
