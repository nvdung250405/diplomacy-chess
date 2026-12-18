import {
  GENERATOR_VERSION,
  MAP_SIZE_SPECS,
  WARLORDS,
  type MapPresetCode,
  type MapSize,
  type MapSnapshotV25,
} from "../contracts/index.js";
import { assignFactionsAndSCsTier3, validateTier3 } from "./factions.js";
import { pairKey } from "./graph.js";
import { partitionProvincesTier2, validateTier2 } from "./partition.js";
import { mulberry32 } from "./prng.js";
import { generateTerrainTier1, validateTier1 } from "./terrain.js";
import {
  MAP_PAD,
  type MapValidationSummary,
  type Tier3DetailedReport,
  type WorkingMapData,
} from "./types.js";

function createEmptyMapData(mapSize: MapSize, seed: number): WorkingMapData {
  const cfg = MAP_SIZE_SPECS[mapSize];
  return {
    mapSize,
    seed,
    cfg,
    rows: cfg.rows,
    cols: cfg.cols,
    cell: cfg.cellSize,
    pad: MAP_PAD,
    terrain: [],
    ownerGrid: [],
    provinces: [],
    edges: [],
    edgeMap: new Map(),
    landAdj: new Map(),
    anyAdj: new Map(),
    validBridgeSlots: [],
    bridges: [],
    threatCache: new Map(),
    lastTier3: null,
    validation: null,
  };
}

function cloneWorkingMap(m: WorkingMapData): WorkingMapData {
  const snap: WorkingMapData = {
    ...m,
    terrain: m.terrain.map((row) => [...row]),
    ownerGrid: m.ownerGrid.map((row) => [...row]),
    provinces: m.provinces.map((p) => ({
      ...p,
      cells: p.cells.map((c) => [c[0], c[1]]),
      pole: { ...p.pole },
    })),
    edges: m.edges.map((e) => ({
      ...e,
      bridges: e.bridges.map((b) => ({ ...b })),
      riverCrossings: e.riverCrossings.map((rc) => ({ ...rc })),
    })),
    edgeMap: new Map(),
    landAdj: new Map(),
    anyAdj: new Map(),
    validBridgeSlots: m.validBridgeSlots.map((s) => ({ ...s })),
    bridges: m.bridges.map((b) => ({ ...b })),
    threatCache: new Map(),
    lastTier3: null,
    validation: m.validation ? { ...m.validation } : null,
  };
  for (const e of snap.edges) snap.edgeMap.set(pairKey(e.u, e.v), e);
  for (const [k, s] of m.landAdj.entries()) snap.landAdj.set(k, new Set(s));
  for (const [k, s] of m.anyAdj.entries()) snap.anyAdj.set(k, new Set(s));
  return snap;
}

function runFullValidation(m: WorkingMapData): MapValidationSummary {
  const tier1 = validateTier1(m);
  const tier2 = validateTier2(m);
  const tier3 = validateTier3(m);
  const summary: MapValidationSummary = {
    validated: tier1.pass && tier2.pass && tier3.pass,
    tier1,
    tier2,
    tier3,
  };
  m.validation = summary;
  return summary;
}

function presetCodeToMapSize(preset: MapPresetCode): MapSize {
  if (preset === "small_5") return 5;
  if (preset === "medium_7") return 7;
  return 12;
}

