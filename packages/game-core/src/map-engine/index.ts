export const MAP_ENGINE_MODULE = "map-engine" as const;

export { mulberry32, type PrngFn } from "./prng.js";
export { BinaryMinHeap } from "./heap.js";
export {
  pairKey,
  bfsGraph,
  getCrossbowReachable,
  getCapitalThreatZone,
  buildMapGraphIndex,
  type GraphLike,
  type CrossbowReachability,
} from "./graph.js";
export {
  generateTerrainTier1,
  countEdgeLand,
  count2x2Pinches,
  count2x2RiverPools,
  checkRiverToSea,
  validateTier1,
} from "./terrain.js";
export {
  canRemoveCell,
  partitionProvincesTier2,
  computeVisualPole,
  rebuildGeometryAndGraph,
  validateTier2,
} from "./partition.js";
export { assignFactionsAndSCsTier3, validateTier3 } from "./factions.js";
export { generateValidatedMap, validateMapSnapshot } from "./generator.js";
export {
  getBalanceGrade,
  type WorkingMapData,
  type WorkingProvince,
  type MapGraphIndex,
  type Tier3DetailedReport,
  type FactionBalanceStats,
  type MapValidationSummary,
} from "./types.js";
