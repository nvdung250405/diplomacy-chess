import { z } from "zod";
import {
  ActionTypeSchema,
  ChatChannelTypeSchema,
  MatchStatusSchema,
  OrderResolutionStatusSchema,
  OrderValidationReasonCodeSchema,
  PhaseTypeSchema,
  PlayerStatusSchema,
  RelicTypeSchema,
  ViewerRoleSchema,
  WarlordIdSchema,
} from "./enums.js";
import { MapMetaSchema } from "./map.js";
import { MatchConfigSchema } from "./match-config.js";

/**
 * Authoritative order including faction owner. Used server-side, in rules-engine, and in responses.
 */
export const OrderSchema = z
  .object({
    warlordId: WarlordIdSchema,
    unitProvinceId: z.string(),
    actionType: ActionTypeSchema,
    targetProvinceId: z.string(),
    relic: RelicTypeSchema.nullable(),
    orderIndex: z.number().int().min(0),
  })
  .strict();
export type Order = z.infer<typeof OrderSchema>;

/**
 * Client-submitted order payload (BOPLA-safe: strictly forbids warlordId).
 * Server derives warlordId from JWT + match_players.
 */
export const OrderInputSchema = z
  .object({
    unitProvinceId: z.string(),
    actionType: ActionTypeSchema,
    targetProvinceId: z.string(),
    relic: RelicTypeSchema.nullable(),
    orderIndex: z.number().int().min(0),
  })
  .strict();
export type OrderInput = z.infer<typeof OrderInputSchema>;

export const OrderValidationResultSchema = z
  .object({
    valid: z.boolean(),
    unitProvinceId: z.string(),
    targetProvinceId: z.string(),
    reasonCode: OrderValidationReasonCodeSchema.nullable(),
  })
  .strict();
export type OrderValidationResult = z.infer<typeof OrderValidationResultSchema>;

export const UnitStateSchema = z
  .object({
    provinceId: z.string(),
    warlordId: WarlordIdSchema,
  })
  .strict();
export type UnitState = z.infer<typeof UnitStateSchema>;

export const CityOwnershipStateSchema = z
  .object({
    provinceId: z.string(),
    ownerWarlordId: WarlordIdSchema.nullable(),
    relicClaimed: z.boolean(),
    revealedRelic: RelicTypeSchema.nullable(),
  })
  .strict();
export type CityOwnershipState = z.infer<typeof CityOwnershipStateSchema>;

export const DynamicRelicDropPointSchema = z
  .object({
    provinceId: z.string(),
    spawnedRound: z.number().int(),
  })
  .strict();
export type DynamicRelicDropPoint = z.infer<typeof DynamicRelicDropPointSchema>;

export const FactionPublicSummarySchema = z
  .object({
    warlordId: WarlordIdSchema,
    displayName: z.string(),
    status: PlayerStatusSchema,
    cityCount: z.number().int(),
    unitCount: z.number().int(),
    consecutiveAfkRounds: z.number().int(),
    isAfkExcludedFromVote: z.boolean(),
    publicRelicBag: z.array(RelicTypeSchema).nullable(),
  })
  .strict();
export type FactionPublicSummary = z.infer<typeof FactionPublicSummarySchema>;

export const ChatChannelSummarySchema = z
  .object({
    channelId: z.string().uuid(),
    channelType: ChatChannelTypeSchema,
    memberWarlordIds: z.array(WarlordIdSchema),
    unreadCount: z.number().int(),
  })
  .strict();
export type ChatChannelSummary = z.infer<typeof ChatChannelSummarySchema>;

export const OrderResolutionOutcomeSchema = z
  .object({
    order: OrderSchema,
    status: OrderResolutionStatusSchema,
    cutBy: z.string().nullable(),
    movedTo: z.string().nullable(),
  })
  .strict();
export type OrderResolutionOutcome = z.infer<typeof OrderResolutionOutcomeSchema>;

export const CityOwnershipChangeSchema = z
  .object({
    provinceId: z.string(),
    previousOwner: WarlordIdSchema.nullable(),
    newOwner: WarlordIdSchema.nullable(),
  })
  .strict();
export type CityOwnershipChange = z.infer<typeof CityOwnershipChangeSchema>;

export const ClaimedRelicEventSchema = z
  .object({
    provinceId: z.string(),
    warlordId: WarlordIdSchema,
    relic: RelicTypeSchema.nullable(),
  })
  .strict();
export type ClaimedRelicEvent = z.infer<typeof ClaimedRelicEventSchema>;

export const RoundResolutionSchema = z
  .object({
    roundNumber: z.number().int(),
    orders: z.array(OrderSchema),
    outcomes: z.array(OrderResolutionOutcomeSchema),
    destroyedUnits: z.array(UnitStateSchema),
    cityOwnershipChanges: z.array(CityOwnershipChangeSchema),
    claimedCityRelics: z.array(ClaimedRelicEventSchema),
    pickedDynamicDrops: z.array(ClaimedRelicEventSchema),
    spawnedDynamicDrops: z.array(DynamicRelicDropPointSchema),
    eliminatedWarlords: z.array(WarlordIdSchema),
    stalemateCounterAfter: z.number().int(),
  })
  .strict();
export type RoundResolution = z.infer<typeof RoundResolutionSchema>;

export const LockProgressSchema = z
  .object({
    lockedCount: z.number().int(),
    activeCount: z.number().int(),
  })
  .strict();
export type LockProgress = z.infer<typeof LockProgressSchema>;

export const DrawVoteStatusSchema = z
  .object({
    activeProposal: z.boolean(),
    yesVotes: z.number().int(),
    requiredVotes: z.number().int(),
    myVote: z.boolean().nullable(),
  })
  .strict();
export type DrawVoteStatus = z.infer<typeof DrawVoteStatusSchema>;

export const PlayerScopedMatchStateSchema = z
  .object({
    matchId: z.string().uuid(),
    roomCode: z.string(),
    matchStatus: MatchStatusSchema,
    currentRound: z.number().int(),
    currentPhase: PhaseTypeSchema,
    phaseEndsAt: z.string().datetime().nullable(),
    serverTime: z.string().datetime(),
    config: MatchConfigSchema,
    mapMeta: MapMetaSchema,
    viewerRole: ViewerRoleSchema,
    myWarlordId: WarlordIdSchema.nullable(),
    myRelicBag: z.array(RelicTypeSchema),
    myOrders: z.array(OrderSchema),
    myOrdersLocked: z.boolean(),
    myPendingBuildDelta: z.number().int(),
    myPendingBuildProvinces: z.array(z.string()).default([]),
    lockProgress: LockProgressSchema,
    drawVoteStatus: DrawVoteStatusSchema,
    stalemateCounter: z.number().int(),
    units: z.array(UnitStateSchema),
    cities: z.array(CityOwnershipStateSchema),
    dynamicRelicDrops: z.array(DynamicRelicDropPointSchema),
    factions: z.array(FactionPublicSummarySchema),
    chatChannels: z.array(ChatChannelSummarySchema),
    lastRoundResolution: RoundResolutionSchema.nullable(),
  })
  .strict();
export type PlayerScopedMatchState = z.infer<typeof PlayerScopedMatchStateSchema>;
