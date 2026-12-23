import type { RoomStatus } from "@diplomacy-chess/game-core";
import { and, asc, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { AppError, isPgUniqueViolation } from "../../shared/errors.js";
import type { AppDatabase } from "../persistence-replay/db.js";
import { matches, matchPlayers, roomMembers, rooms, users } from "../persistence-replay/schema.js";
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

export class PgLobbyRepository implements LobbyRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  private async loadMembersForRooms(roomIds: readonly string[]): Promise<Map<string, RoomMemberRecord[]>> {
    const grouped = new Map<string, RoomMemberRecord[]>();
    if (roomIds.length === 0) return grouped;

    const rows = await this.db
      .select({
        id: roomMembers.id,
        roomId: roomMembers.roomId,
        userId: roomMembers.userId,
        username: users.username,
        isGuest: users.isGuest,
        isReady: roomMembers.isReady,
        preferredWarlordId: roomMembers.preferredWarlordId,
        joinedAt: roomMembers.joinedAt,
      })
      .from(roomMembers)
      .innerJoin(users, eq(roomMembers.userId, users.id))
      .where(inArray(roomMembers.roomId, [...roomIds]))
      .orderBy(asc(roomMembers.joinedAt), asc(roomMembers.id));

    for (const row of rows) {
      const list = grouped.get(row.roomId) ?? [];
      list.push(row);
      grouped.set(row.roomId, list);
    }

    return grouped;
  }

  private async loadMatchIdsByRoomIds(roomIds: readonly string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (roomIds.length === 0) return result;

    const rows = await this.db
      .select({
        id: matches.id,
        roomId: matches.roomId,
      })
      .from(matches)
      .where(inArray(matches.roomId, [...roomIds]));

    for (const row of rows) {
      result.set(row.roomId, row.id);
    }

    return result;
  }

  private async hydrateRoom(roomId: string): Promise<RoomWithMembers | null> {
    const [row] = await this.db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
    if (!row) return null;

    const [membersByRoom, matchIds] = await Promise.all([
      this.loadMembersForRooms([row.id]),
      this.loadMatchIdsByRoomIds([row.id]),
    ]);

    const room: RoomRecord = {
      id: row.id,
      roomCode: row.roomCode,
      hostUserId: row.hostUserId,
      status: row.status,
      isPublic: row.isPublic,
      preset: row.preset,
      mapSeed: row.mapSeed,
      config: row.configJson,
      matchId: matchIds.get(row.id) ?? null,
      createdAt: row.createdAt,
    };

    return {
      room,
      members: membersByRoom.get(row.id) ?? [],
    };
  }

  public async findRoomByCode(roomCode: string): Promise<RoomWithMembers | null> {
    const [row] = await this.db
      .select({ id: rooms.id })
      .from(rooms)
      .where(eq(rooms.roomCode, roomCode.toUpperCase()))
      .limit(1);
    if (!row) return null;
    return this.hydrateRoom(row.id);
  }

  public async listPublicRooms(filter: RoomListFilter): Promise<RoomListRepoResult> {
    const conditions = [eq(rooms.isPublic, true)];

    if (filter.status !== undefined) {
      conditions.push(eq(rooms.status, filter.status));
    }
    if (filter.mapSize !== undefined) {
      conditions.push(sql`(${rooms.configJson}->>'mapSize')::int = ${filter.mapSize}`);
    }
    if (filter.cursor) {
      const cursorDate = new Date(filter.cursor.createdAt);
      const cursorClause = or(
        lt(rooms.createdAt, cursorDate),
        and(eq(rooms.createdAt, cursorDate), lt(rooms.roomCode, filter.cursor.roomCode)),
      );
      if (cursorClause) {
        conditions.push(cursorClause);
      }
    }

    const rows = await this.db
      .select()
      .from(rooms)
      .where(and(...conditions))
      .orderBy(desc(rooms.createdAt), desc(rooms.roomCode))
      .limit(filter.limit + 1);

    const hasMore = rows.length > filter.limit;
    const pageRows = rows.slice(0, filter.limit);
    const roomIds = pageRows.map((r) => r.id);

    const [membersByRoom, matchIds] = await Promise.all([
      this.loadMembersForRooms(roomIds),
      this.loadMatchIdsByRoomIds(roomIds),
    ]);

    const hydrated: RoomWithMembers[] = pageRows.map((row) => ({
      room: {
        id: row.id,
        roomCode: row.roomCode,
        hostUserId: row.hostUserId,
        status: row.status,
        isPublic: row.isPublic,
        preset: row.preset,
        mapSeed: row.mapSeed,
        config: row.configJson,
        matchId: matchIds.get(row.id) ?? null,
        createdAt: row.createdAt,
      },
      members: membersByRoom.get(row.id) ?? [],
    }));

    return { rooms: hydrated, hasMore };
  }

  public async listOpenRooms(): Promise<readonly RoomWithMembers[]> {
    const rows = await this.db
      .select()
      .from(rooms)
      .where(eq(rooms.status, "OPEN"))
      .orderBy(asc(rooms.createdAt), asc(rooms.roomCode));

    const roomIds = rows.map((r) => r.id);
    const [membersByRoom, matchIds] = await Promise.all([
      this.loadMembersForRooms(roomIds),
      this.loadMatchIdsByRoomIds(roomIds),
    ]);

    return rows.map((row) => ({
      room: {
        id: row.id,
        roomCode: row.roomCode,
        hostUserId: row.hostUserId,
        status: row.status,
        isPublic: row.isPublic,
        preset: row.preset,
        mapSeed: row.mapSeed,
        config: row.configJson,
        matchId: matchIds.get(row.id) ?? null,
        createdAt: row.createdAt,
      },
      members: membersByRoom.get(row.id) ?? [],
    }));
  }

  public async listOpenRoomsByUser(userId: string): Promise<readonly RoomWithMembers[]> {
    const rows = await this.db
      .select({ id: rooms.id })
      .from(rooms)
      .innerJoin(roomMembers, eq(roomMembers.roomId, rooms.id))
      .where(and(eq(rooms.status, "OPEN"), eq(roomMembers.userId, userId)));

    const results: RoomWithMembers[] = [];
    for (const row of rows) {
      const hydrated = await this.hydrateRoom(row.id);
      if (hydrated) results.push(hydrated);
    }
    return results;
  }

  public async closeRoomIfOpen(roomId: string): Promise<RoomWithMembers | null> {
    const updated = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(rooms)
        .set({ status: "CLOSED" })
        .where(and(eq(rooms.id, roomId), eq(rooms.status, "OPEN")))
        .returning({ id: rooms.id });

      if (!row) return null;
      await tx.delete(roomMembers).where(eq(roomMembers.roomId, roomId));
      return row.id;
    });

    if (!updated) return null;
    return this.hydrateRoom(updated);
  }

  public async createRoomWithHost(input: CreateRoomRepoInput): Promise<RoomWithMembers> {
    let roomId: string;
    try {
      roomId = await this.db.transaction(async (tx) => {
        const [insertedRoom] = await tx
          .insert(rooms)
          .values({
            roomCode: input.roomCode.toUpperCase(),
            hostUserId: input.hostUserId,
            status: "OPEN",
            isPublic: input.isPublic,
            preset: input.preset,
            mapSeed: input.mapSeed,
            configJson: input.config,
          })
          .returning({ id: rooms.id });

        if (!insertedRoom) {
          throw new Error("Failed to create room.");
        }

        await tx.insert(roomMembers).values({
          roomId: insertedRoom.id,
          userId: input.hostUserId,
          isReady: false,
        });

        return insertedRoom.id;
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new AppError(409, "ERR_CONFLICT", "Room code already exists.");
      }
      throw error;
    }

    const hydrated = await this.hydrateRoom(roomId);
    if (!hydrated) {
      throw new Error("Failed to load newly created room.");
    }
    return hydrated;
  }

  public async updateRoomConfig(input: UpdateRoomConfigRepoInput): Promise<RoomWithMembers | null> {
    const [updated] = await this.db
      .update(rooms)
      .set({
        preset: input.preset,
        mapSeed: input.mapSeed,
        configJson: input.config,
      })
      .where(eq(rooms.id, input.roomId))
      .returning({ id: rooms.id });

    if (!updated) return null;
    return this.hydrateRoom(updated.id);
  }

  public async addRoomMember(roomId: string, userId: string): Promise<RoomWithMembers | null> {
    const found = await this.db.transaction(async (tx) => {
      const [roomRow] = await tx
        .select({
          id: rooms.id,
          status: rooms.status,
          configJson: rooms.configJson,
        })
        .from(rooms)
        .where(eq(rooms.id, roomId))
        .for("update");

      if (!roomRow) return false;
      if (roomRow.status !== "OPEN") {
        throw new AppError(409, "ERR_ROOM_NOT_OPEN", "Cannot join a room that is not OPEN.");
      }

      const existingMembers = await tx
        .select({ userId: roomMembers.userId })
        .from(roomMembers)
        .where(eq(roomMembers.roomId, roomId));

      if (existingMembers.some((m) => m.userId === userId)) {
        return true;
      }

      if (existingMembers.length >= roomRow.configJson.mapSize) {
        throw new AppError(409, "ERR_ROOM_FULL", "Room has reached maximum player capacity.");
      }

      await tx
        .insert(roomMembers)
        .values({
          roomId,
          userId,
          isReady: false,
        })
        .onConflictDoNothing({ target: [roomMembers.roomId, roomMembers.userId] });

      return true;
    });

    if (!found) return null;
    return this.hydrateRoom(roomId);
  }

  public async removeRoomMember(
    roomId: string,
    userId: string,
    nextHostUserId: string | null,
    nextStatus: RoomStatus,
  ): Promise<RoomWithMembers | null> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(roomMembers)
        .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));

      await tx
        .update(rooms)
        .set({
          status: nextStatus,
          ...(nextHostUserId ? { hostUserId: nextHostUserId } : {}),
        })
        .where(eq(rooms.id, roomId));
    });

    return this.hydrateRoom(roomId);
  }

  public async startMatchFromRoom(input: StartMatchRepoInput): Promise<CreatedMatchSummary> {
    return this.db.transaction(async (tx) => {
      const [roomRow] = await tx
        .update(rooms)
        .set({ status: "IN_GAME" })
        .where(and(eq(rooms.id, input.roomId), eq(rooms.status, "OPEN")))
        .returning({ roomCode: rooms.roomCode });

      if (!roomRow) {
        throw new AppError(409, "ERR_ROOM_NOT_OPEN", "Room is no longer OPEN.");
      }

      const [matchRow] = await tx
        .insert(matches)
        .values({
          roomId: input.roomId,
          status: input.status,
          currentRound: input.currentRound,
          currentPhase: input.currentPhase,
          phaseEndsAt: input.phaseEndsAt,
          mapSize: input.mapSize,
          mapSeed: input.mapSeed,
          rngSeed: input.rngSeed,
          configJson: input.config,
          mapSnapshotJson: input.mapSnapshot,
          stalemateCounter: 0,
          winnerWarlordsJson: [],
          finishReason: null,
          finishedAt: null,
        })
        .returning({ id: matches.id });

      if (!matchRow) {
        throw new Error("Failed to insert match record.");
      }

      if (input.players.length > 0) {
        await tx.insert(matchPlayers).values(
          input.players.map((p) => ({
            matchId: matchRow.id,
            userId: p.userId,
            warlordId: p.warlordId,
            status: "ALIVE" as const,
            relicBagJson: [],
            consecutiveAfkRounds: 0,
            isHost: p.isHost,
          })),
        );
      }

      return {
        matchId: matchRow.id,
        roomCode: roomRow.roomCode,
      };
    });
  }
}
