import { z } from "zod";

export const WarlordIdSchema = z.enum([
  "DINH_BO_LINH",
  "PHAM_BACH_HO",
  "DO_CANH_THAC",
  "KIEU_CONG_HAN",
  "NGO_XUONG_XI",
  "TRAN_LAM",
  "LY_KHUE",
  "NGUYEN_SIEU",
  "NGUYEN_THU_TIEP",
  "NGUYEN_KHOAN",
  "KIEU_THUAN",
  "LA_DUONG",
]);
export type WarlordId = z.infer<typeof WarlordIdSchema>;

export const MapSizeSchema = z.union([z.literal(5), z.literal(7), z.literal(12)]);
export type MapSize = z.infer<typeof MapSizeSchema>;

export const MapPresetCodeSchema = z.enum(["small_5", "medium_7", "full_12"]);
export type MapPresetCode = z.infer<typeof MapPresetCodeSchema>;

export const RelicTypeSchema = z.enum(["IRON_HORSE", "MAGIC_CROSSBOW", "CO_LOA_SEAL"]);
export type RelicType = z.infer<typeof RelicTypeSchema>;

export const ActionTypeSchema = z.enum(["ATTACK", "DEFEND"]);
export type ActionType = z.infer<typeof ActionTypeSchema>;

export const MatchStatusSchema = z.enum(["ACTIVE", "FINISHED", "ABORTED"]);
export type MatchStatus = z.infer<typeof MatchStatusSchema>;

export const PhaseTypeSchema = z.enum([
  "PHASE_1_ACTION",
  "PHASE_2_RESOLVE",
  "PHASE_2_BUILD_DISBAND",
]);
export type PhaseType = z.infer<typeof PhaseTypeSchema>;

export const PresetIdSchema = z.enum(["STANDARD", "BLITZ", "GRAND_12", "CLASSIC"]);
export type PresetId = z.infer<typeof PresetIdSchema>;

export const RoomStatusSchema = z.enum(["OPEN", "IN_GAME", "CLOSED"]);
export type RoomStatus = z.infer<typeof RoomStatusSchema>;

export const PlayerStatusSchema = z.enum(["ALIVE", "ELIMINATED", "SURRENDERED"]);
export type PlayerStatus = z.infer<typeof PlayerStatusSchema>;

export const ErrorCodeSchema = z.enum([
  "ERR_VALIDATION",
  "ERR_UNAUTHORIZED",
  "ERR_FORBIDDEN",
  "ERR_NOT_FOUND",
  "ERR_CONFLICT",
  "ERR_RATE_LIMITED",
  "ERR_NOT_HOST",
  "ERR_ROOM_FULL",
  "ERR_ROOM_NOT_OPEN",
  "ERR_MATCH_NOT_FINISHED",
  "ERR_ROUND_NOT_RESOLVED",
  "ERR_INVALID_CONFIG",
  "ERR_INTERNAL",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const TerrainTileSchema = z.enum(["LAND", "RIVER", "BRIDGE", "SEA", "MOUNTAIN"]);
export type TerrainTile = z.infer<typeof TerrainTileSchema>;

export const ProvinceScTypeSchema = z.enum(["none", "capital", "home", "neutral"]);
export type ProvinceScType = z.infer<typeof ProvinceScTypeSchema>;

export const EdgeOrientationSchema = z.enum(["horizontal", "vertical"]);
export type EdgeOrientation = z.infer<typeof EdgeOrientationSchema>;

export const EdgeEngineTypeSchema = z.enum(["land", "river"]);
export type EdgeEngineType = z.infer<typeof EdgeEngineTypeSchema>;

export const BalanceGradeSchema = z.enum(["S", "A", "B", "C"]);
export type BalanceGrade = z.infer<typeof BalanceGradeSchema>;

export const OrderValidationReasonCodeSchema = z.enum([
  "OK",
  "NO_UNIT_AT_ORIGIN",
  "NOT_OWNER",
  "INVALID_RELIC_PAIR",
  "RELIC_NOT_OWNED",
  "OUT_OF_RANGE",
  "BLOCKED_BUFFER",
  "SELF_CROSSBOW_FORBIDDEN",
]);
export type OrderValidationReasonCode = z.infer<typeof OrderValidationReasonCodeSchema>;

export const OrderResolutionStatusSchema = z.enum([
  "SUCCEEDED",
  "BOUNCED_EDGE",
  "BOUNCED_TILE",
  "CUT",
  "DESTROYED",
  "BLOCKED_DOMINO",
  "INVALID_FALLBACK",
]);
export type OrderResolutionStatus = z.infer<typeof OrderResolutionStatusSchema>;

export const FinishReasonSchema = z.enum([
  "WIN_THRESHOLD",
  "LAST_SURVIVOR",
  "ROUND_LIMIT",
  "VOTE_DRAW",
  "STALEMATE_AUTO_DRAW",
]);
export type FinishReason = z.infer<typeof FinishReasonSchema>;

export const EmptySlotsModeSchema = z.enum(["NEUTRAL_CITIES", "BOT_AI"]);
export type EmptySlotsMode = z.infer<typeof EmptySlotsModeSchema>;

export const Phase1DurationSchema = z.enum(["90S", "3M", "5M", "10M", "15M", "UNLIMITED"]);
export type Phase1Duration = z.infer<typeof Phase1DurationSchema>;

export const Phase2DurationSchema = z.enum(["20S", "30S", "45S", "60S"]);
export type Phase2Duration = z.infer<typeof Phase2DurationSchema>;

export const RoundLimitSchema = z.union([z.literal(20), z.literal(30), z.literal(40), z.null()]);
export type RoundLimit = z.infer<typeof RoundLimitSchema>;

export const WinConditionSchema = z.enum([
  "MAJORITY_50_PLUS_1",
  "SIXTY_PERCENT",
  "CUSTOM",
  "ELIMINATION",
]);
export type WinCondition = z.infer<typeof WinConditionSchema>;

export const SpawnModeSchema = z.enum(["HOME_CITIES_ONLY", "ALL_EMPTY_CITIES"]);
export type SpawnMode = z.infer<typeof SpawnModeSchema>;

export const ArmyModeSchema = z.enum(["CLASSIC_CITY_LINKED", "ELITE_CAP"]);
export type ArmyMode = z.infer<typeof ArmyModeSchema>;

export const RelicModeSchema = z.enum(["FULL", "CITY_ONLY", "OFF"]);
export type RelicMode = z.infer<typeof RelicModeSchema>;

export const DynamicRelicCadenceSchema = z.enum(["EVERY_2_ROUNDS", "EVERY_ROUND", "OFF"]);
export type DynamicRelicCadence = z.infer<typeof DynamicRelicCadenceSchema>;

export const RelicBagVisibilitySchema = z.enum(["HIDDEN", "PUBLIC"]);
export type RelicBagVisibility = z.infer<typeof RelicBagVisibilitySchema>;

export const PrivateChatModeSchema = z.enum(["GROUP_2_3", "ONE_ON_ONE_ONLY", "OFF"]);
export type PrivateChatMode = z.infer<typeof PrivateChatModeSchema>;

export const ViewerRoleSchema = z.enum(["PLAYER", "SPECTATOR"]);
export type ViewerRole = z.infer<typeof ViewerRoleSchema>;

export const ChatChannelTypeSchema = z.enum(["PUBLIC", "PRIVATE", "SPECTATOR"]);
export type ChatChannelType = z.infer<typeof ChatChannelTypeSchema>;
