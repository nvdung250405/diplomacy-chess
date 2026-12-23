import { randomUUID } from "node:crypto";
import type { RoomStatus } from "@diplomacy-chess/game-core";
import { AppError } from "../../shared/errors.js";
import type { AuthRepository } from "../auth/types.js";
import type { InMemoryMatchStore } from "../persistence-replay/in-memory-match-repository.js";
import type {
  CreateRoomRepoInput,
  CreatedMatchSummary,
  LobbyRepository,
  RoomListFilter,
  RoomListRepoResult,
  RoomMemberRecord,
  RoomRecord,
  RoomWithMembers,
  StartMatchRepoInput,
  UpdateRoomConfigRepoInput,
} from "./types.js";

export interface StoredInMemoryMatch {
  readonly id: string;
  readonly roomId: string;
  readonly input: StartMatchRepoInput;
  readonly createdAt: Date;
}

export class InMemoryLobbyRepository implements LobbyRepository {
  private readonly authRepo: AuthRepository;
  private readonly roomsById = new Map<string, RoomRecord>();
  private readonly roomIdByCode = new Map<string, string>();
  private readonly membersByRoomId = new Map<string, RoomMemberRecord[]>();
  private readonly matchesById = new Map<string, StoredInMemoryMatch>();
  private readonly matchStore: InMemoryMatchStore | undefined;
  private readonly now: () => number;

  constructor(
    authRepo: AuthRepository,
    now: () => number = () => Date.now(),
    matchStore?: InMemoryMatchStore,
  ) {
    this.authRepo = authRepo;
    this.now = now;
    this.matchStore = matchStore;
  }

  private async resolveUserSummary(userId: string): Promise<{ username: string; isGuest: boolean }> {
    const user = await this.authRepo.findUserById(userId);
    if (!user) {
      return { username: "Unknown", isGuest: true };
    }
    return { username: user.username, isGuest: user.isGuest };
  }

  private buildRoomWithMembers(room: RoomRecord): RoomWithMembers {
    // Stable sort by joinedAt preserves actual insertion order when multiple joins occur in the same ms.
    const members = [...(this.membersByRoomId.get(room.id) ?? [])].sort(
      (a, b) => a.joinedAt.getTime() - b.joinedAt.getTime(),
    );
    return { room, members };
  }

  public async findRoomByCode(roomCode: string): Promise<RoomWithMembers | null> {
    const roomId = this.roomIdByCode.get(roomCode.toUpperCase());
    if (!roomId) return null;
    const room = this.roomsById.get(roomId);
    if (!room) return null;
    return this.buildRoomWithMembers(room);
  }

  public async listPublicRooms(filter: RoomListFilter): Promise<RoomListRepoResult> {
    let items = Array.from(this.roomsById.values()).filter((room) => room.isPublic);

    if (filter.status !== undefined) {
      items = items.filter((room) => room.status === filter.status);
    }
    if (filter.mapSize !== undefined) {
      items = items.filter((room) => room.config.mapSize === filter.mapSize);
    }

    // Deterministic descending order: newest createdAt, then roomCode descending
    items.sort((a, b) => {
      const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
      if (timeDiff !== 0) return timeDiff;
      return b.roomCode.localeCompare(a.roomCode);
    });

    if (filter.cursor) {
      const cursorMs = Date.parse(filter.cursor.createdAt);
      const cursorCode = filter.cursor.roomCode;
      items = items.filter((room) => {
        const roomMs = room.createdAt.getTime();
        return roomMs < cursorMs || (roomMs === cursorMs && room.roomCode < cursorCode);
      });
    }

    const hasMore = items.length > filter.limit;
    const page = items.slice(0, filter.limit).map((room) => this.buildRoomWithMembers(room));

    return { rooms: page, hasMore };
  }

  public async listOpenRooms(): Promise<readonly RoomWithMembers[]> {
    return Array.from(this.roomsById.values())
      .filter((room) => room.status === "OPEN")
      .map((room) => this.buildRoomWithMembers(room));
  }

  public async listOpenRoomsByUser(userId: string): Promise<readonly RoomWithMembers[]> {
    const result: RoomWithMembers[] = [];
    for (const room of this.roomsById.values()) {
      if (room.status !== "OPEN") continue;
      const members = this.membersByRoomId.get(room.id) ?? [];
      if (members.some((m) => m.userId === userId)) {
        result.push(this.buildRoomWithMembers(room));
      }
    }
    return result;
  }

  public async closeRoomIfOpen(roomId: string): Promise<RoomWithMembers | null> {
    const existing = this.roomsById.get(roomId);
    if (!existing || existing.status !== "OPEN") return null;
    const updated: RoomRecord = {
      ...existing,
      status: "CLOSED",
    };
    this.roomsById.set(existing.id, updated);
    this.membersByRoomId.set(existing.id, []);
    return this.buildRoomWithMembers(updated);
  }

