import type {
  BalanceGrade,
  EdgeOrientation,
  GridCellCoord,
  MapEdge,
  MapProvince,
  MapSize,
  MapSizeSpecWithGrid,
  ProvinceCentroid,
  ProvinceScType,
  TerrainTile,
  Tier1ValidationReport,
  Tier2ValidationReport,
  Tier3ValidationReport,
  WarlordId,
  WarlordSpec,
} from "../contracts/index.js";

export interface WorkingProvince {
  idx: number;
  id: string;
  name: string;
  cells: GridCellCoord[];
  sc: ProvinceScType;
  owner: WarlordId | null;
  homeFaction: WarlordId | null;
  relicClaimed: boolean | null;
  pole: ProvinceCentroid;
}

export interface BridgeSlot {
  row: number;
  col: number;
  orient: EdgeOrientation;
  from: string;
  to: string;
  active: boolean;
}

export interface WorkingBridge {
  id: string;
  row: number;
  col: number;
  orientation: EdgeOrientation;
  from: string;
  to: string;
}

export interface FactionBalanceStats {
  wl: WarlordSpec;
  capDeg: number;
  sc1: number;
  sc2: number;
  avgBfs: number;
  voro: number;
  nearestEnemy: number;
}

export interface Tier3DetailedReport extends Tier3ValidationReport {
  clustersOk: number;
  totalPlayers: number;
  maxCapDeg: number;
  capViolations: Set<string>;
  allThreatCells: Set<string>;
  scBufferZone: Set<string>;
  sc1Violations: Set<string>;
  sc2Spread: number;
  factionStats: FactionBalanceStats[];
}

export interface MapValidationSummary {
  validated: boolean;
  tier1: Tier1ValidationReport;
  tier2: Tier2ValidationReport;
  tier3: Tier3DetailedReport;
}

export interface MapGraphIndex {
  edgeMap: Map<string, MapEdge>;
  landAdj: Map<string, Set<string>>;
  anyAdj: Map<string, Set<string>>;
  provinceById: Map<string, MapProvince>;
}

export interface WorkingMapData {
  mapSize: MapSize;
  seed: number;
  cfg: MapSizeSpecWithGrid;
  rows: number;
  cols: number;
  cell: number;
  pad: number;
  terrain: TerrainTile[][];
  ownerGrid: number[][];
  provinces: WorkingProvince[];
  edges: MapEdge[];
  edgeMap: Map<string, MapEdge>;
  landAdj: Map<string, Set<string>>;
  anyAdj: Map<string, Set<string>>;
  validBridgeSlots: BridgeSlot[];
  bridges: WorkingBridge[];
  threatCache: Map<string, Set<string>>;
  lastTier3: Tier3DetailedReport | null;
  validation: MapValidationSummary | null;
}

export const MAP_PAD = 48;

export function getBalanceGrade(score: number): BalanceGrade {
  if (score >= 85) return "S";
  if (score >= 75) return "A";
  if (score >= 60) return "B";
  return "C";
}

export function isWater(tile: TerrainTile): boolean {
  return tile === "RIVER" || tile === "BRIDGE" || tile === "SEA";
}

export function isLand(tile: TerrainTile): boolean {
  return tile === "LAND";
}

export function isRiverOrBridge(tile: TerrainTile): boolean {
  return tile === "RIVER" || tile === "BRIDGE";
}

export function getTerrain(grid: TerrainTile[][], r: number, c: number): TerrainTile {
  return grid[r]?.[c] ?? "SEA";
}

export function setTerrain(grid: TerrainTile[][], r: number, c: number, tile: TerrainTile): void {
  const row = grid[r];
  if (row) row[c] = tile;
}

export function getOwner(grid: number[][], r: number, c: number): number {
  return grid[r]?.[c] ?? -1;
}

export function setOwner(grid: number[][], r: number, c: number, val: number): void {
  const row = grid[r];
  if (row) row[c] = val;
}
