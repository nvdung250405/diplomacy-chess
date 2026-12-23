import { randomBytes, randomInt } from "node:crypto";
import {
  GENERATOR_VERSION,
  MAP_SIZE_SPECS,
  MatchConfigSchema,
  PRESET_DEFINITIONS,
  resolveMatchConfig,
  type MapMeta,
  type MapSize,
  type MapSizeSpec,
  type MapSnapshotV25,
  type MatchConfig,
  type MatchConfigPatch,
  type Phase1Duration,
  type PresetId,
  type RoomStatus,
} from "@diplomacy-chess/game-core";
import { ZodError } from "zod";
import { AppError, zodErrorToAppError } from "../../shared/errors.js";
import type { AuthenticatedUser } from "../auth/types.js";
import type { StartedMatchContext } from "../match-runtime/types.js";
import { decodeRoomCursor, encodeRoomCursor } from "./cursor.js";
import { MapPreviewCache } from "./map-cache.js";
import type {
  CreatedMatchSummary,
  LeaveRoomResponseDto,
  LobbyEventBroadcaster,
  LobbyRepository,
  MapPresetsResponseDto,
  RoomDetailDto,
  RoomListResponseDto,
  RoomMemberDto,
  RoomStateEventPayload,
  RoomSummaryDto,
  RoomWithMembers,
} from "./types.js";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const PHASE_1_DURATION_SECONDS: Readonly<Record<Exclude<Phase1Duration, "UNLIMITED">, number>> = {
  "90S": 90,
  "3M": 180,
  "5M": 300,
  "10M": 600,
  "15M": 900,
};

function computePhase1EndsAt(duration: Phase1Duration, nowMs: number): Date | null {
  if (duration === "UNLIMITED") return null;
  return new Date(nowMs + PHASE_1_DURATION_SECONDS[duration] * 1000);
}