  public async createRoomWithHost(input: CreateRoomRepoInput): Promise<RoomWithMembers> {
    const roomCode = input.roomCode.toUpperCase();
    const userSummary = await this.resolveUserSummary(input.hostUserId);

    if (this.roomIdByCode.has(roomCode)) {
      throw new AppError(409, "ERR_CONFLICT", "Room code already exists.");
    }

    const createdAt = new Date(this.now());
    const roomId = randomUUID();

    const room: RoomRecord = {
      id: roomId,
      roomCode,
      hostUserId: input.hostUserId,
      status: "OPEN",
      isPublic: input.isPublic,
      preset: input.preset,
      mapSeed: input.mapSeed,
      config: input.config,
      matchId: null,
      createdAt,
    };

    const hostMember: RoomMemberRecord = {
      id: randomUUID(),
      roomId,
      userId: input.hostUserId,
      username: userSummary.username,
      isGuest: userSummary.isGuest,
      isReady: false,
      preferredWarlordId: null,
      joinedAt: createdAt,
    };

    this.roomsById.set(roomId, room);
    this.roomIdByCode.set(roomCode, roomId);
    this.membersByRoomId.set(roomId, [hostMember]);

    return this.buildRoomWithMembers(room);
  }

  public async updateRoomConfig(input: UpdateRoomConfigRepoInput): Promise<RoomWithMembers | null> {
    const existing = this.roomsById.get(input.roomId);
    if (!existing) return null;

    const updated: RoomRecord = {
      ...existing,
      preset: input.preset,
      mapSeed: input.mapSeed,
      config: input.config,
    };
    this.roomsById.set(existing.id, updated);
    return this.buildRoomWithMembers(updated);
  }

  public async addRoomMember(roomId: string, userId: string): Promise<RoomWithMembers | null> {
    const userSummary = await this.resolveUserSummary(userId);
    // Re-check room status, membership, and capacity synchronously after await to prevent TOCTOU
    const existing = this.roomsById.get(roomId);
    if (!existing) return null;

    if (existing.status !== "OPEN") {
      throw new AppError(409, "ERR_ROOM_NOT_OPEN", "Cannot join a room that is not OPEN.");
    }

    const members = this.membersByRoomId.get(roomId) ?? [];
    if (!members.some((m) => m.userId === userId)) {
      if (members.length >= existing.config.mapSize) {
        throw new AppError(409, "ERR_ROOM_FULL", "Room has reached maximum player capacity.");
      }
      members.push({
        id: randomUUID(),
        roomId,
        userId,
        username: userSummary.username,
        isGuest: userSummary.isGuest,
        isReady: false,
        preferredWarlordId: null,
        joinedAt: new Date(this.now()),
      });
      this.membersByRoomId.set(roomId, members);
    }

    return this.buildRoomWithMembers(existing);
  }

  public async removeRoomMember(
    roomId: string,
    userId: string,
    nextHostUserId: string | null,
    nextStatus: RoomStatus,
  ): Promise<RoomWithMembers | null> {
    const existing = this.roomsById.get(roomId);
    if (!existing) return null;

    const remaining = (this.membersByRoomId.get(roomId) ?? []).filter((m) => m.userId !== userId);
    this.membersByRoomId.set(roomId, remaining);

    const updated: RoomRecord = {
      ...existing,
      status: nextStatus,
      hostUserId: nextHostUserId ?? existing.hostUserId,
    };
    this.roomsById.set(roomId, updated);
    return this.buildRoomWithMembers(updated);
  }

  public async startMatchFromRoom(input: StartMatchRepoInput): Promise<CreatedMatchSummary> {
    const room = this.roomsById.get(input.roomId);
    if (!room || room.status !== "OPEN") {
      throw new AppError(409, "ERR_ROOM_NOT_OPEN", "Room is no longer OPEN.");
    }

    const matchId = randomUUID();
    // Flip room status to IN_GAME synchronously before any await to prevent double start race
    const updated: RoomRecord = {
      ...room,
      status: "IN_GAME",
      matchId,
    };
    this.roomsById.set(room.id, updated);

    try {
      this.matchesById.set(matchId, {
        id: matchId,
        roomId: room.id,
        input,
        createdAt: new Date(this.now()),
      });

      if (this.matchStore) {
        const persistedPlayers = [];
        for (const p of input.players) {
          const userSummary = await this.resolveUserSummary(p.userId);
          persistedPlayers.push({
            userId: p.userId,
            username: userSummary.username,
            warlordId: p.warlordId,
            status: "ALIVE" as const,
            relicBag: [],
            consecutiveAfkRounds: 0,
            isHost: p.isHost,
          });
        }
        this.matchStore.matches.set(matchId, {
          id: matchId,
          roomId: room.id,
          roomCode: room.roomCode,
          status: input.status,
          currentRound: input.currentRound,
          currentPhase: input.currentPhase,
          phaseEndsAt: input.phaseEndsAt ? new Date(input.phaseEndsAt.getTime()) : null,
          mapSize: input.mapSize,
          mapSeed: input.mapSeed,
          rngSeed: input.rngSeed,
          config: input.config,
          mapSnapshot: input.mapSnapshot,
          stalemateCounter: 0,
          winnerWarlordIds: [],
          finishReason: null,
          finishedAt: null,
          createdAt: new Date(this.now()),
          players: persistedPlayers,
        });
      }
    } catch (error) {
      this.matchesById.delete(matchId);
      this.matchStore?.matches.delete(matchId);
      this.roomsById.set(room.id, room);
      throw error;
    }

    return {
      matchId,
      roomCode: room.roomCode,
    };
  }

  public getMatchById(matchId: string): StoredInMemoryMatch | null {
    return this.matchesById.get(matchId) ?? null;
  }
}