function toMapSnapshotV25(m: WorkingMapData): MapSnapshotV25 {
  const validation = m.validation ?? runFullValidation(m);
  const t3 = validation.tier3;

  return {
    generatorVersion: GENERATOR_VERSION,
    seed: m.seed,
    preset: m.cfg.presetCode,
    validated: validation.validated,
    rules: {
      crossbowWeights: {
        directLand: 1,
        bridgeOnly: 2,
        riverOnly: 2,
        maxCost: 2,
      },
      capitalSafetyRange: 2,
      neutralSCMinLandDist: 2,
    },
    grid: {
      rows: m.rows,
      cols: m.cols,
      terrain: m.terrain.map((row) => [...row]),
      provinceGrid: m.ownerGrid.map((row) => [...row]),
    },
    provinces: m.provinces.map((p) => ({
      id: p.id,
      name: p.name,
      sc: p.sc,
      owner: p.owner,
      homeFaction: p.homeFaction,
      relicClaimed: p.relicClaimed,
      cells: p.cells.map((c) => [c[0], c[1]]),
      centroid: { ...p.pole },
    })),
    factions: WARLORDS.slice(0, m.cfg.players).map((w) => ({
      id: w.id,
      name: w.name,
      domain: w.domain,
      color: w.color,
    })),
    edges: m.edges.map((e) => ({
      u: e.u,
      v: e.v,
      engineType: e.engineType,
      directLand: e.directLand,
      bridges: e.bridges.map((b) => ({ ...b })),
      riverCrossings: e.riverCrossings.map((rc) => ({ ...rc })),
    })),
    validationReport: {
      tier1: {
        pass: validation.tier1.pass,
        edgeLand: validation.tier1.edgeLand,
        pinches: validation.tier1.pinches,
        pools: validation.tier1.pools,
        hydro: { ...validation.tier1.hydro },
      },
      tier2: { ...validation.tier2 },
      tier3: {
        pass: t3.pass,
        score: t3.score,
        grade: t3.grade,
        capDegViolations: t3.capDegViolations,
        enemySpread: t3.enemySpread,
        minSC2: t3.minSC2,
        maxSC2: t3.maxSC2,
        minVoro: t3.minVoro,
        isolatedByBridge: t3.isolatedByBridge,
      },
    },
  };
}

/**
 * Generates a deterministic MapSnapshotV25 using the staged retry pipeline
 * (Tier 1 -> Tier 2 -> Tier 3) ported directly from docs/wf.html v2.5.0.
 */
export function generateValidatedMap(mapSize: MapSize, seed: number): MapSnapshotV25 {
  let bestMap: WorkingMapData | null = null;
  let bestRank = -Infinity;

  const tryUpdateBest = (
    m: WorkingMapData,
    tier1: ReturnType<typeof validateTier1>,
    tier2: ReturnType<typeof validateTier2>,
    tier3: Tier3DetailedReport,
  ): void => {
    const validated = tier1.pass && tier2.pass && tier3.pass;
    const rank =
      (validated ? 1_000_000 : 0) +
      (tier1.pass ? 100_000 : 0) +
      (tier2.pass ? 50_000 : 0) +
      tier3.clustersOk * 1_000 +
      tier3.score;
    if (rank > bestRank) {
      bestRank = rank;
      m.validation = { validated, tier1, tier2, tier3 };
      bestMap = cloneWorkingMap(m);
    }
  };

  for (let t1Try = 0; t1Try < 14; t1Try++) {
    const m = createEmptyMapData(mapSize, seed);
    const rng1 = mulberry32(seed * 1009 + t1Try * 97 + mapSize * 13);
    const t1Pass = generateTerrainTier1(m, rng1);
    const t1 = validateTier1(m);
    if (!t1Pass) continue;

    for (let t2Try = 0; t2Try < 4; t2Try++) {
      const rng2 = mulberry32(seed * 2027 + t1Try * 131 + t2Try * 31);
      const t2Pass = partitionProvincesTier2(m, rng2);
      const t2 = validateTier2(m);
      if (!t2Pass) continue;

      let extraPassTries = 0;
      let hasValidatedInT2 = false;
      for (let t3Try = 0; t3Try < 12; t3Try++) {
        if (hasValidatedInT2) extraPassTries++;
        const rng3 = mulberry32(seed * 3037 + t1Try * 193 + t2Try * 53 + t3Try * 17);
        m.lastTier3 = null;
        if (assignFactionsAndSCsTier3(m, rng3)) {
          const t3 = m.lastTier3 ?? validateTier3(m);
          if (t3.score >= 75) {
            m.validation = {
              validated: t1.pass && t2.pass && t3.pass,
              tier1: t1,
              tier2: t2,
              tier3: t3,
            };
            return toMapSnapshotV25(m);
          }
          tryUpdateBest(m, t1, t2, t3);
          hasValidatedInT2 = true;
        } else if (m.lastTier3 || bestRank < 150_000 + mapSize * 1_000) {
          const t3 = m.lastTier3 ?? validateTier3(m);
          tryUpdateBest(m, t1, t2, t3);
        }
        const currentBest = bestMap as WorkingMapData | null;
        if (hasValidatedInT2 && extraPassTries >= 3 && currentBest?.validation?.validated) {
          return toMapSnapshotV25(currentBest);
        }
      }
      const bestAfterT3 = bestMap as WorkingMapData | null;
      if (bestAfterT3?.validation?.validated) {
        return toMapSnapshotV25(bestAfterT3);
      }
    }
  }

  if (!bestMap) {
    const fallback = createEmptyMapData(mapSize, seed);
    const rng = mulberry32(seed);
    generateTerrainTier1(fallback, rng);
    partitionProvincesTier2(fallback, rng);
    assignFactionsAndSCsTier3(fallback, rng);
    runFullValidation(fallback);
    return toMapSnapshotV25(fallback);
  }

  return toMapSnapshotV25(bestMap);
}

