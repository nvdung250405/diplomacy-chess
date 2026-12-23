import type {
  ErrorCode,
  FinishReason,
  MapMeta,
  MapSize,
  MapSizeSpec,
  MatchConfig,
  MatchConfigPatch,
  OrderInput,
  PhaseType,
  PlayerScopedMatchState,
  PlayerStatus,
  PresetDefinition,
  PresetId,
  RoomStatus,
  RoundResolution,
  WarlordId,
} from "@diplomacy-chess/game-core";

export interface UserProfile {
  readonly id: string;
  readonly email: string | null;
  readonly username: string;
  readonly isGuest: boolean;
  readonly createdAt: string;
}

export interface AuthResponse {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresInSeconds: number;
  readonly user: UserProfile;
}

export interface MapPresetsResponse {
  readonly mapSizes: readonly MapSizeSpec[];
  readonly presets: readonly PresetDefinition[];
}

export interface RoomMember {
  readonly userId: string;
  readonly username: string;
  readonly isGuest: boolean;
  readonly isHost: boolean;
  readonly isReady: boolean;
  readonly joinedAt: string;
}

export interface RoomSummary {
  readonly roomCode: string;
  readonly status: RoomStatus;
  readonly hostUsername: string;
  readonly mapSize: MapSize;
  readonly memberCount: number;
  readonly maxPlayers: number;
  readonly isPublic: boolean;
  readonly createdAt: string;
}

export interface RoomListResponse {
  readonly items: readonly RoomSummary[];
  readonly nextPageToken: string | null;
}

export interface RoomDetail {
  readonly roomCode: string;
  readonly status: RoomStatus;
  readonly hostUserId: string;
  readonly isPublic: boolean;
  readonly mapSeed: number;
  readonly config: MatchConfig;
  readonly members: readonly RoomMember[];
  readonly warningLowPlayers: boolean;
  readonly matchId: string | null;
  readonly createdAt: string;
}

export interface CreateRoomBody {
  readonly preset?: PresetId;
  readonly seed?: number;
  readonly isPublic?: boolean;
  readonly config?: MatchConfigPatch;
}

export interface UpdateRoomConfigBody {
  readonly preset?: PresetId;
  readonly seed?: number;
  readonly config?: MatchConfigPatch;
}

export interface LeaveRoomResponse {
  readonly left: boolean;
  readonly roomClosed: boolean;
}

export interface StartMatchResponse {
  readonly matchId: string;
  readonly roomCode: string;
}

export interface ApiErrorBody {
  readonly code: ErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
  readonly requestId: string;
}

// Socket.IO payloads (docs/architecture.md section 4)
export interface RoomStateSocketPayload {
  readonly roomCode: string;
  readonly status: RoomStatus;
  readonly hostUserId: string;
  readonly config: MatchConfig;
  readonly members: readonly RoomMember[];
  readonly mapPreviewMeta: MapMeta;
  readonly warningLowPlayers: boolean;
}

export interface RoomConfigUpdatedSocketPayload {
  readonly roomCode: string;
  readonly config: MatchConfig;
  readonly mapPreviewMeta: MapMeta;
  readonly warningLowPlayers: boolean;
}

export interface RoomStartedSocketPayload {
  readonly roomCode: string;
  readonly matchId: string;
}

export interface OrderLockProgressSocketPayload {
  readonly round: number;
  readonly lockedCount: number;
  readonly activeCount: number;
}

export interface PhaseChangedSocketPayload {
  readonly matchId: string;
  readonly round: number;
  readonly phase: PhaseType;
  readonly phaseEndsAt: string | null;
  readonly serverTime: string;
  readonly state: PlayerScopedMatchState;
}

export interface PhaseResolvedSocketPayload {
  readonly matchId: string;
  readonly round: number;
  readonly resolution: RoundResolution;
}

export interface FinalStanding {
  readonly warlordId: WarlordId;
  readonly displayName: string;
  readonly cityCount: number;
  readonly unitCount: number;
  readonly status: PlayerStatus;
}

