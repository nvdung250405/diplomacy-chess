import { z } from "zod";
import { MAP_SIZE_SPECS } from "./constants.js";
import {
  ArmyModeSchema,
  DynamicRelicCadenceSchema,
  EmptySlotsModeSchema,
  MapPresetCodeSchema,
  MapSizeSchema,
  Phase1DurationSchema,
  Phase2DurationSchema,
  PresetIdSchema,
  PrivateChatModeSchema,
  RelicBagVisibilitySchema,
  RelicModeSchema,
  RoundLimitSchema,
  SpawnModeSchema,
  WinConditionSchema,
  type PresetId,
} from "./enums.js";

export const MatchConfigBaseSchema = z
  .object({
    mapSize: MapSizeSchema,
    emptySlotsMode: EmptySlotsModeSchema,
    anonymous: z.boolean(),
    antiAfkEnabled: z.boolean(),
    afkExcludeDenominatorRounds: z.number().int().min(2),
    afkAutoSurrenderRounds: z.number().int().min(2),
    spectatorChatWithAlive: z.boolean(),
    phase1Duration: Phase1DurationSchema,
    phase2Duration: Phase2DurationSchema,
    roundLimit: RoundLimitSchema,
    winCondition: WinConditionSchema,
    customWinThreshold: z.number().int().min(4).max(52).nullable(),
    antiStalemateEnabled: z.boolean(),
    spawnMode: SpawnModeSchema,
    armyMode: ArmyModeSchema.default("CLASSIC_CITY_LINKED"),
    eliteUnitCap: z.union([z.literal(3), z.literal(4), z.literal(5)]).default(4),
    relicMode: RelicModeSchema,
    dynamicRelicCadence: DynamicRelicCadenceSchema,
    maxActiveRelicDrops: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    relicBagCapacity: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    relicBagVisibility: RelicBagVisibilitySchema,
    capitalIntrinsicDefense: z.boolean(),
    revealCityRelics: z.boolean(),
    privateChatMode: PrivateChatModeSchema,
    publicChatEnabled: z.boolean(),
  })
  .strict();

export const MatchConfigSchema = MatchConfigBaseSchema.superRefine((cfg, ctx) => {
  const maxSC = MAP_SIZE_SPECS[cfg.mapSize].totalSC;

  if (cfg.winCondition === "CUSTOM") {
    if (cfg.customWinThreshold === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customWinThreshold"],
        message: "customWinThreshold is required when winCondition is CUSTOM.",
      });
    } else if (cfg.customWinThreshold < 4 || cfg.customWinThreshold > maxSC) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customWinThreshold"],
        message: `customWinThreshold must be between 4 and ${maxSC} for map size ${cfg.mapSize}.`,
      });
    }
  }

  if (cfg.afkAutoSurrenderRounds < cfg.afkExcludeDenominatorRounds) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["afkAutoSurrenderRounds"],
      message: "afkAutoSurrenderRounds must be >= afkExcludeDenominatorRounds.",
    });
  }
});

export type MatchConfig = z.infer<typeof MatchConfigSchema>;

export const MatchConfigPatchSchema = MatchConfigBaseSchema.partial().strict();
export type MatchConfigPatch = z.infer<typeof MatchConfigPatchSchema>;

export const MapSizeSpecSchema = z
  .object({
    mapSize: MapSizeSchema,
    presetCode: MapPresetCodeSchema,
    label: z.string(),
    players: z.number().int(),
    recommendedPlayersMin: z.number().int(),
    recommendedPlayersMax: z.number().int(),
    totalProvinces: z.number().int(),
    totalSC: z.number().int(),
    neutralSC: z.number().int(),
    winMajority: z.number().int(),
    winSixtyPercent: z.number().int(),
    defaultSeed: z.number().int(),
  })
  .strict();
export type MapSizeSpec = z.infer<typeof MapSizeSpecSchema>;

export const PresetDefinitionSchema = z
  .object({
    id: PresetIdSchema,
    name: z.string(),
    description: z.string(),
    config: MatchConfigSchema,
  })
  .strict();
export type PresetDefinition = z.infer<typeof PresetDefinitionSchema>;

