import { z } from "zod";
import {
  BalanceGradeSchema,
  EdgeEngineTypeSchema,
  EdgeOrientationSchema,
  MapPresetCodeSchema,
  MapSizeSchema,
  ProvinceScTypeSchema,
  TerrainTileSchema,
  WarlordIdSchema,
} from "./enums.js";

export const ProvinceCentroidSchema = z
  .object({
    r: z.number().int(),
    c: z.number().int(),
    x: z.number(),
    y: z.number(),
  })
  .strict();
export type ProvinceCentroid = z.infer<typeof ProvinceCentroidSchema>;

export const GridCellCoordSchema = z.tuple([z.number().int(), z.number().int()]);
export type GridCellCoord = z.infer<typeof GridCellCoordSchema>;

export const MapProvinceSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    sc: ProvinceScTypeSchema,
    owner: WarlordIdSchema.nullable(),
    homeFaction: WarlordIdSchema.nullable(),
    relicClaimed: z.boolean().nullable(),
    cells: z.array(GridCellCoordSchema),
    centroid: ProvinceCentroidSchema,
  })
  .strict();
export type MapProvince = z.infer<typeof MapProvinceSchema>;

export const MapFactionInfoSchema = z
  .object({
    id: WarlordIdSchema,
    name: z.string(),
    domain: z.string(),
    color: z.string(),
  })
  .strict();
export type MapFactionInfo = z.infer<typeof MapFactionInfoSchema>;

export const EdgeCrossingCellSchema = z
  .object({
    r: z.number().int(),
    c: z.number().int(),
    orient: EdgeOrientationSchema,
  })
  .strict();
export type EdgeCrossingCell = z.infer<typeof EdgeCrossingCellSchema>;

export const MapEdgeSchema = z
  .object({
    u: z.string(),
    v: z.string(),
    engineType: EdgeEngineTypeSchema,
    directLand: z.boolean(),
    bridges: z.array(EdgeCrossingCellSchema),
    riverCrossings: z.array(EdgeCrossingCellSchema),
  })
  .strict();
export type MapEdge = z.infer<typeof MapEdgeSchema>;

export const Tier1HydroReportSchema = z
  .object({
    totalRiver: z.number().int(),
    reachedRiver: z.number().int(),
    inlandSea: z.number().int(),
    ok: z.boolean(),
  })
  .strict();
export type Tier1HydroReport = z.infer<typeof Tier1HydroReportSchema>;

export const Tier1ValidationReportSchema = z
  .object({
    pass: z.boolean(),
    edgeLand: z.number().int(),
    pinches: z.number().int(),
    pools: z.number().int(),
    hydro: Tier1HydroReportSchema,
  })
  .strict();
export type Tier1ValidationReport = z.infer<typeof Tier1ValidationReportSchema>;

export const Tier2ValidationReportSchema = z
  .object({
    pass: z.boolean(),
    count: z.number().int(),
    target: z.number().int(),
    minCells: z.number().int(),
    reach: z.number().int(),
  })
  .strict();
export type Tier2ValidationReport = z.infer<typeof Tier2ValidationReportSchema>;

export const Tier3ValidationReportSchema = z
  .object({
    pass: z.boolean(),
    score: z.number().int().min(0).max(100),
    grade: BalanceGradeSchema,
    capDegViolations: z.number().int(),
    enemySpread: z.number().int(),
    minSC2: z.number().int(),
    maxSC2: z.number().int(),
    minVoro: z.number().int(),
    isolatedByBridge: z.number().int(),
  })
  .strict();
export type Tier3ValidationReport = z.infer<typeof Tier3ValidationReportSchema>;

export const MapRulesSchema = z
  .object({
    crossbowWeights: z
      .object({
        directLand: z.literal(1),
        bridgeOnly: z.literal(2),
        riverOnly: z.literal(2),
        maxCost: z.literal(2),
      })
      .strict(),
    capitalSafetyRange: z.literal(2),
    neutralSCMinLandDist: z.literal(2),
  })
  .strict();
export type MapRules = z.infer<typeof MapRulesSchema>;

export const MapGridSchema = z
  .object({
    rows: z.number().int(),
    cols: z.number().int(),
    terrain: z.array(z.array(TerrainTileSchema)),
    provinceGrid: z.array(z.array(z.number().int())),
  })
  .strict();
export type MapGrid = z.infer<typeof MapGridSchema>;

export const MapSnapshotV25Schema = z
  .object({
    generatorVersion: z.literal("2.5.0"),
    seed: z.number().int(),
    preset: MapPresetCodeSchema,
    validated: z.boolean(),
    rules: MapRulesSchema,
    grid: MapGridSchema,
    provinces: z.array(MapProvinceSchema),
    factions: z.array(MapFactionInfoSchema),
    edges: z.array(MapEdgeSchema),
    validationReport: z
      .object({
        tier1: Tier1ValidationReportSchema,
        tier2: Tier2ValidationReportSchema,
        tier3: Tier3ValidationReportSchema,
      })
      .strict(),
  })
  .strict();
export type MapSnapshotV25 = z.infer<typeof MapSnapshotV25Schema>;

export const MapMetaSchema = z
  .object({
    mapSize: MapSizeSchema,
    mapSeed: z.number().int(),
    generatorVersion: z.string(),
  })
  .strict();
export type MapMeta = z.infer<typeof MapMetaSchema>;