function generateRoomCode(length: number = 6): string {
  const bytes = randomBytes(length);
  let code = "";
  for (let i = 0; i < length; i += 1) {
    const byte = bytes[i] ?? 0;
    code += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

function toMapSizeSpec(mapSize: MapSize): MapSizeSpec {
  const spec = MAP_SIZE_SPECS[mapSize];
  return {
    mapSize: spec.mapSize,
    presetCode: spec.presetCode,
    label: spec.label,
    players: spec.players,
    recommendedPlayersMin: spec.recommendedPlayersMin,
    recommendedPlayersMax: spec.recommendedPlayersMax,
    totalProvinces: spec.totalProvinces,
    totalSC: spec.totalSC,
    neutralSC: spec.neutralSC,
    winMajority: spec.winMajority,
    winSixtyPercent: spec.winSixtyPercent,
    defaultSeed: spec.defaultSeed,
  };
}

function computeWarningLowPlayers(mapSize: MapSize, memberCount: number): boolean {
  return memberCount < MAP_SIZE_SPECS[mapSize].recommendedPlayersMin;
}

function toMapPreviewMeta(mapSize: MapSize, mapSeed: number): MapMeta {
  return {
    mapSize,
    mapSeed,
    generatorVersion: GENERATOR_VERSION,
  };
}

function toRoomMemberDtos(data: RoomWithMembers): RoomMemberDto[] {
  return data.members.map((member) => ({
    userId: member.userId,
    username: member.username,
    isGuest: member.isGuest,
    isHost: member.userId === data.room.hostUserId,
    isReady: member.isReady,
    joinedAt: member.joinedAt.toISOString(),
  }));
}

function toRoomDetailDto(data: RoomWithMembers): RoomDetailDto {
  return {
    roomCode: data.room.roomCode,
    status: data.room.status,
    hostUserId: data.room.hostUserId,
    isPublic: data.room.isPublic,
    mapSeed: data.room.mapSeed,
    config: data.room.config,
    members: toRoomMemberDtos(data),
    warningLowPlayers: computeWarningLowPlayers(data.room.config.mapSize, data.members.length),
    matchId: data.room.matchId,
    createdAt: data.room.createdAt.toISOString(),
  };
}

function toRoomSummaryDto(data: RoomWithMembers): RoomSummaryDto {
  const host = data.members.find((m) => m.userId === data.room.hostUserId);
  return {
    roomCode: data.room.roomCode,
    status: data.room.status,
    hostUsername: host?.username ?? data.members[0]?.username ?? "Unknown",
    mapSize: data.room.config.mapSize,
    memberCount: data.members.length,
    maxPlayers: data.room.config.mapSize,
    isPublic: data.room.isPublic,
    createdAt: data.room.createdAt.toISOString(),
  };
}

function toRoomStatePayload(data: RoomWithMembers): RoomStateEventPayload {
  return {
    roomCode: data.room.roomCode,
    status: data.room.status,
    hostUserId: data.room.hostUserId,
    config: data.room.config,
    members: toRoomMemberDtos(data),
    mapPreviewMeta: toMapPreviewMeta(data.room.config.mapSize, data.room.mapSeed),
    warningLowPlayers: computeWarningLowPlayers(data.room.config.mapSize, data.members.length),
  };
}

function resolveConfigStrict(preset: PresetId | undefined, patch?: MatchConfigPatch): MatchConfig {
  try {
    return resolveMatchConfig(preset ?? "STANDARD", patch);
  } catch (error) {
    if (error instanceof ZodError) {
      throw zodErrorToAppError(error, "ERR_INVALID_CONFIG");
    }
    throw error;
  }
}

function mergeConfigStrict(base: MatchConfig, patch?: MatchConfigPatch): MatchConfig {
  try {
    const merged = patch ? { ...base, ...patch } : { ...base };
    return MatchConfigSchema.parse(merged);
  } catch (error) {
    if (error instanceof ZodError) {
      throw zodErrorToAppError(error, "ERR_INVALID_CONFIG");
    }
    throw error;
  }
}

export class NoOpLobbyBroadcaster implements LobbyEventBroadcaster {
  public emitRoomState(_roomCode: string, _payload: RoomStateEventPayload): void {
    // No-op when Socket.IO is not attached
  }
  public emitRoomConfigUpdated(): void {
    // No-op when Socket.IO is not attached
  }
  public emitRoomStarted(): void {
    // No-op when Socket.IO is not attached
  }
}

export const DEFAULT_IDLE_ROOM_TTL_MS = 20 * 60_000;
export const DEFAULT_SWEEP_INTERVAL_MS = 60_000;

export class LobbyService {
  private readonly repo: LobbyRepository;
  private readonly mapCache: MapPreviewCache;
  private broadcaster: LobbyEventBroadcaster;
  private onMatchStarted: ((context: StartedMatchContext) => Promise<void> | void) | undefined;
  private readonly now: () => number;
  private readonly idleRoomTtlMs: number;
  private readonly sweepIntervalMs: number;
  private readonly lastActivityByRoomId = new Map<string, number>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    repo: LobbyRepository,
    options?: {
      readonly mapCache?: MapPreviewCache;
      readonly broadcaster?: LobbyEventBroadcaster;
      readonly onMatchStarted?: (context: StartedMatchContext) => Promise<void> | void;
      readonly now?: () => number;
      readonly idleRoomTtlMs?: number;
      readonly sweepIntervalMs?: number;
    },
  ) {
    this.repo = repo;
    this.mapCache = options?.mapCache ?? new MapPreviewCache();
    this.broadcaster = options?.broadcaster ?? new NoOpLobbyBroadcaster();
    this.onMatchStarted = options?.onMatchStarted;
    this.now = options?.now ?? (() => Date.now());
    this.idleRoomTtlMs = options?.idleRoomTtlMs ?? DEFAULT_IDLE_ROOM_TTL_MS;
    this.sweepIntervalMs = options?.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
  }

  public startSweeper(): void {
    if (this.sweepTimer !== null || this.sweepIntervalMs <= 0) return;
    this.sweepTimer = setInterval(() => {
      void this.sweepStaleOpenRooms();
    }, this.sweepIntervalMs);
    this.sweepTimer.unref?.();
  }

  public dispose(): void {
    if (this.sweepTimer !== null) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.lastActivityByRoomId.clear();
  }

  private touchRoomActivity(roomId: string): void {
    this.lastActivityByRoomId.set(roomId, this.now());
  }

  private async leaveOtherOpenRooms(
    user: AuthenticatedUser,
    excludeRoomCode?: string,
  ): Promise<void> {
    const excludeUpper = excludeRoomCode?.toUpperCase();
    const existingOpen = await this.repo.listOpenRoomsByUser(user.userId);
    for (const entry of existingOpen) {
      if (excludeUpper && entry.room.roomCode === excludeUpper) continue;
      await this.leaveRoom(user, entry.room.roomCode);
    }
  }

  public async sweepStaleOpenRooms(idleTtlMs: number = this.idleRoomTtlMs): Promise<number> {
    const currentMs = this.now();
    const openRooms = await this.repo.listOpenRooms();
    let closedCount = 0;

    for (const entry of openRooms) {
      const lastActive =
        this.lastActivityByRoomId.get(entry.room.id) ?? entry.room.createdAt.getTime();
      if (currentMs - lastActive < idleTtlMs) continue;

      const closed = await this.repo.closeRoomIfOpen(entry.room.id);
      if (closed) {
        closedCount += 1;
        this.lastActivityByRoomId.delete(entry.room.id);
        this.broadcaster.emitRoomState(closed.room.roomCode, toRoomStatePayload(closed));
      }
    }

    return closedCount;
  }

  public setOnMatchStarted(
    callback: (context: StartedMatchContext) => Promise<void> | void,
  ): void {
    this.onMatchStarted = callback;
  }

  public setBroadcaster(broadcaster: LobbyEventBroadcaster): void {
    this.broadcaster = broadcaster;
  }

  public listMapPresets(): MapPresetsResponseDto {
    const sizes: readonly MapSize[] = [5, 7, 12];
    const presetOrder: readonly PresetId[] = ["STANDARD", "BLITZ", "GRAND_12", "CLASSIC"];
    return {
      mapSizes: sizes.map(toMapSizeSpec),
      presets: presetOrder.map((id) => PRESET_DEFINITIONS[id]),
    };
  }

  public previewMap(mapSize: MapSize, seed: number): MapSnapshotV25 {
    return this.mapCache.getOrGenerate(mapSize, seed);
  }

  public async listRooms(input: {
    readonly status?: RoomStatus;
    readonly mapSize?: MapSize;
    readonly pageToken?: string;
    readonly maxPageSize: number;
  }): Promise<RoomListResponseDto> {
    const cursor = input.pageToken ? decodeRoomCursor(input.pageToken) : null;
    const result = await this.repo.listPublicRooms({
      status: input.status,
      mapSize: input.mapSize,
      cursor,
      limit: input.maxPageSize,
    });

    const items = result.rooms.map(toRoomSummaryDto);
    const lastRoom = result.rooms.at(-1);
    const nextPageToken =
      result.hasMore && lastRoom
        ? encodeRoomCursor({
            createdAt: lastRoom.room.createdAt.toISOString(),
            roomCode: lastRoom.room.roomCode,
          })
        : null;

    return { items, nextPageToken };
  }

  private async generateUniqueRoomCode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = generateRoomCode(6);
      const existing = await this.repo.findRoomByCode(candidate);
      if (!existing) return candidate;
    }
    return generateRoomCode(8);
  }

  public async createRoom(
    user: AuthenticatedUser,
    input: {
      readonly preset?: PresetId;
      readonly seed?: number;
      readonly isPublic: boolean;
      readonly config?: MatchConfigPatch;
    },
  ): Promise<RoomDetailDto> {
    const preset: PresetId = input.preset ?? "STANDARD";
    const config = resolveConfigStrict(preset, input.config);
    const mapSeed = input.seed ?? MAP_SIZE_SPECS[config.mapSize].defaultSeed;

    await this.leaveOtherOpenRooms(user);

    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const roomCode = await this.generateUniqueRoomCode();
      try {
        const created = await this.repo.createRoomWithHost({
          roomCode,
          hostUserId: user.userId,
          isPublic: input.isPublic,
          preset,
          mapSeed,
          config,
        });
        this.touchRoomActivity(created.room.id);
        return toRoomDetailDto(created);
      } catch (error) {
        if (error instanceof AppError && error.code === "ERR_CONFLICT" && attempt < maxAttempts) {
          continue;
        }
        throw error;
      }
    }

    throw new AppError(409, "ERR_CONFLICT", "Unable to allocate a unique room code.");
  }

  private async getRoomOrThrow(roomCode: string): Promise<RoomWithMembers> {
    const found = await this.repo.findRoomByCode(roomCode);
    if (!found) {
      throw new AppError(404, "ERR_NOT_FOUND", `Room '${roomCode}' not found.`);
    }
    return found;
  }

  public async getRoom(roomCode: string): Promise<RoomDetailDto> {
    const found = await this.getRoomOrThrow(roomCode);
    return toRoomDetailDto(found);
  }

  public async getRoomStatePayload(roomCode: string): Promise<RoomStateEventPayload | null> {
    const found = await this.repo.findRoomByCode(roomCode);
    if (!found) return null;
    return toRoomStatePayload(found);
  }

  public async getRoomJoinContext(roomCode: string): Promise<{
    readonly isPublic: boolean;
    readonly memberUserIds: readonly string[];
    readonly state: RoomStateEventPayload;
  } | null> {
    const found = await this.repo.findRoomByCode(roomCode);
    if (!found) return null;
    return {
      isPublic: found.room.isPublic,
      memberUserIds: found.members.map((m) => m.userId),
      state: toRoomStatePayload(found),
    };
  }

  public async updateRoomConfig(
    user: AuthenticatedUser,
    roomCode: string,
    input: {
      readonly preset?: PresetId;
      readonly seed?: number;
      readonly config?: MatchConfigPatch;
    },
  ): Promise<RoomDetailDto> {
    const current = await this.getRoomOrThrow(roomCode);
    if (current.room.hostUserId !== user.userId) {
      throw new AppError(403, "ERR_NOT_HOST", "Only the room host can update room configuration.");
    }
    if (current.room.status !== "OPEN") {
      throw new AppError(409, "ERR_ROOM_NOT_OPEN", "Room configuration can only be updated while OPEN.");
    }

    const nextPreset: PresetId = input.preset ?? current.room.preset;
    const nextConfig =
      input.preset !== undefined
        ? resolveConfigStrict(input.preset, input.config)
        : mergeConfigStrict(current.room.config, input.config);

    const nextMapSeed =
      input.seed ??
      (nextConfig.mapSize !== current.room.config.mapSize
        ? MAP_SIZE_SPECS[nextConfig.mapSize].defaultSeed
        : current.room.mapSeed);

    const updated = await this.repo.updateRoomConfig({
      roomId: current.room.id,
      preset: nextPreset,
      mapSeed: nextMapSeed,
      config: nextConfig,
    });
    if (!updated) {
      throw new AppError(404, "ERR_NOT_FOUND", `Room '${roomCode}' not found.`);
    }

    this.touchRoomActivity(updated.room.id);
    const detail = toRoomDetailDto(updated);
    this.broadcaster.emitRoomConfigUpdated(detail.roomCode, {
      roomCode: detail.roomCode,
      config: detail.config,
      mapPreviewMeta: toMapPreviewMeta(detail.config.mapSize, detail.mapSeed),
      warningLowPlayers: detail.warningLowPlayers,
    });
    return detail;
  }

  public async joinRoom(user: AuthenticatedUser, roomCode: string): Promise<RoomDetailDto> {
    const current = await this.getRoomOrThrow(roomCode);
    if (current.room.status !== "OPEN") {
      throw new AppError(409, "ERR_ROOM_NOT_OPEN", "Cannot join a room that is not OPEN.");
    }

    const alreadyMember = current.members.some((m) => m.userId === user.userId);
    if (alreadyMember) {
      await this.leaveOtherOpenRooms(user, current.room.roomCode);
      this.touchRoomActivity(current.room.id);
      return toRoomDetailDto(current);
    }

    // Repository atomically enforces status === "OPEN" and members.length < mapSize (no TOCTOU).
    // Join target room first so a failed join (ERR_ROOM_FULL / ERR_ROOM_NOT_OPEN) does not evict user from old OPEN room.
    const updated = await this.repo.addRoomMember(current.room.id, user.userId);
    if (!updated) {
      throw new AppError(404, "ERR_NOT_FOUND", `Room '${roomCode}' not found.`);
    }

    await this.leaveOtherOpenRooms(user, updated.room.roomCode);
    this.touchRoomActivity(updated.room.id);
    this.broadcaster.emitRoomState(updated.room.roomCode, toRoomStatePayload(updated));
    return toRoomDetailDto(updated);
  }

  public async leaveRoomIfOpen(
    user: AuthenticatedUser,
    roomCode: string,
  ): Promise<LeaveRoomResponseDto> {
    const current = await this.repo.findRoomByCode(roomCode);
    if (!current || current.room.status !== "OPEN") {
      return { left: false, roomClosed: false };
    }
    if (!current.members.some((m) => m.userId === user.userId)) {
      return { left: false, roomClosed: false };
    }
    return this.leaveRoom(user, roomCode);
  }

  public async leaveRoom(user: AuthenticatedUser, roomCode: string): Promise<LeaveRoomResponseDto> {
    const current = await this.getRoomOrThrow(roomCode);
    const remaining = current.members.filter((m) => m.userId !== user.userId);

    const isLastMember = remaining.length === 0;
    const nextStatus: RoomStatus = isLastMember ? "CLOSED" : current.room.status;
    const hostLeaving = current.room.hostUserId === user.userId;
    const nextHostUserId = !isLastMember && hostLeaving ? (remaining[0]?.userId ?? null) : null;

    const updated = await this.repo.removeRoomMember(
      current.room.id,
      user.userId,
      nextHostUserId,
      nextStatus,
    );
    if (isLastMember) {
      this.lastActivityByRoomId.delete(current.room.id);
    }
    if (updated) {
      this.broadcaster.emitRoomState(updated.room.roomCode, toRoomStatePayload(updated));
    }

    return {
      left: true,
      roomClosed: isLastMember,
    };
  }

  public async startMatch(user: AuthenticatedUser, roomCode: string): Promise<CreatedMatchSummary> {
    const current = await this.getRoomOrThrow(roomCode);
    if (current.room.hostUserId !== user.userId) {
      throw new AppError(403, "ERR_NOT_HOST", "Only the room host can start the match.");
    }
    if (current.room.status !== "OPEN") {
      throw new AppError(409, "ERR_ROOM_NOT_OPEN", "Match can only be started from an OPEN room.");
    }
    if (current.members.length < 2) {
      throw new AppError(400, "ERR_VALIDATION", "At least 2 players are required to start a match.");
    }

    const mapSnapshot = this.mapCache.getOrGenerate(current.room.config.mapSize, current.room.mapSeed);
    const assignedWarlords = mapSnapshot.factions.slice(0, current.members.length);
    if (assignedWarlords.length < current.members.length) {
      throw new AppError(409, "ERR_ROOM_FULL", "Too many players for selected map size.");
    }

    const players = current.members.map((member, index) => {
      const faction = assignedWarlords[index];
      if (!faction) {
        throw new Error("Missing faction assignment for match player.");
      }
      return {
        userId: member.userId,
        warlordId: faction.id,
        isHost: member.userId === current.room.hostUserId,
      };
    });

    const phaseEndsAt = computePhase1EndsAt(current.room.config.phase1Duration, this.now());
    const rngSeed = randomInt(1, 2_147_483_647);

    const created = await this.repo.startMatchFromRoom({
      roomId: current.room.id,
      status: "ACTIVE",
      currentRound: 1,
      currentPhase: "PHASE_1_ACTION",
      phaseEndsAt,
      mapSize: current.room.config.mapSize,
      mapSeed: current.room.mapSeed,
      rngSeed,
      config: current.room.config,
      mapSnapshot,
      players,
    });

    if (this.onMatchStarted) {
      await this.onMatchStarted({
        matchId: created.matchId,
        roomCode: created.roomCode,
        mapSize: current.room.config.mapSize,
        mapSeed: current.room.mapSeed,
        rngSeed,
        config: current.room.config,
        mapSnapshot,
        phaseEndsAt,
        players: players.map((p) => {
          const member = current.members.find((m) => m.userId === p.userId);
          return {
            userId: p.userId,
            username: member?.username ?? "Unknown",
            warlordId: p.warlordId,
            isHost: p.isHost,
          };
        }),
      });
    }

    this.lastActivityByRoomId.delete(current.room.id);
    this.broadcaster.emitRoomStarted(created.roomCode, {
      roomCode: created.roomCode,
      matchId: created.matchId,
    });

    return created;
  }
}