export interface RevealedIdentity {
  readonly warlordId: WarlordId;
  readonly userId: string;
  readonly username: string;
}

export interface MatchFinishedSocketPayload {
  readonly matchId: string;
  readonly reason: FinishReason;
  readonly winnerWarlordIds: readonly WarlordId[];
  readonly finalStandings: readonly FinalStanding[];
  readonly revealedIdentities: readonly RevealedIdentity[];
}

export interface SocketErrorPayload {
  readonly code: string;
  readonly message: string;
  readonly requestId?: string;
}

export interface SaveDraftOrdersSocketPayload {
  readonly matchId: string;
  readonly round: number;
  readonly orders: readonly OrderInput[];
}

// Replay & Match History (docs/openapi.yaml)
export interface RoundSummaryItem {
  readonly roundNumber: number;
  readonly destroyedCount: number;
  readonly ownershipChangeCount: number;
  readonly stalemateCounterAfter: number;
}

export interface RoundSummaryListResponse {
  readonly matchId: string;
  readonly rounds: readonly RoundSummaryItem[];
}

export interface ReplayBoardState {
  readonly units: readonly import("@diplomacy-chess/game-core").UnitState[];
  readonly cities: readonly import("@diplomacy-chess/game-core").CityOwnershipState[];
  readonly dynamicRelicDrops: readonly import("@diplomacy-chess/game-core").DynamicRelicDropPoint[];
}

export interface ReplayRoundState {
  readonly roundNumber: number;
  readonly startState: ReplayBoardState;
  readonly endState: ReplayBoardState;
}

export interface FullMatchReplay {
  readonly matchId: string;
  readonly mapSeed: number;
  readonly rngSeed: number;
  readonly config: MatchConfig;
  readonly mapSnapshot: import("@diplomacy-chess/game-core").MapSnapshotV25;
  readonly finishReason: FinishReason;
  readonly winnerWarlordIds: readonly WarlordId[];
  readonly revealedIdentities: readonly RevealedIdentity[];
  readonly rounds: readonly RoundResolution[];
  readonly roundStates?: readonly ReplayRoundState[];
}

export interface UserMatchHistoryItem {
  readonly matchId: string;
  readonly mapSize: MapSize;
  readonly myWarlordId: WarlordId;
  readonly status: import("@diplomacy-chess/game-core").MatchStatus;
  readonly totalRounds: number;
  readonly isWinner: boolean;
  readonly createdAt: string;
  readonly finishedAt: string | null;
}

export interface UserMatchHistoryResponse {
  readonly items: readonly UserMatchHistoryItem[];
  readonly page: number;
  readonly limit: number;
  readonly total: number;
}

// Moderation Reports (docs/openapi.yaml)
export type ModerationReportReason =
  | "HARASSMENT"
  | "HATE_SPEECH"
  | "SPAM"
  | "CHEATING_COLLUSION"
  | "OTHER";

export interface ModerationReportRequest {
  readonly targetWarlordId?: WarlordId | null;
  readonly channelId?: string | null;
  readonly messageId?: string | null;
  readonly roundNumber: number;
  readonly reason: ModerationReportReason;
  readonly details?: string;
}

export interface ModerationReportResponse {
  readonly reportId: string;
  readonly status: "PENDING" | "REVIEWED" | "RESOLVED";
  readonly createdAt: string;
}

// Diplomacy Chat (apps/server/src/modules/diplomacy-chat/socket.ts)
export interface ChatMessageView {
  readonly matchId: string;
  readonly channelId: string;
  readonly messageId: string;
  readonly senderWarlordId: WarlordId | null;
  readonly senderDisplayName: string;
  readonly content: string;
  readonly mentionedProvinceIds: readonly string[];
  readonly round: number;
  readonly createdAt: string;
}

export interface ChatHistoryResultPayload {
  readonly channelId: string;
  readonly messages: readonly ChatMessageView[];
}
