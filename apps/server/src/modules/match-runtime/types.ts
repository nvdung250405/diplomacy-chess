import type {
  CityOwnershipState,
  DynamicRelicDropPoint,
  FinishReason,
  MapSize,
  MapSnapshotV25,
  MatchConfig,
  MatchStatus,
  Order,
  PhaseType,
  PlayerStatus,
  RelicType,
  RoundResolution,
  UnitState,
  WarlordId,
} from "@diplomacy-chess/game-core";

export type MatchSocketErrorCode =
  | "ERR_UNAUTHORIZED"
  | "ERR_NOT_FOUND"
  | "ERR_NOT_HOST"
  | "ERR_PHASE_LOCKED"
  | "ERR_INVALID_ORDER"
  | "ERR_INVALID_BUILD"
  | "ERR_CHANNEL_LIMIT"
  | "ERR_CHAT_DISABLED"
  | "ERR_FORBIDDEN_SPECTATOR"
  | "ERR_FORCE_ADVANCE_NOT_ALLOWED"
  | "ERR_FORBIDDEN"
  | "ERR_RATE_LIMITED"
  | "ERR_INTERNAL";

export interface MatchPlayerRuntime {
  readonly userId: string;
  readonly username: string;
  readonly warlordId: WarlordId;
  status: PlayerStatus;
  relicBag: RelicType[];
  consecutiveAfkRounds: number;
  readonly isHost: boolean;
}

export interface PersistedMatchPlayerRecord {
  readonly userId: string;
  readonly username: string;
  readonly warlordId: WarlordId;
  readonly status: PlayerStatus;
  readonly relicBag: readonly RelicType[];
  readonly consecutiveAfkRounds: number;
  readonly isHost: boolean;
}

export interface SerializedMatchState {
  readonly units: readonly UnitState[];
  readonly cities: readonly CityOwnershipState[];
  readonly dynamicRelicDrops: readonly DynamicRelicDropPoint[];
  readonly eliminatedWarlords: readonly WarlordId[];
  readonly stalemateCounter: number;
  readonly presetCityRelics?: Readonly<Record<string, RelicType>>;
  readonly lastRoundResolution: RoundResolution | null;
}

export interface PersistedMatchRecord {
  readonly id: string;
  readonly roomId: string;
  readonly roomCode: string;
  readonly status: MatchStatus;
  readonly currentRound: number;
  readonly currentPhase: PhaseType;
  readonly phaseEndsAt: Date | null;
  readonly mapSize: MapSize;
  readonly mapSeed: number;
  readonly rngSeed: number;
  readonly config: MatchConfig;
  readonly mapSnapshot: MapSnapshotV25;
  readonly stalemateCounter: number;
  readonly winnerWarlordIds: readonly WarlordId[];
  readonly finishReason: FinishReason | null;
  readonly finishedAt: Date | null;
  readonly createdAt?: Date;
  readonly players: readonly PersistedMatchPlayerRecord[];
}

export interface PersistedRoundSnapshotRecord {
  readonly roundNumber: number;
  readonly startState: SerializedMatchState;
  readonly resolution: RoundResolution;
  readonly endState: SerializedMatchState;
  readonly createdAt: Date;
}

export interface UserMatchHistoryItem {
  readonly matchId: string;
  readonly mapSize: MapSize;
  readonly myWarlordId: WarlordId;
  readonly status: MatchStatus;
  readonly totalRounds: number;
  readonly isWinner: boolean;
  readonly createdAt: string;
  readonly finishedAt: string | null;
}

export interface PersistedLockedOrderRecord {
  readonly roundNumber: number;
  readonly warlordId: WarlordId;
  readonly orders: readonly Order[];
  readonly buildProvinces?: readonly string[];
  readonly lockedAt: Date | null;
  readonly wasAfk: boolean;
}

export interface PersistedMatchRecoveryBundle {
  readonly match: PersistedMatchRecord;
  readonly latestSnapshot: {
    readonly roundNumber: number;
    readonly endState: SerializedMatchState;
    readonly resolution: RoundResolution | null;
  } | null;
  readonly lockedOrdersForCurrentRound: readonly PersistedLockedOrderRecord[];
}

export interface StartedMatchContext {
  readonly matchId: string;
  readonly roomCode: string;
  readonly mapSize: MapSize;
  readonly mapSeed: number;
  readonly rngSeed: number;
  readonly config: MatchConfig;
  readonly mapSnapshot: MapSnapshotV25;
  readonly phaseEndsAt: Date | null;
  readonly players: readonly {
    readonly userId: string;
    readonly username: string;
    readonly warlordId: WarlordId;
    readonly isHost: boolean;
  }[];
}

export interface FinalStandingItem {
  readonly warlordId: WarlordId;
  readonly displayName: string;
  readonly cityCount: number;
  readonly unitCount: number;
  readonly status: PlayerStatus;
}

export interface RevealedIdentityItem {
  readonly warlordId: WarlordId;
  readonly userId: string;
  readonly username: string;
}

export interface MatchFinishedEventPayload {
  readonly matchId: string;
  readonly reason: FinishReason;
  readonly winnerWarlordIds: readonly WarlordId[];
  readonly finalStandings: readonly FinalStandingItem[];
  readonly revealedIdentities: readonly RevealedIdentityItem[];
}

export interface FullMatchRuntimeState {
  readonly matchId: string;
  readonly roomCode: string;
  status: MatchStatus;
  currentRound: number;
  currentPhase: PhaseType;
  phaseEndsAt: Date | null;
  readonly mapSize: MapSize;
  readonly mapSeed: number;
  readonly rngSeed: number;
  readonly config: MatchConfig;
  readonly mapSnapshot: MapSnapshotV25;
  units: UnitState[];
  cities: CityOwnershipState[];
  dynamicRelicDrops: DynamicRelicDropPoint[];
  eliminatedWarlords: WarlordId[];
  stalemateCounter: number;
  presetCityRelics: Record<string, RelicType>;
  readonly players: MatchPlayerRuntime[];
  readonly draftOrdersByWarlord: Map<WarlordId, Order[]>;
  readonly lockedWarlords: Set<WarlordId>;
  readonly savedInRoundWarlords: Set<WarlordId>;
  readonly drawVotes: Map<WarlordId, boolean>;
  readonly buildSubmissions: Map<WarlordId, string[]>;
  lastRoundResolution: RoundResolution | null;
  winnerWarlordIds: WarlordId[];
  finishReason: FinishReason | null;
  finishedAt: Date | null;
  resolving: boolean;
}
