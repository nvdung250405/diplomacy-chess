import type { RoundResolution, WarlordId } from "@diplomacy-chess/game-core";
import type {
  MatchRepository,
  PersistMatchFinishedInput,
  PersistMatchPhaseUpdateInput,
  PersistRoundTransitionInput,
  UpsertLockedOrdersInput,
} from "../match-runtime/ports.js";
import type {
  PersistedLockedOrderRecord,
  PersistedMatchRecord,
  PersistedMatchRecoveryBundle,
  PersistedRoundSnapshotRecord,
  SerializedMatchState,
  UserMatchHistoryItem,
} from "../match-runtime/types.js";

export interface StoredSnapshotRecord {
  readonly roundNumber: number;
  readonly startState: SerializedMatchState;
  readonly resolution: RoundResolution;
  readonly endState: SerializedMatchState;
  readonly createdAt: Date;
}

/**
 * Shared in-memory store connecting InMemoryLobbyRepository (match creation)
 * and InMemoryMatchRepository (runtime persistence & crash recovery tests).
 */
export class InMemoryMatchStore {
  public readonly matches = new Map<string, PersistedMatchRecord>();
  public readonly snapshotsByMatchId = new Map<string, StoredSnapshotRecord[]>();
  // key: `${matchId}:${roundNumber}:${warlordId}`
  public readonly lockedOrders = new Map<string, PersistedLockedOrderRecord>();
}

function orderKey(matchId: string, roundNumber: number, warlordId: WarlordId): string {
  return `${matchId}:${roundNumber}:${warlordId}`;
}

export class InMemoryMatchRepository implements MatchRepository {
  private readonly store: InMemoryMatchStore;

  constructor(store: InMemoryMatchStore = new InMemoryMatchStore()) {
    this.store = store;
  }

  public getStore(): InMemoryMatchStore {
    return this.store;
  }

  public async findMatchById(matchId: string): Promise<PersistedMatchRecord | null> {
    const found = this.store.matches.get(matchId);
    return found ? structuredClone(found) : null;
  }

  public async listActiveMatchesForRecovery(): Promise<readonly PersistedMatchRecoveryBundle[]> {
    const bundles: PersistedMatchRecoveryBundle[] = [];

    for (const match of this.store.matches.values()) {
      if (match.status !== "ACTIVE") continue;

      const snapshots = this.store.snapshotsByMatchId.get(match.id) ?? [];
      const latest = snapshots.length > 0 ? snapshots[snapshots.length - 1] : undefined;

      const prefix = `${match.id}:${match.currentRound}:`;
      const lockedOrdersForCurrentRound: PersistedLockedOrderRecord[] = [];
      for (const [key, record] of this.store.lockedOrders.entries()) {
        if (key.startsWith(prefix) && record.lockedAt !== null) {
          lockedOrdersForCurrentRound.push(structuredClone(record));
        }
      }

      bundles.push({
        match: structuredClone(match),
        latestSnapshot: latest
          ? {
              roundNumber: latest.roundNumber,
              endState: structuredClone(latest.endState),
              resolution: structuredClone(latest.resolution),
            }
          : null,
        lockedOrdersForCurrentRound,
      });
    }

    return bundles;
  }

  public async upsertLockedOrders(input: UpsertLockedOrdersInput): Promise<void> {
    const key = orderKey(input.matchId, input.roundNumber, input.warlordId);
    this.store.lockedOrders.set(key, {
      roundNumber: input.roundNumber,
      warlordId: input.warlordId,
      orders: structuredClone([...input.orders]),
      buildProvinces: [...(input.buildProvinces ?? [])],
      lockedAt: input.lockedAt ? new Date(input.lockedAt.getTime()) : null,
      wasAfk: input.wasAfk ?? false,
    });
  }

  public async persistRoundTransition(input: PersistRoundTransitionInput): Promise<void> {
    const match = this.store.matches.get(input.matchId);
    if (!match) return;

    const snapshots = this.store.snapshotsByMatchId.get(input.matchId) ?? [];
    const idx = snapshots.findIndex((s) => s.roundNumber === input.roundNumber);
    const snapshotRecord: StoredSnapshotRecord = {
      roundNumber: input.roundNumber,
      startState: structuredClone(input.startState),
      resolution: structuredClone(input.resolution),
      endState: structuredClone(input.endState),
      createdAt: new Date(),
    };
    if (idx >= 0) {
      snapshots[idx] = snapshotRecord;
    } else {
      snapshots.push(snapshotRecord);
      snapshots.sort((a, b) => a.roundNumber - b.roundNumber);
    }
    this.store.snapshotsByMatchId.set(input.matchId, snapshots);

    this.store.matches.set(input.matchId, {
      ...match,
      currentRound: input.nextRound,
      currentPhase: input.nextPhase,
      phaseEndsAt: input.phaseEndsAt ? new Date(input.phaseEndsAt.getTime()) : null,
      stalemateCounter: input.stalemateCounter,
      players: structuredClone([...input.players]),
    });
  }

