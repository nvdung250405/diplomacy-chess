import type {
  ChatChannelSummary,
  FinishReason,
  Order,
  PhaseType,
  PlayerScopedMatchState,
  RoundResolution,
  WarlordId,
} from "@diplomacy-chess/game-core";
import type {
  MatchFinishedEventPayload,
  MatchPlayerRuntime,
  PersistedMatchPlayerRecord,
  PersistedMatchRecord,
  PersistedMatchRecoveryBundle,
  PersistedRoundSnapshotRecord,
  SerializedMatchState,
  UserMatchHistoryItem,
} from "./types.js";

export type TimerHandle = unknown;

export interface Clock {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export interface UpsertLockedOrdersInput {
  readonly matchId: string;
  readonly roundNumber: number;
  readonly warlordId: WarlordId;
  readonly orders: readonly Order[];
  readonly buildProvinces?: readonly string[];
  readonly lockedAt: Date | null;
  readonly wasAfk?: boolean;
}

export interface PersistRoundTransitionInput {
  readonly matchId: string;
  readonly roundNumber: number;
  readonly startState: SerializedMatchState;
  readonly resolution: RoundResolution;
  readonly endState: SerializedMatchState;
  readonly nextRound: number;
  readonly nextPhase: PhaseType;
  readonly phaseEndsAt: Date | null;
  readonly stalemateCounter: number;
  readonly players: readonly PersistedMatchPlayerRecord[];
}

export interface PersistMatchPhaseUpdateInput {
  readonly matchId: string;
  readonly currentRound: number;
  readonly currentPhase: PhaseType;
  readonly phaseEndsAt: Date | null;
  readonly players: readonly PersistedMatchPlayerRecord[];
  readonly latestState?: SerializedMatchState;
}

export interface PersistMatchFinishedInput {
  readonly matchId: string;
  readonly status: "FINISHED";
  readonly finishReason: FinishReason;
  readonly winnerWarlordIds: readonly WarlordId[];
  readonly finishedAt: Date;
  readonly players: readonly PersistedMatchPlayerRecord[];
  readonly finalState?: SerializedMatchState;
}

export interface MatchRepository {
  findMatchById(matchId: string): Promise<PersistedMatchRecord | null>;
  listActiveMatchesForRecovery(): Promise<readonly PersistedMatchRecoveryBundle[]>;
  upsertLockedOrders(input: UpsertLockedOrdersInput): Promise<void>;
  persistRoundTransition(input: PersistRoundTransitionInput): Promise<void>;
  persistMatchPhaseUpdate(input: PersistMatchPhaseUpdateInput): Promise<void>;
  persistMatchFinished(input: PersistMatchFinishedInput): Promise<void>;
  listRoundSnapshots(matchId: string): Promise<readonly PersistedRoundSnapshotRecord[]>;
  findRoundSnapshot(
    matchId: string,
    roundNumber: number,
  ): Promise<PersistedRoundSnapshotRecord | null>;
  listMatchesByUser(
    userId: string,
    page: number,
    limit: number,
  ): Promise<{ readonly items: readonly UserMatchHistoryItem[]; readonly total: number }>;
}

export type ChatChannelsLoader = (
  matchId: string,
  viewerUserId: string,
) => Promise<readonly ChatChannelSummary[]>;

export type BatchChatChannelsLoader = (
  matchId: string,
  viewerUserIds: readonly string[],
) => Promise<ReadonlyMap<string, readonly ChatChannelSummary[]>>;

export interface OrderLockProgressPayload {
  readonly round: number;
  readonly lockedCount: number;
  readonly activeCount: number;
}

export interface PhaseChangedEventPayload {
  readonly matchId: string;
  readonly round: number;
  readonly phase: PhaseType;
  readonly phaseEndsAt: string | null;
  readonly serverTime: string;
  readonly state: PlayerScopedMatchState;
}

export interface PhaseResolvedEventPayload {
  readonly matchId: string;
  readonly round: number;
  readonly resolution: RoundResolution;
}

export interface MatchEventBroadcaster {
  emitMatchStateToUser(matchId: string, userId: string, state: PlayerScopedMatchState): void;
  emitOrderLockProgress(matchId: string, payload: OrderLockProgressPayload): void;
  emitPhaseChangedToUser(matchId: string, userId: string, payload: PhaseChangedEventPayload): void;
  emitPhaseResolvedToUser(matchId: string, userId: string, payload: PhaseResolvedEventPayload): void;
  emitMatchFinished(matchId: string, payload: MatchFinishedEventPayload): void;
}

export interface ChatMatchHook {
  onMatchStarted(matchId: string, players: readonly MatchPlayerRuntime[]): Promise<void> | void;
  onPlayerEliminated(
    matchId: string,
    userId: string,
    warlordId: WarlordId,
  ): Promise<void> | void;
  onMatchFinished(matchId: string): Promise<void> | void;
}

export class NoOpChatMatchHook implements ChatMatchHook {
  public onMatchStarted(): void {
    // No-op until Milestone 4 wires diplomacy-chat
  }
  public onPlayerEliminated(): void {
    // No-op until Milestone 4 wires diplomacy-chat
  }
  public onMatchFinished(): void {
    // No-op until Milestone 4 wires diplomacy-chat
  }
}

export class NoOpMatchBroadcaster implements MatchEventBroadcaster {
  public emitMatchStateToUser(): void {
    // No-op when Socket.IO is not attached
  }
  public emitOrderLockProgress(): void {
    // No-op when Socket.IO is not attached
  }
  public emitPhaseChangedToUser(): void {
    // No-op when Socket.IO is not attached
  }
  public emitPhaseResolvedToUser(): void {
    // No-op when Socket.IO is not attached
  }
  public emitMatchFinished(): void {
    // No-op when Socket.IO is not attached
  }
}
