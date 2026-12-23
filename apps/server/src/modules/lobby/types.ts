import type {
  MapMeta,
  MapSize,
  MapSizeSpec,
  MapSnapshotV25,
  MatchConfig,
  MatchStatus,
  PhaseType,
  PresetDefinition,
  PresetId,
  RoomStatus,
  WarlordId,
} from "@diplomacy-chess/game-core";

export interface RoomRecord {
  readonly id: string;
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly status: RoomStatus;
  readonly isPublic: boolean;
  readonly preset: PresetId;
  readonly mapSeed: number;
  readonly config: MatchConfig;
  readonly matchId: string | null;
  readonly createdAt: Date;
}

export interface RoomMemberRecord {
  readonly id: string;
  readonly roomId: string;
  readonly userId: string;
  readonly username: string;
  readonly isGuest: boolean;
  readonly isReady: boolean;
  readonly preferredWarlordId: WarlordId | null;
  readonly joinedAt: Date;
}

export interface RoomWithMembers {
  readonly room: RoomRecord;
  readonly members: readonly RoomMemberRecord[];
}

export interface RoomCursor {
  readonly createdAt: string;
  readonly roomCode: string;
}

export interface RoomListFilter {
  readonly status?: RoomStatus;
  readonly mapSize?: MapSize;
  readonly cursor: RoomCursor | null;
  readonly limit: number;
}

export interface RoomListRepoResult {
  readonly rooms: readonly RoomWithMembers[];
  readonly hasMore: boolean;
}

export interface CreateRoomRepoInput {
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly isPublic: boolean;
  readonly preset: PresetId;
  readonly mapSeed: number;
  readonly config: MatchConfig;
}

export interface UpdateRoomConfigRepoInput {
  readonly roomId: string;
  readonly preset: PresetId;
  readonly mapSeed: number;
  readonly config: MatchConfig;
}

export interface StartMatchPlayerRepoInput {
  readonly userId: string;
  readonly warlordId: WarlordId;
  readonly isHost: boolean;
}

export interface StartMatchRepoInput {
  readonly roomId: string;
  readonly status: MatchStatus;
  readonly currentRound: number;
  readonly currentPhase: PhaseType;
  readonly phaseEndsAt: Date | null;
  readonly mapSize: MapSize;
  readonly mapSeed: number;
  readonly rngSeed: number;
  readonly config: MatchConfig;
  readonly mapSnapshot: MapSnapshotV25;
  readonly players: readonly StartMatchPlayerRepoInput[];
}

export interface CreatedMatchSummary {
  readonly matchId: string;
  readonly roomCode: string;
}

export interface LobbyRepository {
  findRoomByCode(roomCode: string): Promise<RoomWithMembers | null>;
  listPublicRooms(filter: RoomListFilter): Promise<RoomListRepoResult>;
  listOpenRooms(): Promise<readonly RoomWithMembers[]>;
  listOpenRoomsByUser(userId: string): Promise<readonly RoomWithMembers[]>;
  closeRoomIfOpen(roomId: string): Promise<RoomWithMembers | null>;
  createRoomWithHost(input: CreateRoomRepoInput): Promise<RoomWithMembers>;
  updateRoomConfig(input: UpdateRoomConfigRepoInput): Promise<RoomWithMembers | null>;
  addRoomMember(roomId: string, userId: string): Promise<RoomWithMembers | null>;
  removeRoomMember(
    roomId: string,
    userId: string,
    nextHostUserId: string | null,
    nextStatus: RoomStatus,
  ): Promise<RoomWithMembers | null>;
  startMatchFromRoom(input: StartMatchRepoInput): Promise<CreatedMatchSummary>;
}

export interface RoomMemberDto {
  readonly userId: string;
  readonly username: string;
  readonly isGuest: boolean;
  readonly isHost: boolean;
  readonly isReady: boolean;
  readonly joinedAt: string;
}

export interface RoomSummaryDto {
  readonly roomCode: string;
  readonly status: RoomStatus;
  readonly hostUsername: string;
  readonly mapSize: MapSize;
  readonly memberCount: number;
  readonly maxPlayers: number;
  readonly isPublic: boolean;
  readonly createdAt: string;
}

export interface RoomListResponseDto {
  readonly items: readonly RoomSummaryDto[];
  readonly nextPageToken: string | null;
}

export interface RoomDetailDto {
  readonly roomCode: string;
  readonly status: RoomStatus;
  readonly hostUserId: string;
  readonly isPublic: boolean;
  readonly mapSeed: number;
  readonly config: MatchConfig;
  readonly members: readonly RoomMemberDto[];
  readonly warningLowPlayers: boolean;
  readonly matchId: string | null;
  readonly createdAt: string;
}

export interface LeaveRoomResponseDto {
  readonly left: boolean;
  readonly roomClosed: boolean;
}

export interface MapPresetsResponseDto {
  readonly mapSizes: readonly MapSizeSpec[];
  readonly presets: readonly PresetDefinition[];
}

export interface RoomStateEventPayload {
  readonly roomCode: string;
  readonly status: RoomStatus;
  readonly hostUserId: string;
  readonly config: MatchConfig;
  readonly members: readonly RoomMemberDto[];
  readonly mapPreviewMeta: MapMeta;
  readonly warningLowPlayers: boolean;
}

export interface RoomConfigUpdatedEventPayload {
  readonly roomCode: string;
  readonly config: MatchConfig;
  readonly mapPreviewMeta: MapMeta;
  readonly warningLowPlayers: boolean;
}

export interface RoomStartedEventPayload {
  readonly roomCode: string;
  readonly matchId: string;
}

export interface LobbyEventBroadcaster {
  emitRoomState(roomCode: string, payload: RoomStateEventPayload): void;
  emitRoomConfigUpdated(roomCode: string, payload: RoomConfigUpdatedEventPayload): void;
  emitRoomStarted(roomCode: string, payload: RoomStartedEventPayload): void;
}
