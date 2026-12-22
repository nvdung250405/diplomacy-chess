import {
  OrderInputSchema,
  applyAfkSurrender,
  applyBuildDisband,
  applyPreAdjudicationBuilds,
  createRelicPlugin,
  evaluateAfkStatus,
  evaluateMatchEnd,
  getPendingBuildDelta,
  getValidSpawnProvinces,
  getVoteDrawThreshold,
  mulberry32,
  resolveOrders,
  validateBuildDisband,
  validatePartialBuildSelection,
  validatePath,
  type ChatChannelSummary,
  type CityOwnershipState,
  type FinishReason,
  type MapSnapshotV25,
  type MatchConfig,
  type Order,
  type Phase1Duration,
  type PlayerScopedMatchState,
  type RelicType,
  type RoundResolution,
  type UnitState,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import {
  NoOpChatMatchHook,
  NoOpMatchBroadcaster,
  type BatchChatChannelsLoader,
  type ChatChannelsLoader,
  type ChatMatchHook,
  type Clock,
  type MatchEventBroadcaster,
  type MatchRepository,
  type TimerHandle,
} from "./ports.js";
import {
  buildCoreGameState,
  getActiveNonAfkPlayers,
  getDisplayNameForPlayer,
  getLockProgress,
  projectPlayerScopedState,
  projectRoundResolutionForViewer,
} from "./projection.js";
import { SystemClock } from "./clock.js";
import type {
  FinalStandingItem,
  FullMatchRuntimeState,
  MatchFinishedEventPayload,
  MatchPlayerRuntime,
  MatchSocketErrorCode,
  PersistedMatchPlayerRecord,
  PersistedMatchRecord,
  RevealedIdentityItem,
  SerializedMatchState,
  StartedMatchContext,
} from "./types.js";

const RELIC_TYPES: readonly RelicType[] = ["IRON_HORSE", "MAGIC_CROSSBOW", "CO_LOA_SEAL"];
const CRASH_RECOVERY_GRACE_MS = 15_000;
const DEFAULT_FINISHED_MATCH_EVICTION_TTL_MS = 5 * 60 * 1000;

const PHASE_1_DURATION_MS: Readonly<Record<Exclude<Phase1Duration, "UNLIMITED">, number>> = {
  "90S": 90_000,
  "3M": 180_000,
  "5M": 300_000,
  "10M": 600_000,
  "15M": 900_000,
};

export class MatchRuntimeError extends Error {
  public readonly statusCode: number;
  public readonly code: MatchSocketErrorCode;

  constructor(statusCode: number, code: MatchSocketErrorCode, message: string) {
    super(message);
    this.name = "MatchRuntimeError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function computePhase1DurationMs(duration: Phase1Duration): number | null {
  if (duration === "UNLIMITED") return null;
  return PHASE_1_DURATION_MS[duration];
}

function serializeMatchState(match: FullMatchRuntimeState): SerializedMatchState {
  return {
    units: match.units.map((u) => ({ ...u })),
    cities: match.cities.map((c) => ({ ...c })),
    dynamicRelicDrops: match.dynamicRelicDrops.map((d) => ({ ...d })),
    eliminatedWarlords: [...match.eliminatedWarlords],
    stalemateCounter: match.stalemateCounter,
    presetCityRelics: { ...match.presetCityRelics },
    lastRoundResolution: match.lastRoundResolution,
  };
}

function toPersistedPlayers(players: readonly MatchPlayerRuntime[]): PersistedMatchPlayerRecord[] {
  return players.map((p) => ({
    userId: p.userId,
    username: p.username,
    warlordId: p.warlordId,
    status: p.status,
    relicBag: [...p.relicBag],
    consecutiveAfkRounds: p.consecutiveAfkRounds,
    isHost: p.isHost,
  }));
}

function initializeBoardFromMap(
  mapSnapshot: MapSnapshotV25,
  playerWarlords: readonly WarlordId[],
  config: MatchConfig,
  rngSeed: number,
): {
  units: UnitState[];
  cities: CityOwnershipState[];
  presetCityRelics: Record<string, RelicType>;
} {
  const activeSet = new Set<WarlordId>(playerWarlords);
  const units: UnitState[] = [];
  const cities: CityOwnershipState[] = [];
  const presetCityRelics: Record<string, RelicType> = {};
  const rng = mulberry32(rngSeed);

  for (const prov of mapSnapshot.provinces) {
    if (prov.sc === "none") continue;

    const isPlayerHome =
      (prov.sc === "capital" || prov.sc === "home") &&
      prov.homeFaction !== null &&
      activeSet.has(prov.homeFaction);

    if (isPlayerHome && prov.homeFaction !== null) {
      units.push({
        provinceId: prov.id,
        warlordId: prov.homeFaction,
      });
      cities.push({
        provinceId: prov.id,
        ownerWarlordId: prov.homeFaction,
        relicClaimed: true,
        revealedRelic: null,
      });
    } else {
      let revealedRelic: RelicType | null = null;
      if (config.revealCityRelics && config.relicMode !== "OFF") {
        const picked = RELIC_TYPES[Math.floor(rng() * RELIC_TYPES.length)] ?? "IRON_HORSE";
        presetCityRelics[prov.id] = picked;
        revealedRelic = picked;
      }
      cities.push({
        provinceId: prov.id,
        ownerWarlordId: null,
        relicClaimed: false,
        revealedRelic,
      });
    }
  }

  return { units, cities, presetCityRelics };
}

function computePlayersRequiringBuild(match: FullMatchRuntimeState): MatchPlayerRuntime[] {
  const coreState = buildCoreGameState(match);
  return match.players.filter((player) => {
    if (player.status !== "ALIVE") return false;
    const delta = getPendingBuildDelta(coreState, player.warlordId);
    if (delta < 0) return true;
    if (delta > 0) {
      return getValidSpawnProvinces(coreState, player.warlordId).length > 0;
    }
    return false;
  });
}

export interface MatchRuntimeServiceOptions {
  readonly repository: MatchRepository;
  readonly broadcaster?: MatchEventBroadcaster;
  readonly clock?: Clock;
  readonly chatHook?: ChatMatchHook;
  readonly chatChannelsLoader?: ChatChannelsLoader;
  readonly batchChatChannelsLoader?: BatchChatChannelsLoader;
  readonly finishedMatchEvictionTtlMs?: number;
}

export class MatchRuntimeService {
  private readonly repo: MatchRepository;
  private broadcaster: MatchEventBroadcaster;
  private readonly clock: Clock;
  private chatHook: ChatMatchHook;
  private chatChannelsLoader: ChatChannelsLoader | null;
  private batchChatChannelsLoader: BatchChatChannelsLoader | null;
  private readonly finishedMatchEvictionTtlMs: number;

  private readonly activeMatches = new Map<string, FullMatchRuntimeState>();
  private readonly timers = new Map<string, TimerHandle>();
  private readonly evictionTimers = new Map<string, TimerHandle>();
  private readonly matchLocks = new Map<string, Promise<void>>();
  private readonly activeLockCounts = new Map<string, number>();

  constructor(options: MatchRuntimeServiceOptions) {
    this.repo = options.repository;
    this.broadcaster = options.broadcaster ?? new NoOpMatchBroadcaster();
    this.clock = options.clock ?? new SystemClock();
    this.chatHook = options.chatHook ?? new NoOpChatMatchHook();
    this.chatChannelsLoader = options.chatChannelsLoader ?? null;
    this.batchChatChannelsLoader = options.batchChatChannelsLoader ?? null;
    this.finishedMatchEvictionTtlMs = Math.max(
      0,
      options.finishedMatchEvictionTtlMs ?? DEFAULT_FINISHED_MATCH_EVICTION_TTL_MS,
    );
  }

  public setBroadcaster(broadcaster: MatchEventBroadcaster): void {
    this.broadcaster = broadcaster;
  }

  public setChatHook(chatHook: ChatMatchHook): void {
    this.chatHook = chatHook;
  }

  public setChatChannelsLoader(loader: ChatChannelsLoader): void {
    this.chatChannelsLoader = loader;
  }

  public setBatchChatChannelsLoader(loader: BatchChatChannelsLoader): void {
    this.batchChatChannelsLoader = loader;
  }

  private async withMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.matchLocks.get(matchId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    this.matchLocks.set(matchId, chained);
    this.activeLockCounts.set(matchId, (this.activeLockCounts.get(matchId) ?? 0) + 1);

    await prev;
    try {
      return await fn();
    } finally {
      const remaining = (this.activeLockCounts.get(matchId) ?? 1) - 1;
      if (remaining <= 0) {
        this.activeLockCounts.delete(matchId);
      } else {
        this.activeLockCounts.set(matchId, remaining);
      }
      release();
      if (this.matchLocks.get(matchId) === chained) {
        this.matchLocks.delete(matchId);
      }
    }
  }

  private async loadChatChannels(
    matchId: string,
    viewerUserId: string,
  ): Promise<readonly ChatChannelSummary[]> {
    if (!this.chatChannelsLoader) return [];
    return this.chatChannelsLoader(matchId, viewerUserId);
  }

  private async loadChatChannelsBatch(
    matchId: string,
    players: readonly MatchPlayerRuntime[],
  ): Promise<ReadonlyMap<string, readonly ChatChannelSummary[]>> {
    if (this.batchChatChannelsLoader) {
      return this.batchChatChannelsLoader(
        matchId,
        players.map((p) => p.userId),
      );
    }
    const result = new Map<string, readonly ChatChannelSummary[]>();
    if (!this.chatChannelsLoader) return result;
    for (const player of players) {
      result.set(player.userId, await this.chatChannelsLoader(matchId, player.userId));
    }
    return result;
  }

  public dispose(): void {
    for (const handle of this.timers.values()) {
      this.clock.clearTimeout(handle);
    }
    this.timers.clear();
    for (const handle of this.evictionTimers.values()) {
      this.clock.clearTimeout(handle);
    }
    this.evictionTimers.clear();
  }

  private clearEvictionTimer(matchId: string): void {
    const handle = this.evictionTimers.get(matchId);
    if (handle !== undefined) {
      this.clock.clearTimeout(handle);
      this.evictionTimers.delete(matchId);
    }
  }

  private scheduleEviction(matchId: string): void {
    this.clearEvictionTimer(matchId);
    const handle = this.clock.setTimeout(() => {
      this.evictionTimers.delete(matchId);
      this.activeMatches.delete(matchId);
      if (!this.activeLockCounts.has(matchId)) {
        this.matchLocks.delete(matchId);
      }
    }, this.finishedMatchEvictionTtlMs);
    this.evictionTimers.set(matchId, handle);
  }

  private clearTimer(matchId: string): void {
    const handle = this.timers.get(matchId);
    if (handle !== undefined) {
      this.clock.clearTimeout(handle);
      this.timers.delete(matchId);
    }
  }

  private scheduleTimer(matchId: string, delayMs: number, onExpire: () => Promise<void>): void {
    this.clearTimer(matchId);
    const handle = this.clock.setTimeout(() => {
      this.timers.delete(matchId);
      void onExpire().catch((err: unknown) => {
        console.error(`[match-runtime] timer error for match ${matchId}:`, err);
      });
    }, Math.max(0, delayMs));
    this.timers.set(matchId, handle);
  }

  private hydrateFromPersistedRecord(
    record: PersistedMatchRecord,
    snapshotEndState?: SerializedMatchState | null,
    lastResolution?: RoundResolution | null,
  ): FullMatchRuntimeState {
    const players: MatchPlayerRuntime[] = record.players.map((p) => ({
      userId: p.userId,
      username: p.username,
      warlordId: p.warlordId,
      status: p.status,
      relicBag: [...p.relicBag],
      consecutiveAfkRounds: p.consecutiveAfkRounds,
      isHost: p.isHost,
    }));

    let units: UnitState[];
    let cities: CityOwnershipState[];
    let dynamicRelicDrops: { provinceId: string; spawnedRound: number }[];
    let eliminatedWarlords: WarlordId[];
    let stalemateCounter: number;
    let presetCityRelics: Record<string, RelicType>;

    if (snapshotEndState) {
      units = snapshotEndState.units.map((u) => ({ ...u }));
      cities = snapshotEndState.cities.map((c) => ({ ...c }));
      dynamicRelicDrops = snapshotEndState.dynamicRelicDrops.map((d) => ({ ...d }));
      eliminatedWarlords = [...snapshotEndState.eliminatedWarlords];
      stalemateCounter = snapshotEndState.stalemateCounter;
      presetCityRelics = snapshotEndState.presetCityRelics
        ? { ...snapshotEndState.presetCityRelics }
        : {};
    } else {
      const initialized = initializeBoardFromMap(
        record.mapSnapshot,
        players.map((p) => p.warlordId),
        record.config,
        record.rngSeed,
      );
      units = initialized.units;
      cities = initialized.cities;
      dynamicRelicDrops = [];
      eliminatedWarlords = players
        .filter((p) => p.status !== "ALIVE")
        .map((p) => p.warlordId);
      stalemateCounter = record.stalemateCounter;
      presetCityRelics = initialized.presetCityRelics;
    }

    return {
      matchId: record.id,
      roomCode: record.roomCode,
      status: record.status,
      currentRound: record.currentRound,
      currentPhase: record.currentPhase,
      phaseEndsAt: record.phaseEndsAt ? new Date(record.phaseEndsAt.getTime()) : null,
      mapSize: record.mapSize,
      mapSeed: record.mapSeed,
      rngSeed: record.rngSeed,
      config: record.config,
      mapSnapshot: record.mapSnapshot,
      units,
      cities,
      dynamicRelicDrops,
      eliminatedWarlords,
      stalemateCounter,
      presetCityRelics,
      players,
      draftOrdersByWarlord: new Map(),
      lockedWarlords: new Set(),
      savedInRoundWarlords: new Set(),
      drawVotes: new Map(),
      buildSubmissions: new Map(),
      lastRoundResolution: lastResolution ?? snapshotEndState?.lastRoundResolution ?? null,
      winnerWarlordIds: [...record.winnerWarlordIds],
      finishReason: record.finishReason,
      finishedAt: record.finishedAt ? new Date(record.finishedAt.getTime()) : null,
      resolving: false,
    };
  }

  public async registerNewMatch(context: StartedMatchContext): Promise<FullMatchRuntimeState> {
    return this.withMatchLock(context.matchId, async () => {
      this.clearEvictionTimer(context.matchId);
      const initialized = initializeBoardFromMap(
        context.mapSnapshot,
        context.players.map((p) => p.warlordId),
        context.config,
        context.rngSeed,
      );

      const players: MatchPlayerRuntime[] = context.players.map((p) => ({
        userId: p.userId,
        username: p.username,
        warlordId: p.warlordId,
        status: "ALIVE",
        relicBag: [],
        consecutiveAfkRounds: 0,
        isHost: p.isHost,
      }));

      const durationMs = computePhase1DurationMs(context.config.phase1Duration);
      const phaseEndsAt =
        context.phaseEndsAt ?? (durationMs !== null ? new Date(this.clock.now() + durationMs) : null);

      const match: FullMatchRuntimeState = {
        matchId: context.matchId,
        roomCode: context.roomCode,
        status: "ACTIVE",
        currentRound: 1,
        currentPhase: "PHASE_1_ACTION",
        phaseEndsAt,
        mapSize: context.mapSize,
        mapSeed: context.mapSeed,
        rngSeed: context.rngSeed,
        config: context.config,
        mapSnapshot: context.mapSnapshot,
        units: initialized.units,
        cities: initialized.cities,
        dynamicRelicDrops: [],
        eliminatedWarlords: [],
        stalemateCounter: 0,
        presetCityRelics: initialized.presetCityRelics,
        players,
        draftOrdersByWarlord: new Map(),
        lockedWarlords: new Set(),
        savedInRoundWarlords: new Set(),
        drawVotes: new Map(),
        buildSubmissions: new Map(),
        lastRoundResolution: null,
        winnerWarlordIds: [],
        finishReason: null,
        finishedAt: null,
        resolving: false,
      };

      this.activeMatches.set(match.matchId, match);

      if (phaseEndsAt !== null) {
        const remainingMs = Math.max(0, phaseEndsAt.getTime() - this.clock.now());
        this.scheduleTimer(match.matchId, remainingMs, async () => {
          await this.resolveCurrentRound(match.matchId);
        });
      }

      await this.chatHook.onMatchStarted(match.matchId, match.players);
      return match;
    });
  }

  public async recoverActiveMatches(): Promise<number> {
    const bundles = await this.repo.listActiveMatchesForRecovery();
    let recoveredCount = 0;

    for (const bundle of bundles) {
      const match = this.hydrateFromPersistedRecord(
        bundle.match,
        bundle.latestSnapshot?.endState ?? null,
        bundle.latestSnapshot?.resolution ?? null,
      );

      // Restore locked orders persisted immediately on order:lock so nothing is lost
      for (const locked of bundle.lockedOrdersForCurrentRound) {
        if (locked.lockedAt === null) continue;
        match.draftOrdersByWarlord.set(
          locked.warlordId,
          locked.orders.map((o) => ({ ...o })),
        );
        if (locked.buildProvinces && locked.buildProvinces.length > 0) {
          match.buildSubmissions.set(locked.warlordId, [...locked.buildProvinces]);
        }
        match.lockedWarlords.add(locked.warlordId);
        match.savedInRoundWarlords.add(locked.warlordId);
      }

      this.activeMatches.set(match.matchId, match);

      if (match.currentPhase === "PHASE_1_ACTION") {
        if (match.phaseEndsAt !== null) {
          const remaining = match.phaseEndsAt.getTime() - this.clock.now();
          const delayMs = remaining <= 0 ? CRASH_RECOVERY_GRACE_MS : remaining;
          if (remaining <= 0) {
            match.phaseEndsAt = new Date(this.clock.now() + CRASH_RECOVERY_GRACE_MS);
          }
          this.scheduleTimer(match.matchId, delayMs, async () => {
            await this.resolveCurrentRound(match.matchId);
          });
        }
      } else if (match.currentPhase === "PHASE_2_BUILD_DISBAND") {
        const remaining = match.phaseEndsAt
          ? match.phaseEndsAt.getTime() - this.clock.now()
          : 0;
        const delayMs = remaining <= 0 ? CRASH_RECOVERY_GRACE_MS : remaining;
        if (remaining <= 0) {
          match.phaseEndsAt = new Date(this.clock.now() + CRASH_RECOVERY_GRACE_MS);
        }
        this.scheduleTimer(match.matchId, delayMs, async () => {
          await this.finalizeBuildDisbandPhase(match.matchId);
        });
      }

      recoveredCount += 1;
    }

    return recoveredCount;
  }

  private async getOrLoadMatch(matchId: string): Promise<FullMatchRuntimeState> {
    const hot = this.activeMatches.get(matchId);
    if (hot) return hot;

    const persisted = await this.repo.findMatchById(matchId);
    if (!persisted) {
      throw new MatchRuntimeError(404, "ERR_NOT_FOUND", `Match '${matchId}' not found.`);
    }

    const snapshots = await this.repo.listRoundSnapshots(matchId);
    const latestSnap = snapshots.length > 0 ? snapshots[snapshots.length - 1] : undefined;

    const hydrated = this.hydrateFromPersistedRecord(
      persisted,
      latestSnap?.endState ?? null,
      latestSnap?.resolution ?? null,
    );
    if (hydrated.status === "ACTIVE") {
      this.activeMatches.set(hydrated.matchId, hydrated);
    }
    return hydrated;
  }

  private assertMember(match: FullMatchRuntimeState, userId: string): MatchPlayerRuntime {
    const player = match.players.find((p) => p.userId === userId);
    if (!player) {
      throw new MatchRuntimeError(403, "ERR_FORBIDDEN", "You are not a participant in this match.");
    }
    return player;
  }

  private assertAlivePlayer(match: FullMatchRuntimeState, userId: string): MatchPlayerRuntime {
    const player = this.assertMember(match, userId);
    if (player.status !== "ALIVE") {
      throw new MatchRuntimeError(
        403,
        "ERR_FORBIDDEN_SPECTATOR",
        "Eliminated or surrendered players cannot perform this action.",
      );
    }
    return player;
  }

  public async getPlayerScopedState(
    matchId: string,
    viewerUserId: string,
  ): Promise<PlayerScopedMatchState> {
    const match = await this.getOrLoadMatch(matchId);
    this.assertMember(match, viewerUserId);
    const chatChannels = await this.loadChatChannels(matchId, viewerUserId);
    return projectPlayerScopedState(match, viewerUserId, this.clock.now(), chatChannels);
  }

  public async getMatchMap(matchId: string, viewerUserId: string): Promise<MapSnapshotV25> {
    const match = await this.getOrLoadMatch(matchId);
    this.assertMember(match, viewerUserId);
    return match.mapSnapshot;
  }

  public async getMatchForChat(matchId: string): Promise<FullMatchRuntimeState | null> {
    try {
      return await this.getOrLoadMatch(matchId);
    } catch (error) {
      if (error instanceof MatchRuntimeError && error.code === "ERR_NOT_FOUND") {
        return null;
      }
      throw error;
    }
  }

  public async getMatchForMember(
    matchId: string,
    viewerUserId: string,
  ): Promise<{ readonly match: FullMatchRuntimeState; readonly viewer: MatchPlayerRuntime }> {
    const match = await this.getOrLoadMatch(matchId);
    const viewer = this.assertMember(match, viewerUserId);
    return { match, viewer };
  }

  public getRuntimeSnapshotForTest(matchId: string): FullMatchRuntimeState | null {
    return this.activeMatches.get(matchId) ?? null;
  }

  private async emitMatchStateToAllUsers(match: FullMatchRuntimeState): Promise<void> {
    const nowMs = this.clock.now();
    const channelsByUser = await this.loadChatChannelsBatch(match.matchId, match.players);
    for (const player of match.players) {
      const chatChannels = channelsByUser.get(player.userId) ?? [];
      const scoped = projectPlayerScopedState(match, player.userId, nowMs, chatChannels);
      this.broadcaster.emitMatchStateToUser(match.matchId, player.userId, scoped);
    }
  }

  private async emitPhaseChangedToAllUsers(match: FullMatchRuntimeState): Promise<void> {
    const nowMs = this.clock.now();
    const serverTime = new Date(nowMs).toISOString();
    const phaseEndsAt = match.phaseEndsAt ? match.phaseEndsAt.toISOString() : null;
    const channelsByUser = await this.loadChatChannelsBatch(match.matchId, match.players);

    for (const player of match.players) {
      const chatChannels = channelsByUser.get(player.userId) ?? [];
      const state = projectPlayerScopedState(match, player.userId, nowMs, chatChannels);
      this.broadcaster.emitPhaseChangedToUser(match.matchId, player.userId, {
        matchId: match.matchId,
        round: match.currentRound,
        phase: match.currentPhase,
        phaseEndsAt,
        serverTime,
        state,
      });
    }
  }

  private buildMatchFinishedPayload(match: FullMatchRuntimeState): MatchFinishedEventPayload {
    const cityCounts = new Map<WarlordId, number>();
    for (const city of match.cities) {
      if (city.ownerWarlordId !== null) {
        cityCounts.set(city.ownerWarlordId, (cityCounts.get(city.ownerWarlordId) ?? 0) + 1);
      }
    }
    const unitCounts = new Map<WarlordId, number>();
    for (const unit of match.units) {
      unitCounts.set(unit.warlordId, (unitCounts.get(unit.warlordId) ?? 0) + 1);
    }

    const finalStandings: FinalStandingItem[] = [...match.players]
      .map((player) => ({
        warlordId: player.warlordId,
        displayName: getDisplayNameForPlayer(player, match.config, "FINISHED"),
        cityCount: cityCounts.get(player.warlordId) ?? 0,
        unitCount: unitCounts.get(player.warlordId) ?? 0,
        status: player.status,
      }))
      .sort((a, b) => b.cityCount - a.cityCount || b.unitCount - a.unitCount);

    const revealedIdentities: RevealedIdentityItem[] = match.players.map((p) => ({
      warlordId: p.warlordId,
      userId: p.userId,
      username: p.username,
    }));

    return {
      matchId: match.matchId,
      reason: match.finishReason ?? "LAST_SURVIVOR",
      winnerWarlordIds: [...match.winnerWarlordIds],
      finalStandings,
      revealedIdentities,
    };
  }

  private async finishMatch(
    match: FullMatchRuntimeState,
    reason: FinishReason,
    winnerWarlordIds: readonly WarlordId[],
  ): Promise<void> {
    this.clearTimer(match.matchId);
    const finishedAt = new Date(this.clock.now());
    match.status = "FINISHED";
    match.finishReason = reason;
    match.winnerWarlordIds = [...winnerWarlordIds];
    match.finishedAt = finishedAt;
    match.phaseEndsAt = null;

    await this.repo.persistMatchFinished({
      matchId: match.matchId,
      status: "FINISHED",
      finishReason: reason,
      winnerWarlordIds: [...winnerWarlordIds],
      finishedAt,
      players: toPersistedPlayers(match.players),
      finalState: serializeMatchState(match),
    });

    await this.chatHook.onMatchFinished(match.matchId);
    this.broadcaster.emitMatchFinished(match.matchId, this.buildMatchFinishedPayload(match));
    this.scheduleEviction(match.matchId);
  }

  public async saveDraftOrders(
    matchId: string,
    userId: string,
    round: number,
    rawOrders: unknown,
  ): Promise<PlayerScopedMatchState> {
    return this.withMatchLock(matchId, async () => {
      const match = await this.getOrLoadMatch(matchId);
      const player = this.assertAlivePlayer(match, userId);

      if (
        match.status !== "ACTIVE" ||
        match.currentPhase !== "PHASE_1_ACTION" ||
        match.currentRound !== round ||
        match.lockedWarlords.has(player.warlordId)
      ) {
        throw new MatchRuntimeError(
          409,
          "ERR_PHASE_LOCKED",
          "Orders cannot be modified in the current phase or while locked.",
        );
      }

      if (!Array.isArray(rawOrders)) {
        throw new MatchRuntimeError(400, "ERR_INVALID_ORDER", "Orders must be an array.");
      }

      const coreState = buildCoreGameState(match);
      const pendingBuildDelta = getPendingBuildDelta(coreState, player.warlordId);
      const markedForDisband =
        pendingBuildDelta < 0
          ? new Set(match.buildSubmissions.get(player.warlordId) ?? [])
          : null;
      const hooks = createRelicPlugin(match.config);
      const seenOrigins = new Set<string>();
      const authoritativeOrders: Order[] = [];

      for (const rawOrder of rawOrders) {
        // Strictly BOPLA-safe: OrderInputSchema forbids warlordId
        const parsed = OrderInputSchema.safeParse(rawOrder);
        if (!parsed.success) {
          throw new MatchRuntimeError(
            400,
            "ERR_INVALID_ORDER",
            "Invalid order payload (note: client must not send warlordId).",
          );
        }

        const input = parsed.data;
        if (seenOrigins.has(input.unitProvinceId)) {
          throw new MatchRuntimeError(
            400,
            "ERR_INVALID_ORDER",
            `Duplicate order for unit at '${input.unitProvinceId}'.`,
          );
        }
        seenOrigins.add(input.unitProvinceId);

        if (markedForDisband && markedForDisband.has(input.unitProvinceId)) {
          throw new MatchRuntimeError(
            400,
            "ERR_INVALID_ORDER",
            `Unit at '${input.unitProvinceId}' is marked for disband and cannot receive orders.`,
          );
        }

        const validation = validatePath(
          {
            state: coreState,
            warlordId: player.warlordId,
            unitProvinceId: input.unitProvinceId,
            actionType: input.actionType,
            targetProvinceId: input.targetProvinceId,
            relic: input.relic,
          },
          hooks,
        );
        if (!validation.valid) {
          throw new MatchRuntimeError(
            400,
            "ERR_INVALID_ORDER",
            `Order invalid (${validation.reasonCode ?? "INVALID"}) for '${input.unitProvinceId}' -> '${input.targetProvinceId}'.`,
          );
        }

        authoritativeOrders.push({
          warlordId: player.warlordId,
          unitProvinceId: input.unitProvinceId,
          actionType: input.actionType,
          targetProvinceId: input.targetProvinceId,
          relic: input.relic,
          orderIndex: input.orderIndex,
        });
      }

      match.draftOrdersByWarlord.set(player.warlordId, authoritativeOrders);
      match.savedInRoundWarlords.add(player.warlordId);

      const chatChannels = await this.loadChatChannels(matchId, userId);
      return projectPlayerScopedState(match, userId, this.clock.now(), chatChannels);
    });
  }

  public async lockOrders(
    matchId: string,
    userId: string,
    round: number,
  ): Promise<{ readonly advanced: boolean }> {
    return this.withMatchLock(matchId, async () => {
      const match = await this.getOrLoadMatch(matchId);
      const player = this.assertAlivePlayer(match, userId);

      if (
        match.status !== "ACTIVE" ||
        match.currentPhase !== "PHASE_1_ACTION" ||
        match.currentRound !== round
      ) {
        throw new MatchRuntimeError(409, "ERR_PHASE_LOCKED", "Cannot lock orders in current phase.");
      }

      const orders = (match.draftOrdersByWarlord.get(player.warlordId) ?? []).map((o) => ({ ...o }));
      const buildProvinces = [...(match.buildSubmissions.get(player.warlordId) ?? [])];
      match.lockedWarlords.add(player.warlordId);
      match.savedInRoundWarlords.add(player.warlordId);

      // Crash Recovery invariant: persist round_orders immediately on order:lock
      await this.repo.upsertLockedOrders({
        matchId: match.matchId,
        roundNumber: match.currentRound,
        warlordId: player.warlordId,
        orders,
        buildProvinces,
        lockedAt: new Date(this.clock.now()),
        wasAfk: false,
      });

      const progress = getLockProgress(match);
      this.broadcaster.emitOrderLockProgress(match.matchId, {
        round: match.currentRound,
        lockedCount: progress.lockedCount,
        activeCount: progress.activeCount,
      });

      if (progress.activeCount > 0 && progress.lockedCount >= progress.activeCount) {
        this.clearTimer(match.matchId);
        await this.resolveCurrentRoundUnlocked(match.matchId);
        return { advanced: true };
      }

      const chatChannels = await this.loadChatChannels(match.matchId, userId);
      const scoped = projectPlayerScopedState(match, userId, this.clock.now(), chatChannels);
      this.broadcaster.emitMatchStateToUser(match.matchId, userId, scoped);
      return { advanced: false };
    });
  }

  public async unlockOrders(matchId: string, userId: string, round: number): Promise<void> {
    return this.withMatchLock(matchId, async () => {
      const match = await this.getOrLoadMatch(matchId);
      const player = this.assertAlivePlayer(match, userId);

      if (
        match.status !== "ACTIVE" ||
        match.currentPhase !== "PHASE_1_ACTION" ||
        match.currentRound !== round
      ) {
        throw new MatchRuntimeError(
          409,
          "ERR_PHASE_LOCKED",
          "Cannot unlock orders after phase has transitioned.",
        );
      }

      match.lockedWarlords.delete(player.warlordId);
      const orders = (match.draftOrdersByWarlord.get(player.warlordId) ?? []).map((o) => ({ ...o }));
      const buildProvinces = [...(match.buildSubmissions.get(player.warlordId) ?? [])];

      // Persist unlock immediately so Crash Recovery won't treat unlocked orders as locked
      await this.repo.upsertLockedOrders({
        matchId: match.matchId,
        roundNumber: match.currentRound,
        warlordId: player.warlordId,
        orders,
        buildProvinces,
        lockedAt: null,
        wasAfk: false,
      });

      const progress = getLockProgress(match);
      this.broadcaster.emitOrderLockProgress(match.matchId, {
        round: match.currentRound,
        lockedCount: progress.lockedCount,
        activeCount: progress.activeCount,
      });

      const chatChannels = await this.loadChatChannels(match.matchId, userId);
      const scoped = projectPlayerScopedState(match, userId, this.clock.now(), chatChannels);
      this.broadcaster.emitMatchStateToUser(match.matchId, userId, scoped);
    });
  }

  public async forceAdvancePhase(matchId: string, userId: string, round: number): Promise<void> {
    return this.withMatchLock(matchId, async () => {
      const match = await this.getOrLoadMatch(matchId);
      const player = this.assertMember(match, userId);

      if (!player.isHost) {
        throw new MatchRuntimeError(403, "ERR_NOT_HOST", "Only the host can force advance phase.");
      }
      if (match.config.phase1Duration !== "UNLIMITED") {
        throw new MatchRuntimeError(
          400,
          "ERR_FORCE_ADVANCE_NOT_ALLOWED",
          "Force advance is only allowed when phase1Duration is UNLIMITED.",
        );
      }
      if (
        match.status !== "ACTIVE" ||
        match.currentPhase !== "PHASE_1_ACTION" ||
        match.currentRound !== round
      ) {
        throw new MatchRuntimeError(409, "ERR_PHASE_LOCKED", "Not in matching PHASE_1_ACTION round.");
      }

      await this.resolveCurrentRoundUnlocked(match.matchId);
    });
  }

  public async voteDraw(
    matchId: string,
    userId: string,
    round: number,
    accept: boolean,
  ): Promise<{ readonly finished: boolean }> {
    return this.withMatchLock(matchId, async () => {
      const match = await this.getOrLoadMatch(matchId);
      const player = this.assertAlivePlayer(match, userId);

      if (
        match.status !== "ACTIVE" ||
        match.currentPhase !== "PHASE_1_ACTION" ||
        match.currentRound !== round
      ) {
        throw new MatchRuntimeError(409, "ERR_PHASE_LOCKED", "Draw votes are only allowed in PHASE_1_ACTION.");
      }

      match.drawVotes.set(player.warlordId, accept);

      const activePlayers = getActiveNonAfkPlayers(match);
      const requiredVotes = getVoteDrawThreshold(
        activePlayers.length,
        match.stalemateCounter,
        match.config.antiStalemateEnabled,
      );
      let yesVotes = 0;
      for (const active of activePlayers) {
        if (match.drawVotes.get(active.warlordId) === true) {
          yesVotes += 1;
        }
      }

      if (requiredVotes > 0 && yesVotes >= requiredVotes) {
        const winnerWarlordIds = match.players
          .filter((p) => p.status === "ALIVE")
          .map((p) => p.warlordId)
          .sort((a, b) => a.localeCompare(b));
        await this.finishMatch(match, "VOTE_DRAW", winnerWarlordIds);
        return { finished: true };
      }

      await this.emitMatchStateToAllUsers(match);
      return { finished: false };
    });
  }

  public async surrender(matchId: string, userId: string): Promise<{ readonly finished: boolean }> {
    return this.withMatchLock(matchId, async () => {
      const match = await this.getOrLoadMatch(matchId);
      const player = this.assertAlivePlayer(match, userId);

      if (match.status !== "ACTIVE") {
        throw new MatchRuntimeError(409, "ERR_PHASE_LOCKED", "Match is no longer active.");
      }

      const afterSurrender = applyAfkSurrender(buildCoreGameState(match), player.warlordId);
      match.units = afterSurrender.units.map((u) => ({ ...u }));
      match.cities = afterSurrender.cities.map((c) => ({ ...c }));
      match.eliminatedWarlords = [...afterSurrender.eliminatedWarlords];
      // Explicitly preserve stalemateCounter (GDD v7.6 section 9 / Case 40)
      match.stalemateCounter = afterSurrender.stalemateCounter;

      player.status = "SURRENDERED";
      match.lockedWarlords.delete(player.warlordId);
      match.draftOrdersByWarlord.delete(player.warlordId);
      match.drawVotes.delete(player.warlordId);
      match.buildSubmissions.delete(player.warlordId);

      await this.chatHook.onPlayerEliminated(match.matchId, player.userId, player.warlordId);

      const aliveWarlords = match.players
        .filter((p) => p.status === "ALIVE")
        .map((p) => p.warlordId);

      const endEval = evaluateMatchEnd({
        state: buildCoreGameState(match),
        aliveWarlords,
      });
      if (endEval.finished && endEval.reason) {
        await this.finishMatch(match, endEval.reason, endEval.winnerWarlordIds);
        return { finished: true };
      }

      await this.repo.persistMatchPhaseUpdate({
        matchId: match.matchId,
        currentRound: match.currentRound,
        currentPhase: match.currentPhase,
        phaseEndsAt: match.phaseEndsAt,
        players: toPersistedPlayers(match.players),
        latestState: serializeMatchState(match),
      });

      if (match.currentPhase === "PHASE_1_ACTION") {
        const progress = getLockProgress(match);
        this.broadcaster.emitOrderLockProgress(match.matchId, {
          round: match.currentRound,
          lockedCount: progress.lockedCount,
          activeCount: progress.activeCount,
        });
        if (progress.activeCount > 0 && progress.lockedCount >= progress.activeCount) {
          this.clearTimer(match.matchId);
          await this.resolveCurrentRoundUnlocked(match.matchId);
          const latest = this.activeMatches.get(match.matchId);
          return { finished: latest?.status === "FINISHED" };
        }
      }

      if (match.currentPhase === "PHASE_2_BUILD_DISBAND") {
        const needing = computePlayersRequiringBuild(match);
        const allSubmitted = needing.every((p) => match.buildSubmissions.has(p.warlordId));
        if (allSubmitted) {
          this.clearTimer(match.matchId);
          await this.finalizeBuildDisbandPhaseUnlocked(match.matchId);
          return { finished: false };
        }
      }

      await this.emitMatchStateToAllUsers(match);
      return { finished: false };
    });
  }

  public async resolveCurrentRound(matchId: string): Promise<void> {
    return this.withMatchLock(matchId, () => this.resolveCurrentRoundUnlocked(matchId));
  }

  private async resolveCurrentRoundUnlocked(matchId: string): Promise<void> {
    const match = this.activeMatches.get(matchId);
    if (!match || match.status !== "ACTIVE" || match.resolving) return;
    if (match.currentPhase !== "PHASE_1_ACTION") return;

    this.clearTimer(matchId);
    match.resolving = true;
    match.currentPhase = "PHASE_2_RESOLVE";
    match.phaseEndsAt = null;

    try {
      const roundNumber = match.currentRound;

      // 1. Evaluate AFK status for each ALIVE player before adjudication
      const unitCountByWarlord = new Map<WarlordId, number>();
      for (const unit of match.units) {
        unitCountByWarlord.set(unit.warlordId, (unitCountByWarlord.get(unit.warlordId) ?? 0) + 1);
      }

      let coreState = buildCoreGameState(match);
      const newlySurrenderedByAfk: MatchPlayerRuntime[] = [];

      for (const player of match.players) {
        if (player.status !== "ALIVE") continue;
        const unitCount = unitCountByWarlord.get(player.warlordId) ?? 0;
        const participated =
          match.lockedWarlords.has(player.warlordId) ||
          match.savedInRoundWarlords.has(player.warlordId) ||
          unitCount === 0;

        if (participated) {
          player.consecutiveAfkRounds = 0;
        } else {
          player.consecutiveAfkRounds += 1;
        }

        const afkEval = evaluateAfkStatus(player.consecutiveAfkRounds, match.config);
        if (afkEval.shouldAutoSurrender) {
          coreState = applyAfkSurrender(coreState, player.warlordId);
          player.status = "SURRENDERED";
          match.draftOrdersByWarlord.delete(player.warlordId);
          match.lockedWarlords.delete(player.warlordId);
          match.buildSubmissions.delete(player.warlordId);
          newlySurrenderedByAfk.push(player);
        }
      }

      // Sync any AFK surrenders back to match before resolving orders
      match.units = coreState.units.map((u) => ({ ...u }));
      match.cities = coreState.cities.map((c) => ({ ...c }));
      match.eliminatedWarlords = [...coreState.eliminatedWarlords];
      match.stalemateCounter = coreState.stalemateCounter;

      for (const afkPlayer of newlySurrenderedByAfk) {
        await this.chatHook.onPlayerEliminated(match.matchId, afkPlayer.userId, afkPlayer.warlordId);
      }

      // 2. Collect authoritative orders and build/disband submissions for all surviving players
      const allOrders: Order[] = [];
      const submissions: Partial<Record<WarlordId, readonly string[]>> = {};
      for (const player of match.players) {
        if (player.status !== "ALIVE") continue;
        const playerOrders = match.draftOrdersByWarlord.get(player.warlordId) ?? [];
        for (const order of playerOrders) {
          allOrders.push({ ...order, warlordId: player.warlordId });
        }
        const playerBuild = match.buildSubmissions.get(player.warlordId);
        if (playerBuild) {
          submissions[player.warlordId] = playerBuild;
        }
      }

      // 2b. Unified Phase 1: apply pending builds/disbands before Phase 2 adjudication
      // (newly spawned units default to SELF_DEFEND and disbanded unit orders are removed)
      const { stateAfterBuild, filteredOrders } = applyPreAdjudicationBuilds(
        buildCoreGameState(match),
        submissions,
        allOrders,
      );
      match.units = stateAfterBuild.units.map((u) => ({ ...u }));
      const startStateSnapshot = serializeMatchState(match);

      // 3. Adjudicate deterministically via game-core
      const hooks = createRelicPlugin(match.config);
      const rng = mulberry32(match.rngSeed + roundNumber * 7919);
      const resolved = resolveOrders({
        state: stateAfterBuild,
        orders: filteredOrders,
        hooks,
        rng,
      });

      // 4. Update runtime state from adjudication result
      match.units = resolved.nextState.units.map((u) => ({ ...u }));
      match.cities = resolved.nextState.cities.map((c) => ({ ...c }));
      match.dynamicRelicDrops = resolved.nextState.dynamicRelicDrops.map((d) => ({ ...d }));
      match.eliminatedWarlords = [...resolved.nextState.eliminatedWarlords];
      match.stalemateCounter = resolved.nextState.stalemateCounter;
      match.lastRoundResolution = resolved.resolution;

      for (const player of match.players) {
        const nextBag = resolved.nextState.relicBags[player.warlordId];
        if (nextBag) {
          player.relicBag = [...nextBag];
        }
        if (
          player.status === "ALIVE" &&
          resolved.resolution.eliminatedWarlords.includes(player.warlordId)
        ) {
          player.status = "ELIMINATED";
          await this.chatHook.onPlayerEliminated(match.matchId, player.userId, player.warlordId);
        }
      }

      // Reset round-scoped action buffers
      match.draftOrdersByWarlord.clear();
      match.lockedWarlords.clear();
      match.savedInRoundWarlords.clear();
      match.drawVotes.clear();
      match.buildSubmissions.clear();

      // 5. Evaluate end-of-match conditions BEFORE Phase 2 build/disband
      const aliveWarlords = match.players
        .filter((p) => p.status === "ALIVE")
        .map((p) => p.warlordId);
      const endEval = evaluateMatchEnd({
        state: buildCoreGameState(match),
        aliveWarlords,
      });

      const endStateSnapshot = serializeMatchState(match);

      if (endEval.finished && endEval.reason) {
        await this.repo.persistRoundTransition({
          matchId: match.matchId,
          roundNumber,
          startState: startStateSnapshot,
          resolution: resolved.resolution,
          endState: endStateSnapshot,
          nextRound: roundNumber,
          nextPhase: "PHASE_2_RESOLVE",
          phaseEndsAt: null,
          stalemateCounter: match.stalemateCounter,
          players: toPersistedPlayers(match.players),
        });

        this.emitResolvedToAllUsers(match, roundNumber, resolved.resolution);
        await this.finishMatch(match, endEval.reason, endEval.winnerWarlordIds);
        return;
      }

      // 6. Unified Phase 1: always transition directly to next round PHASE_1_ACTION
      match.currentRound = roundNumber + 1;
      match.currentPhase = "PHASE_1_ACTION";
      const phase1Ms = computePhase1DurationMs(match.config.phase1Duration);
      match.phaseEndsAt = phase1Ms !== null ? new Date(this.clock.now() + phase1Ms) : null;

      await this.repo.persistRoundTransition({
        matchId: match.matchId,
        roundNumber,
        startState: startStateSnapshot,
        resolution: resolved.resolution,
        endState: endStateSnapshot,
        nextRound: match.currentRound,
        nextPhase: match.currentPhase,
        phaseEndsAt: match.phaseEndsAt,
        stalemateCounter: match.stalemateCounter,
        players: toPersistedPlayers(match.players),
      });

      this.emitResolvedToAllUsers(match, roundNumber, resolved.resolution);
      await this.emitPhaseChangedToAllUsers(match);

      if (phase1Ms !== null) {
        this.scheduleTimer(match.matchId, phase1Ms, async () => {
          await this.resolveCurrentRound(match.matchId);
        });
      }
    } finally {
      match.resolving = false;
    }
  }

  private emitResolvedToAllUsers(
    match: FullMatchRuntimeState,
    roundNumber: number,
    resolution: RoundResolution,
  ): void {
    for (const player of match.players) {
      const viewerRole = player.status === "ALIVE" ? "PLAYER" : "SPECTATOR";
      const scopedResolution = projectRoundResolutionForViewer(
        resolution,
        player.warlordId,
        viewerRole,
        match.config,
        match.status,
      );
      this.broadcaster.emitPhaseResolvedToUser(match.matchId, player.userId, {
        matchId: match.matchId,
        round: roundNumber,
        resolution: scopedResolution,
      });
    }
  }

  public async submitBuildDisband(
    matchId: string,
    userId: string,
    round: number,
    provinceIds: readonly string[],
  ): Promise<{ readonly finalized: boolean }> {
    return this.withMatchLock(matchId, async () => {
      const match = await this.getOrLoadMatch(matchId);
      const player = this.assertAlivePlayer(match, userId);

      if (match.status !== "ACTIVE" || match.currentRound !== round) {
        throw new MatchRuntimeError(
          409,
          "ERR_PHASE_LOCKED",
          "Build/disband submissions are only accepted during the active round.",
        );
      }

      if (match.currentPhase === "PHASE_1_ACTION") {
        if (match.lockedWarlords.has(player.warlordId)) {
          throw new MatchRuntimeError(
            409,
            "ERR_PHASE_LOCKED",
            "Build/disband selections cannot be modified while orders are locked.",
          );
        }

        const coreState = buildCoreGameState(match);
        const validation = validatePartialBuildSelection(coreState, player.warlordId, provinceIds);
        if (!validation.valid) {
          throw new MatchRuntimeError(
            400,
            "ERR_INVALID_BUILD",
            validation.reason ?? "Invalid build/disband selection.",
          );
        }

        const delta = getPendingBuildDelta(coreState, player.warlordId);
        if (delta < 0) {
          const disbandSet = new Set(provinceIds);
          const currentDrafts = match.draftOrdersByWarlord.get(player.warlordId);
          if (currentDrafts && currentDrafts.length > 0) {
            const remaining = currentDrafts.filter((o) => !disbandSet.has(o.unitProvinceId));
            if (remaining.length !== currentDrafts.length) {
              match.draftOrdersByWarlord.set(player.warlordId, remaining);
            }
          }
        }

        match.buildSubmissions.set(player.warlordId, [...provinceIds]);
        match.savedInRoundWarlords.add(player.warlordId);

        const chatChannels = await this.loadChatChannels(matchId, userId);
        const scoped = projectPlayerScopedState(match, userId, this.clock.now(), chatChannels);
        this.broadcaster.emitMatchStateToUser(match.matchId, userId, scoped);
        return { finalized: false };
      }

      if (match.currentPhase !== "PHASE_2_BUILD_DISBAND") {
        throw new MatchRuntimeError(
          409,
          "ERR_PHASE_LOCKED",
          "Build/disband submissions are not accepted in the current phase.",
        );
      }

      // Legacy recovery path for matches already in PHASE_2_BUILD_DISBAND
      const coreState = buildCoreGameState(match);
      const validation = validateBuildDisband(coreState, player.warlordId, provinceIds);
      if (!validation.valid) {
        throw new MatchRuntimeError(
          400,
          "ERR_INVALID_BUILD",
          validation.reason ?? "Invalid build/disband selection.",
        );
      }

      match.buildSubmissions.set(player.warlordId, [...provinceIds]);

      const needing = computePlayersRequiringBuild(match);
      const allSubmitted = needing.every((p) => match.buildSubmissions.has(p.warlordId));
      if (allSubmitted) {
        this.clearTimer(match.matchId);
        await this.finalizeBuildDisbandPhaseUnlocked(match.matchId);
        return { finalized: true };
      }

      const chatChannels = await this.loadChatChannels(match.matchId, userId);
      const scoped = projectPlayerScopedState(match, userId, this.clock.now(), chatChannels);
      this.broadcaster.emitMatchStateToUser(match.matchId, userId, scoped);
      return { finalized: false };
    });
  }

  public async finalizeBuildDisbandPhase(matchId: string): Promise<void> {
    return this.withMatchLock(matchId, () => this.finalizeBuildDisbandPhaseUnlocked(matchId));
  }

  private async finalizeBuildDisbandPhaseUnlocked(matchId: string): Promise<void> {
    const match = this.activeMatches.get(matchId);
    if (!match || match.status !== "ACTIVE" || match.resolving) return;
    if (match.currentPhase !== "PHASE_2_BUILD_DISBAND") return;

    this.clearTimer(matchId);
    match.resolving = true;

    try {
      const submissions: Partial<Record<WarlordId, readonly string[]>> = {};
      for (const [warlordId, ids] of match.buildSubmissions.entries()) {
        submissions[warlordId] = ids;
      }

      // Missing submissions are filled with auto-build / auto-disband by game-core
      const nextCoreState = applyBuildDisband(buildCoreGameState(match), submissions);
      match.units = nextCoreState.units.map((u) => ({ ...u }));
      match.buildSubmissions.clear();

      match.currentRound += 1;
      match.currentPhase = "PHASE_1_ACTION";
      const phase1Ms = computePhase1DurationMs(match.config.phase1Duration);
      match.phaseEndsAt = phase1Ms !== null ? new Date(this.clock.now() + phase1Ms) : null;

      await this.repo.persistMatchPhaseUpdate({
        matchId: match.matchId,
        currentRound: match.currentRound,
        currentPhase: match.currentPhase,
        phaseEndsAt: match.phaseEndsAt,
        players: toPersistedPlayers(match.players),
        latestState: serializeMatchState(match),
      });

      await this.emitPhaseChangedToAllUsers(match);

      if (phase1Ms !== null) {
        this.scheduleTimer(match.matchId, phase1Ms, async () => {
          await this.resolveCurrentRound(match.matchId);
        });
      }
    } finally {
      match.resolving = false;
    }
  }
}