/**
 * Re-runs all 3 validation tiers against an arbitrary MapSnapshotV25.
 */
export function validateMapSnapshot(snapshot: MapSnapshotV25): MapSnapshotV25["validationReport"] & {
  validated: boolean;
} {
  const mapSize = presetCodeToMapSize(snapshot.preset);
  const cfg = MAP_SIZE_SPECS[mapSize];
  const working: WorkingMapData = {
    mapSize,
    seed: snapshot.seed,
    cfg,
    rows: snapshot.grid.rows,
    cols: snapshot.grid.cols,
    cell: cfg.cellSize,
    pad: MAP_PAD,
    terrain: snapshot.grid.terrain.map((row) => [...row]),
    ownerGrid: snapshot.grid.provinceGrid.map((row) => [...row]),
    provinces: snapshot.provinces.map((p, idx) => ({
      idx,
      id: p.id,
      name: p.name,
      cells: p.cells.map((c) => [c[0], c[1]]),
      sc: p.sc,
      owner: p.owner,
      homeFaction: p.homeFaction,
      relicClaimed: p.relicClaimed,
      pole: { ...p.centroid },
    })),
    edges: snapshot.edges.map((e) => ({
      ...e,
      bridges: e.bridges.map((b) => ({ ...b })),
      riverCrossings: e.riverCrossings.map((rc) => ({ ...rc })),
    })),
    edgeMap: new Map(),
    landAdj: new Map(),
    anyAdj: new Map(),
    validBridgeSlots: [],
    bridges: [],
    threatCache: new Map(),
    lastTier3: null,
    validation: null,
  };

  for (const p of working.provinces) {
    working.landAdj.set(p.id, new Set());
    working.anyAdj.set(p.id, new Set());
  }
  for (const e of working.edges) {
    working.edgeMap.set(pairKey(e.u, e.v), e);
    working.anyAdj.get(e.u)?.add(e.v);
    working.anyAdj.get(e.v)?.add(e.u);
    if (e.engineType === "land") {
      working.landAdj.get(e.u)?.add(e.v);
      working.landAdj.get(e.v)?.add(e.u);
    }
  }

  const summary = runFullValidation(working);
  const t3 = summary.tier3;
  return {
    validated: summary.validated,
    tier1: summary.tier1,
    tier2: summary.tier2,
    tier3: {
      pass: t3.pass,
      score: t3.score,
      grade: t3.grade,
      capDegViolations: t3.capDegViolations,
      enemySpread: t3.enemySpread,
      minSC2: t3.minSC2,
      maxSC2: t3.maxSC2,
      minVoro: t3.minVoro,
      isolatedByBridge: t3.isolatedByBridge,
    },
  };
}
