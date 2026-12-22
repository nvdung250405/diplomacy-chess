import type { Order, RelicType, WarlordId } from "@diplomacy-chess/game-core";
import { and, asc, count, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import type {
  MatchRepository,
  PersistMatchFinishedInput,
  PersistMatchPhaseUpdateInput,
  PersistRoundTransitionInput,
  UpsertLockedOrdersInput,
} from "../match-runtime/ports.js";
import type {
  PersistedMatchPlayerRecord,
  PersistedMatchRecord,
  PersistedMatchRecoveryBundle,
  PersistedRoundSnapshotRecord,
  SerializedMatchState,
  UserMatchHistoryItem,
} from "../match-runtime/types.js";
import type { AppDatabase } from "./db.js";
import {
  matches,
  matchPlayers,
  rooms,
  roundOrders,
  roundSnapshots,
  users,
} from "./schema.js";

export class PgMatchRepository implements MatchRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  private async loadPlayersByMatchIds(
    matchIds: readonly string[],
  ): Promise<Map<string, PersistedMatchPlayerRecord[]>> {
    const grouped = new Map<string, PersistedMatchPlayerRecord[]>();
    if (matchIds.length === 0) return grouped;

    const rows = await this.db
      .select({
        matchId: matchPlayers.matchId,
        userId: matchPlayers.userId,
        username: users.username,
        warlordId: matchPlayers.warlordId,
        status: matchPlayers.status,
        relicBagJson: matchPlayers.relicBagJson,
        consecutiveAfkRounds: matchPlayers.consecutiveAfkRounds,
        isHost: matchPlayers.isHost,
      })
      .from(matchPlayers)
      .innerJoin(users, eq(matchPlayers.userId, users.id))
      .where(inArray(matchPlayers.matchId, [...matchIds]));

    for (const row of rows) {
      const list = grouped.get(row.matchId) ?? [];
      list.push({
        userId: row.userId,
        username: row.username,
        warlordId: row.warlordId,
        status: row.status,
        relicBag: row.relicBagJson,
        consecutiveAfkRounds: row.consecutiveAfkRounds,
        isHost: row.isHost,
      });
      grouped.set(row.matchId, list);
    }

    return grouped;
  }

  public async findMatchById(matchId: string): Promise<PersistedMatchRecord | null> {
    const [row] = await this.db
      .select({
        id: matches.id,
        roomId: matches.roomId,
        roomCode: rooms.roomCode,
        status: matches.status,
        currentRound: matches.currentRound,
        currentPhase: matches.currentPhase,
        phaseEndsAt: matches.phaseEndsAt,
        mapSize: matches.mapSize,
        mapSeed: matches.mapSeed,
        rngSeed: matches.rngSeed,
        configJson: matches.configJson,
        mapSnapshotJson: matches.mapSnapshotJson,
        stalemateCounter: matches.stalemateCounter,
        winnerWarlordsJson: matches.winnerWarlordsJson,
        finishReason: matches.finishReason,
        finishedAt: matches.finishedAt,
        createdAt: matches.createdAt,
      })
      .from(matches)
      .innerJoin(rooms, eq(matches.roomId, rooms.id))
      .where(eq(matches.id, matchId))
      .limit(1);

    if (!row) return null;

    const playersByMatch = await this.loadPlayersByMatchIds([row.id]);
    return {
      id: row.id,
      roomId: row.roomId,
      roomCode: row.roomCode,
      status: row.status,
      currentRound: row.currentRound,
      currentPhase: row.currentPhase,
      phaseEndsAt: row.phaseEndsAt,
      mapSize: row.mapSize,
      mapSeed: row.mapSeed,
      rngSeed: row.rngSeed,
      config: row.configJson,
      mapSnapshot: row.mapSnapshotJson,
      stalemateCounter: row.stalemateCounter,
      winnerWarlordIds: row.winnerWarlordsJson,
      finishReason: row.finishReason,
      finishedAt: row.finishedAt,
      createdAt: row.createdAt,
      players: playersByMatch.get(row.id) ?? [],
    };
  }

  public async listActiveMatchesForRecovery(): Promise<readonly PersistedMatchRecoveryBundle[]> {
    const activeRows = await this.db
      .select({
        id: matches.id,
        roomId: matches.roomId,
        roomCode: rooms.roomCode,
        status: matches.status,
        currentRound: matches.currentRound,
        currentPhase: matches.currentPhase,
        phaseEndsAt: matches.phaseEndsAt,
        mapSize: matches.mapSize,
        mapSeed: matches.mapSeed,
        rngSeed: matches.rngSeed,
        configJson: matches.configJson,
        mapSnapshotJson: matches.mapSnapshotJson,
        stalemateCounter: matches.stalemateCounter,
        winnerWarlordsJson: matches.winnerWarlordsJson,
        finishReason: matches.finishReason,
        finishedAt: matches.finishedAt,
        createdAt: matches.createdAt,
      })
      .from(matches)
      .innerJoin(rooms, eq(matches.roomId, rooms.id))
      .where(eq(matches.status, "ACTIVE"));

    if (activeRows.length === 0) return [];

    const matchIds = activeRows.map((r) => r.id);
    const playersByMatch = await this.loadPlayersByMatchIds(matchIds);

    const latestSnapshotRows = await this.db
      .selectDistinctOn([roundSnapshots.matchId], {
        matchId: roundSnapshots.matchId,
        roundNumber: roundSnapshots.roundNumber,
        endStateJson: roundSnapshots.endStateJson,
        resolutionJson: roundSnapshots.resolutionJson,
      })
      .from(roundSnapshots)
      .where(inArray(roundSnapshots.matchId, matchIds))
      .orderBy(roundSnapshots.matchId, desc(roundSnapshots.roundNumber));

    const latestSnapshotByMatch = new Map<string, (typeof latestSnapshotRows)[number]>();
    for (const snap of latestSnapshotRows) {
      latestSnapshotByMatch.set(snap.matchId, snap);
    }

    const matchRoundPairs = activeRows.map((row) =>
      and(eq(roundOrders.matchId, row.id), eq(roundOrders.roundNumber, row.currentRound)),
    );
    const lockedRowsAll = await this.db
      .select()
      .from(roundOrders)
      .where(and(isNotNull(roundOrders.lockedAt), or(...matchRoundPairs)));

    const lockedByMatch = new Map<string, (typeof lockedRowsAll)[number][]>();
    for (const lo of lockedRowsAll) {
      const list = lockedByMatch.get(lo.matchId) ?? [];
      list.push(lo);
      lockedByMatch.set(lo.matchId, list);
    }

    const bundles: PersistedMatchRecoveryBundle[] = activeRows.map((row) => {
      const latestSnap = latestSnapshotByMatch.get(row.id);
      const lockedRows = lockedByMatch.get(row.id) ?? [];

      return {
        match: {
          id: row.id,
          roomId: row.roomId,
          roomCode: row.roomCode,
          status: row.status,
          currentRound: row.currentRound,
          currentPhase: row.currentPhase,
          phaseEndsAt: row.phaseEndsAt,
          mapSize: row.mapSize,
          mapSeed: row.mapSeed,
          rngSeed: row.rngSeed,
          config: row.configJson,
          mapSnapshot: row.mapSnapshotJson,
          stalemateCounter: row.stalemateCounter,
          winnerWarlordIds: row.winnerWarlordsJson,
          finishReason: row.finishReason,
          finishedAt: row.finishedAt,
          players: playersByMatch.get(row.id) ?? [],
        },
        latestSnapshot: latestSnap
          ? {
              roundNumber: latestSnap.roundNumber,
              endState: latestSnap.endStateJson as unknown as SerializedMatchState,
              resolution: latestSnap.resolutionJson,
            }
          : null,
        lockedOrdersForCurrentRound: lockedRows.map((lo) => ({
          roundNumber: lo.roundNumber,
          warlordId: lo.warlordId,
          orders: lo.ordersJson as Order[],
          buildProvinces: lo.buildProvinces,
          lockedAt: lo.lockedAt,
          wasAfk: lo.wasAfk,
        })),
      };
    });

    return bundles;
  }

  public async upsertLockedOrders(input: UpsertLockedOrdersInput): Promise<void> {
    const buildProvinces = [...(input.buildProvinces ?? [])];
    await this.db
      .insert(roundOrders)
      .values({
        matchId: input.matchId,
        roundNumber: input.roundNumber,
        warlordId: input.warlordId,
        ordersJson: [...input.orders],
        buildProvinces,
        lockedAt: input.lockedAt,
        wasAfk: input.wasAfk ?? false,
      })
      .onConflictDoUpdate({
        target: [roundOrders.matchId, roundOrders.roundNumber, roundOrders.warlordId],
        set: {
          ordersJson: [...input.orders],
          buildProvinces,
          lockedAt: input.lockedAt,
          wasAfk: input.wasAfk ?? false,
        },
      });
  }

  public async persistRoundTransition(input: PersistRoundTransitionInput): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(roundSnapshots)
        .values({
          matchId: input.matchId,
          roundNumber: input.roundNumber,
          startStateJson: input.startState as unknown as Record<string, unknown>,
          resolutionJson: input.resolution,
          endStateJson: input.endState as unknown as Record<string, unknown>,
        })
        .onConflictDoUpdate({
          target: [roundSnapshots.matchId, roundSnapshots.roundNumber],
          set: {
            startStateJson: input.startState as unknown as Record<string, unknown>,
            resolutionJson: input.resolution,
            endStateJson: input.endState as unknown as Record<string, unknown>,
          },
        });

      await tx
        .update(matches)
        .set({
          currentRound: input.nextRound,
          currentPhase: input.nextPhase,
          phaseEndsAt: input.phaseEndsAt,
          stalemateCounter: input.stalemateCounter,
        })
        .where(eq(matches.id, input.matchId));

      for (const player of input.players) {
        await tx
          .update(matchPlayers)
          .set({
            status: player.status,
            relicBagJson: [...player.relicBag] as RelicType[],
            consecutiveAfkRounds: player.consecutiveAfkRounds,
          })
          .where(
            and(
              eq(matchPlayers.matchId, input.matchId),
              eq(matchPlayers.warlordId, player.warlordId as WarlordId),
            ),
          );
      }
    });
  }

  public async persistMatchPhaseUpdate(input: PersistMatchPhaseUpdateInput): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(matches)
        .set({
          currentRound: input.currentRound,
          currentPhase: input.currentPhase,
          phaseEndsAt: input.phaseEndsAt,
        })
        .where(eq(matches.id, input.matchId));

      for (const player of input.players) {
        await tx
          .update(matchPlayers)
          .set({
            status: player.status,
            relicBagJson: [...player.relicBag] as RelicType[],
            consecutiveAfkRounds: player.consecutiveAfkRounds,
          })
          .where(
            and(
              eq(matchPlayers.matchId, input.matchId),
              eq(matchPlayers.warlordId, player.warlordId as WarlordId),
            ),
          );
      }

      if (input.latestState) {
        const [latest] = await tx
          .select({ id: roundSnapshots.id })
          .from(roundSnapshots)
          .where(eq(roundSnapshots.matchId, input.matchId))
          .orderBy(desc(roundSnapshots.roundNumber))
          .limit(1);
        if (latest) {
          await tx
            .update(roundSnapshots)
            .set({
              endStateJson: input.latestState as unknown as Record<string, unknown>,
            })
            .where(eq(roundSnapshots.id, latest.id));
        }
      }
    });
  }

  public async persistMatchFinished(input: PersistMatchFinishedInput): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(matches)
        .set({
          status: input.status,
          finishReason: input.finishReason,
          winnerWarlordsJson: [...input.winnerWarlordIds],
          finishedAt: input.finishedAt,
          phaseEndsAt: null,
        })
        .where(eq(matches.id, input.matchId));

      for (const player of input.players) {
        await tx
          .update(matchPlayers)
          .set({
            status: player.status,
            relicBagJson: [...player.relicBag] as RelicType[],
            consecutiveAfkRounds: player.consecutiveAfkRounds,
          })
          .where(
            and(
              eq(matchPlayers.matchId, input.matchId),
              eq(matchPlayers.warlordId, player.warlordId as WarlordId),
            ),
          );
      }

      if (input.finalState) {
        const [latest] = await tx
          .select({ id: roundSnapshots.id })
          .from(roundSnapshots)
          .where(eq(roundSnapshots.matchId, input.matchId))
          .orderBy(desc(roundSnapshots.roundNumber))
          .limit(1);
        if (latest) {
          await tx
            .update(roundSnapshots)
            .set({
              endStateJson: input.finalState as unknown as Record<string, unknown>,
            })
            .where(eq(roundSnapshots.id, latest.id));
        }
      }
    });
  }

  public async listRoundSnapshots(
    matchId: string,
  ): Promise<readonly PersistedRoundSnapshotRecord[]> {
    const rows = await this.db
      .select()
      .from(roundSnapshots)
      .where(eq(roundSnapshots.matchId, matchId))
      .orderBy(asc(roundSnapshots.roundNumber));

    return rows.map((row) => ({
      roundNumber: row.roundNumber,
      startState: row.startStateJson as unknown as SerializedMatchState,
      resolution: row.resolutionJson,
      endState: row.endStateJson as unknown as SerializedMatchState,
      createdAt: row.createdAt,
    }));
  }

  public async findRoundSnapshot(
    matchId: string,
    roundNumber: number,
  ): Promise<PersistedRoundSnapshotRecord | null> {
    const [row] = await this.db
      .select()
      .from(roundSnapshots)
      .where(and(eq(roundSnapshots.matchId, matchId), eq(roundSnapshots.roundNumber, roundNumber)))
      .limit(1);

    if (!row) return null;
    return {
      roundNumber: row.roundNumber,
      startState: row.startStateJson as unknown as SerializedMatchState,
      resolution: row.resolutionJson,
      endState: row.endStateJson as unknown as SerializedMatchState,
      createdAt: row.createdAt,
    };
  }

  public async listMatchesByUser(
    userId: string,
    page: number,
    limit: number,
  ): Promise<{ readonly items: readonly UserMatchHistoryItem[]; readonly total: number }> {
    const [countRow] = await this.db
      .select({ total: count() })
      .from(matchPlayers)
      .where(eq(matchPlayers.userId, userId));

    const total = Number(countRow?.total ?? 0);
    const offset = (page - 1) * limit;

    const rows = await this.db
      .select({
        matchId: matches.id,
        mapSize: matches.mapSize,
        myWarlordId: matchPlayers.warlordId,
        status: matches.status,
        currentRound: matches.currentRound,
        winnerWarlordsJson: matches.winnerWarlordsJson,
        createdAt: matches.createdAt,
        finishedAt: matches.finishedAt,
      })
      .from(matchPlayers)
      .innerJoin(matches, eq(matchPlayers.matchId, matches.id))
      .where(eq(matchPlayers.userId, userId))
      .orderBy(desc(matches.createdAt), desc(matches.id))
      .limit(limit)
      .offset(offset);

    const items: UserMatchHistoryItem[] = rows.map((row) => ({
      matchId: row.matchId,
      mapSize: row.mapSize,
      myWarlordId: row.myWarlordId,
      status: row.status,
      totalRounds: row.currentRound,
      isWinner: row.winnerWarlordsJson.includes(row.myWarlordId),
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    }));

    return { items, total };
  }
}