const BASE_STANDARD_CONFIG: MatchConfig = {
  mapSize: 7,
  emptySlotsMode: "NEUTRAL_CITIES",
  anonymous: true,
  antiAfkEnabled: true,
  afkExcludeDenominatorRounds: 2,
  afkAutoSurrenderRounds: 4,
  spectatorChatWithAlive: false,
  phase1Duration: "3M",
  phase2Duration: "30S",
  roundLimit: null,
  winCondition: "MAJORITY_50_PLUS_1",
  customWinThreshold: null,
  antiStalemateEnabled: true,
  spawnMode: "HOME_CITIES_ONLY",
  armyMode: "ELITE_CAP",
  eliteUnitCap: 4,
  relicMode: "FULL",
  dynamicRelicCadence: "EVERY_2_ROUNDS",
  maxActiveRelicDrops: 3,
  relicBagCapacity: 2,
  relicBagVisibility: "HIDDEN",
  capitalIntrinsicDefense: true,
  revealCityRelics: false,
  privateChatMode: "GROUP_2_3",
  publicChatEnabled: true,
};

export const PRESET_DEFINITIONS: Readonly<Record<PresetId, PresetDefinition>> = {
  STANDARD: {
    id: "STANDARD",
    name: "Chuẩn Cờ Ngoại Giao",
    description:
      "Bản đồ Vừa (7) • Pha 1 3p / Pha 2 30s • Tinh binh (tối đa 4 quân) • Sinh quân tại 3 Thành thị quê nhà • Bảo vật Đầy đủ (rơi mỗi 2 vòng) • Ẩn danh • Thắng quá bán (17).",
    config: BASE_STANDARD_CONFIG,
  },
  BLITZ: {
    id: "BLITZ",
    name: "Đánh nhanh",
    description:
      "Bản đồ Nhỏ (5) • Pha 1 90s / Pha 2 20s • Tinh binh (tối đa 4 quân) • Sinh quân tại mọi Thành thị trống • Bảo vật Đầy đủ • Thắng quá bán (13).",
    config: {
      ...BASE_STANDARD_CONFIG,
      mapSize: 5,
      phase1Duration: "90S",
      phase2Duration: "20S",
      spawnMode: "ALL_EMPTY_CITIES",
    },
  },
  GRAND_12: {
    id: "GRAND_12",
    name: "Đại chiến 12 Sứ Quân",
    description:
      "Bản đồ Đầy đủ (12) • Pha 1 5p / Pha 2 45s • Tinh binh (tối đa 4 quân) • Sinh quân tại 3 Thành thị quê nhà • Rơi đồ mỗi vòng • Thắng quá bán (27).",
    config: {
      ...BASE_STANDARD_CONFIG,
      mapSize: 12,
      phase1Duration: "5M",
      phase2Duration: "45S",
      dynamicRelicCadence: "EVERY_ROUND",
    },
  },
  CLASSIC: {
    id: "CLASSIC",
    name: "Cổ điển (Thuần cờ)",
    description:
      "Quân số theo số Thành • Tắt Bảo vật • Tắt Thủ đô +1 • Sinh quân tại 3 Thành thị quê nhà • Giữ nguyên 2 hành động lõi Tiến công – Phòng thủ.",
    config: {
      ...BASE_STANDARD_CONFIG,
      armyMode: "CLASSIC_CITY_LINKED",
      relicMode: "OFF",
      dynamicRelicCadence: "OFF",
      capitalIntrinsicDefense: false,
    },
  },
} as const;

export function resolveMatchConfig(
  preset: PresetId = "STANDARD",
  patch?: MatchConfigPatch,
): MatchConfig {
  const base = PRESET_DEFINITIONS[preset].config;
  const parsedPatch = patch ? MatchConfigPatchSchema.parse(patch) : undefined;
  const merged = parsedPatch ? { ...base, ...parsedPatch } : { ...base };
  return MatchConfigSchema.parse(merged);
}

/**
 * Checks whether AFK auto-surrender is effectively active for a given MatchConfig.
 * Per GDD v7.6 section 9, UNLIMITED phase 1 duration forcibly disables auto-surrender.
 */
export function isAfkAutoSurrenderEffective(config: MatchConfig): boolean {
  return config.antiAfkEnabled && config.phase1Duration !== "UNLIMITED";
}