  public async persistMatchPhaseUpdate(input: PersistMatchPhaseUpdateInput): Promise<void> {
    const match = this.store.matches.get(input.matchId);
    if (!match) return;

    this.store.matches.set(input.matchId, {
      ...match,
      currentRound: input.currentRound,
      currentPhase: input.currentPhase,
      phaseEndsAt: input.phaseEndsAt ? new Date(input.phaseEndsAt.getTime()) : null,
      players: structuredClone([...input.players]),
    });

    if (input.latestState) {
      const snapshots = this.store.snapshotsByMatchId.get(input.matchId);
      if (snapshots && snapshots.length > 0) {
        const lastIdx = snapshots.length - 1;
        const last = snapshots[lastIdx];
        if (last) {
          snapshots[lastIdx] = {
            ...last,
            endState: structuredClone(input.latestState),
          };
        }
      }
    }
  }

  public async persistMatchFinished(input: PersistMatchFinishedInput): Promise<void> {
    const match = this.store.matches.get(input.matchId);
    if (!match) return;

    this.store.matches.set(input.matchId, {
      ...match,
      status: input.status,
      finishReason: input.finishReason,
      winnerWarlordIds: [...input.winnerWarlordIds],
      finishedAt: new Date(input.finishedAt.getTime()),
      phaseEndsAt: null,
      players: structuredClone([...input.players]),
    });

    if (input.finalState) {
      const snapshots = this.store.snapshotsByMatchId.get(input.matchId);
      if (snapshots && snapshots.length > 0) {
        const lastIdx = snapshots.length - 1;
        const last = snapshots[lastIdx];
        if (last) {
          snapshots[lastIdx] = {
            ...last,
            endState: structuredClone(input.finalState),
          };
        }
      }
    }
  }

  public async listRoundSnapshots(
    matchId: string,
  ): Promise<readonly PersistedRoundSnapshotRecord[]> {
    const snapshots = this.store.snapshotsByMatchId.get(matchId) ?? [];
    return [...snapshots]
      .sort((a, b) => a.roundNumber - b.roundNumber)
      .map((snap) => structuredClone(snap));
  }

  public async findRoundSnapshot(
    matchId: string,
    roundNumber: number,
  ): Promise<PersistedRoundSnapshotRecord | null> {
    const snapshots = this.store.snapshotsByMatchId.get(matchId) ?? [];
    const found = snapshots.find((s) => s.roundNumber === roundNumber);
    return found ? structuredClone(found) : null;
  }

  public async listMatchesByUser(
    userId: string,
    page: number,
    limit: number,
  ): Promise<{ readonly items: readonly UserMatchHistoryItem[]; readonly total: number }> {
    const rows: Array<{ sortMs: number; item: UserMatchHistoryItem }> = [];

    for (const match of this.store.matches.values()) {
      const player = match.players.find((p) => p.userId === userId);
      if (!player) continue;

      const createdAtDate = match.createdAt ?? new Date(0);
      const snapshots = this.store.snapshotsByMatchId.get(match.id) ?? [];
      const totalRounds = Math.max(match.currentRound, snapshots.length);

      rows.push({
        sortMs: createdAtDate.getTime(),
        item: {
          matchId: match.id,
          mapSize: match.mapSize,
          myWarlordId: player.warlordId,
          status: match.status,
          totalRounds,
          isWinner: match.winnerWarlordIds.includes(player.warlordId),
          createdAt: createdAtDate.toISOString(),
          finishedAt: match.finishedAt ? match.finishedAt.toISOString() : null,
        },
      });
    }

    rows.sort((a, b) => b.sortMs - a.sortMs || b.item.matchId.localeCompare(a.item.matchId));
    const total = rows.length;
    const offset = (page - 1) * limit;
    const items = rows.slice(offset, offset + limit).map((r) => r.item);
    return { items, total };
  }
}
