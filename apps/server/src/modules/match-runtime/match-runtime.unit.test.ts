import {
  generateValidatedMap,
  getValidSpawnProvinces,
  resolveMatchConfig,
  type MatchConfig,
  type MatchConfigPatch,
  type PlayerScopedMatchState,
  type RoundResolution,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import { describe, expect, it } from "vitest";
import {
  InMemoryMatchRepository,
  InMemoryMatchStore,
} from "../persistence-replay/in-memory-match-repository.js";
import { FakeClock } from "./clock.js";
import type {
  MatchEventBroadcaster,
  OrderLockProgressPayload,
  PhaseChangedEventPayload,
  PhaseResolvedEventPayload,
} from "./ports.js";
import { buildCoreGameState } from "./projection.js";
import { MatchRuntimeError, MatchRuntimeService } from "./service.js";
import type { MatchFinishedEventPayload, StartedMatchContext } from "./types.js";

class RecordingBroadcaster implements MatchEventBroadcaster {
  public readonly matchStates: Array<{ matchId: string; userId: string; state: PlayerScopedMatchState }> = [];
  public readonly lockProgress: Array<{ matchId: string; payload: OrderLockProgressPayload }> = [];
  public readonly phaseChanged: Array<{ matchId: string; userId: string; payload: PhaseChangedEventPayload }> = [];
  public readonly phaseResolved: Array<{ matchId: string; userId: string; payload: PhaseResolvedEventPayload }> = [];
  public readonly matchFinished: Array<{ matchId: string; payload: MatchFinishedEventPayload }> = [];

  public emitMatchStateToUser(matchId: string, userId: string, state: PlayerScopedMatchState): void {
    this.matchStates.push({ matchId, userId, state });
  }
  public emitOrderLockProgress(matchId: string, payload: OrderLockProgressPayload): void {
    this.lockProgress.push({ matchId, payload });
  }
  public emitPhaseChangedToUser(
    matchId: string,
    userId: string,
    payload: PhaseChangedEventPayload,
  ): void {
    this.phaseChanged.push({ matchId, userId, payload });
  }
  public emitPhaseResolvedToUser(
    matchId: string,
    userId: string,
    payload: PhaseResolvedEventPayload,
  ): void {
    this.phaseResolved.push({ matchId, userId, payload });
  }
  public emitMatchFinished(matchId: string, payload: MatchFinishedEventPayload): void {
    this.matchFinished.push({ matchId, payload });
  }
}

function findAdjacentProvinceForAttack(
  map: StartedMatchContext["mapSnapshot"],
  originId: string,
  excludedIds: ReadonlySet<string>,
): string | null {
  for (const edge of map.edges) {
    if (!edge.directLand && edge.engineType !== "land") continue;
    if (edge.u === originId && !excludedIds.has(edge.v)) return edge.v;
    if (edge.v === originId && !excludedIds.has(edge.u)) return edge.u;
  }
  return null;
}

function createTestContext(
  store: InMemoryMatchStore,
  clock: FakeClock,
  patch: MatchConfigPatch = {},
  playerCount = 2,
): StartedMatchContext {
  const config: MatchConfig = resolveMatchConfig("BLITZ", {
    mapSize: 5,
    phase1Duration: "90S",
    phase2Duration: "20S",
    ...patch,
  });
  const mapSnapshot = generateValidatedMap(5, 101);
  const matchId = "11111111-1111-4111-8111-111111111111";
  const roomId = "22222222-2222-4222-8222-222222222222";
  const players = mapSnapshot.factions.slice(0, playerCount).map((f, idx) => ({
    userId: `00000000-0000-4000-8000-00000000000${idx + 1}`,
    username: `User_${idx + 1}`,
    warlordId: f.id,
    isHost: idx === 0,
  }));
  const phaseEndsAt =
    config.phase1Duration === "UNLIMITED" ? null : new Date(clock.now() + 90_000);

  store.matches.set(matchId, {
    id: matchId,
    roomId,
    roomCode: "TEST01",
    status: "ACTIVE",
    currentRound: 1,
    currentPhase: "PHASE_1_ACTION",
    phaseEndsAt,
    mapSize: config.mapSize,
    mapSeed: 101,
    rngSeed: 12345,
    config,
    mapSnapshot,
    stalemateCounter: 0,
    winnerWarlordIds: [],
    finishReason: null,
    finishedAt: null,
    players: players.map((p) => ({
      ...p,
      status: "ALIVE",
      relicBag: [],
      consecutiveAfkRounds: 0,
    })),
  });

  return {
    matchId,
    roomCode: "TEST01",
    mapSize: config.mapSize,
    mapSeed: 101,
    rngSeed: 12345,
    config,
    mapSnapshot,
    phaseEndsAt,
    players,
  };
}

describe("MatchRuntimeService unit (FakeClock + In-Memory Ports)", () => {
  it("transitions directly to Round 2 PHASE_1_ACTION on city capture with myPendingBuildDelta > 0 and auto-builds before Round 2 resolution", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const broadcaster = new RecordingBroadcaster();
    const service = new MatchRuntimeService({ repository: repo, broadcaster, clock });

    const ctx = createTestContext(store, clock, {
      spawnMode: "ALL_EMPTY_CITIES",
      armyMode: "CLASSIC_CITY_LINKED",
    });
    await service.registerNewMatch(ctx);

    const p1 = ctx.players[0]!;
    const p2 = ctx.players[1]!;

    // Find a neutral city and move p1's unit adjacent to it if not already adjacent,
    // or use a real capture order when adjacent
    const snap = service.getRuntimeSnapshotForTest(ctx.matchId)!;
    const neutralIds = new Set(
      snap.cities.filter((c) => c.ownerWarlordId === null).map((c) => c.provinceId),
    );
    const p1Units = snap.units.filter((u) => u.warlordId === p1.warlordId);

    const findAdjacentNeutral = (): { unitProvinceId: string; targetProvinceId: string } | null => {
      for (const unit of p1Units) {
        for (const edge of ctx.mapSnapshot.edges) {
          if (!edge.directLand && edge.engineType !== "land") continue;
          const neighbor =
            edge.u === unit.provinceId ? edge.v : edge.v === unit.provinceId ? edge.u : null;
          if (neighbor && neutralIds.has(neighbor)) {
            return { unitProvinceId: unit.provinceId, targetProvinceId: neighbor };
          }
        }
      }
      return null;
    };

    let captureOrder = findAdjacentNeutral();
    if (!captureOrder) {
      // Find a neutral city adjacent to an empty land province and stage p1's unit there for a real capture
      const occupied = new Set(snap.units.map((u) => u.provinceId));
      outer: for (const neutralId of neutralIds) {
        for (const edge of ctx.mapSnapshot.edges) {
          if (!edge.directLand && edge.engineType !== "land") continue;
          const adj = edge.u === neutralId ? edge.v : edge.v === neutralId ? edge.u : null;
          if (adj && !occupied.has(adj)) {
            p1Units[0]!.provinceId = adj;
            captureOrder = { unitProvinceId: adj, targetProvinceId: neutralId };
            break outer;
          }
        }
      }
    }

    expect(captureOrder).not.toBeNull();
    await service.saveDraftOrders(ctx.matchId, p1.userId, 1, [
      {
        unitProvinceId: captureOrder!.unitProvinceId,
        actionType: "ATTACK",
        targetProvinceId: captureOrder!.targetProvinceId,
        relic: null,
        orderIndex: 0,
      },
    ]);

    // Lock both players -> triggers immediate resolve before 90s timer expires
    const lock1 = await service.lockOrders(ctx.matchId, p1.userId, 1);
    expect(lock1.advanced).toBe(false);
    const lock2 = await service.lockOrders(ctx.matchId, p2.userId, 1);
    expect(lock2.advanced).toBe(true);

    expect(broadcaster.phaseResolved).toHaveLength(2);
    // Unified Phase 1: never enters PHASE_2_BUILD_DISBAND
    expect(snap.currentPhase).toBe("PHASE_1_ACTION");
    expect(snap.currentRound).toBe(2);

    const p1StateR2 = await service.getPlayerScopedState(ctx.matchId, p1.userId);
    expect(p1StateR2.myPendingBuildDelta).toBeGreaterThan(0);
    expect(p1StateR2.myPendingBuildProvinces).toEqual([]);
    expect(snap.units.filter((u) => u.warlordId === p1.warlordId)).toHaveLength(3);

    // Players do not submit spawn selections -> Round 2 resolution auto-builds before adjudicating
    await service.lockOrders(ctx.matchId, p1.userId, 2);
    await service.lockOrders(ctx.matchId, p2.userId, 2);

    expect(snap.currentPhase).toBe("PHASE_1_ACTION");
    expect(snap.currentRound).toBe(3);
    expect(snap.units.filter((u) => u.warlordId === p1.warlordId)).toHaveLength(4);

    service.dispose();
  });

  it("allows selecting spawn province in Round 2 PHASE_1_ACTION, emits myPendingBuildProvinces, spawns unit holding city while existing unit moves", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const broadcaster = new RecordingBroadcaster();
    const service = new MatchRuntimeService({ repository: repo, broadcaster, clock });

    const ctx = createTestContext(store, clock, { spawnMode: "ALL_EMPTY_CITIES" });
    await service.registerNewMatch(ctx);

    const p1 = ctx.players[0]!;
    const p2 = ctx.players[1]!;
    const snap = service.getRuntimeSnapshotForTest(ctx.matchId)!;

    // Force p1 to own a captured neutral city with no unit on it at the start of Round 2
    const neutralCity = snap.cities.find((c) => c.ownerWarlordId === null)!;
    neutralCity.ownerWarlordId = p1.warlordId;
    snap.currentRound = 2;

    const p1StateStart = await service.getPlayerScopedState(ctx.matchId, p1.userId);
    expect(p1StateStart.myPendingBuildDelta).toBe(1);
    const validSpawns = getValidSpawnProvinces(buildCoreGameState(snap), p1.warlordId);
    expect(validSpawns).toContain(neutralCity.provinceId);

    // Select spawn province via submitBuildDisband -> immediately emits match:state to p1 only
    broadcaster.matchStates.length = 0;
    const submitRes = await service.submitBuildDisband(ctx.matchId, p1.userId, 2, [
      neutralCity.provinceId,
    ]);
    expect(submitRes.finalized).toBe(false);

    expect(broadcaster.matchStates).toHaveLength(1);
    expect(broadcaster.matchStates[0]!.userId).toBe(p1.userId);
    expect(broadcaster.matchStates[0]!.state.myPendingBuildProvinces).toEqual([
      neutralCity.provinceId,
    ]);

    // Fog of Information: p2 must NOT see p1's pending build selection
    const p2State = await service.getPlayerScopedState(ctx.matchId, p2.userId);
    expect(p2State.myPendingBuildProvinces).toEqual([]);

    // Clearing selection back to [] works before locking
    await service.submitBuildDisband(ctx.matchId, p1.userId, 2, []);
    expect(broadcaster.matchStates[1]!.state.myPendingBuildProvinces).toEqual([]);

    // Re-select spawn province and draft an order for an existing unit
    await service.submitBuildDisband(ctx.matchId, p1.userId, 2, [neutralCity.provinceId]);
    const occupied = new Set(snap.units.map((u) => u.provinceId));
    occupied.add(neutralCity.provinceId);
    const existingUnit = snap.units.find((u) => u.warlordId === p1.warlordId)!;
    const moveTarget = findAdjacentProvinceForAttack(
      ctx.mapSnapshot,
      existingUnit.provinceId,
      occupied,
    )!;

    await service.saveDraftOrders(ctx.matchId, p1.userId, 2, [
      {
        unitProvinceId: existingUnit.provinceId,
        actionType: "ATTACK",
        targetProvinceId: moveTarget,
        relic: null,
        orderIndex: 0,
      },
    ]);

    // Lock p1 -> cannot modify build selection while locked
    await service.lockOrders(ctx.matchId, p1.userId, 2);
    await expect(
      service.submitBuildDisband(ctx.matchId, p1.userId, 2, []),
    ).rejects.toMatchObject({ code: "ERR_PHASE_LOCKED" } satisfies Partial<MatchRuntimeError>);

    // Lock p2 -> resolves Round 2 with pre-adjudication build
    await service.lockOrders(ctx.matchId, p2.userId, 2);

    expect(snap.currentRound).toBe(3);
    expect(snap.currentPhase).toBe("PHASE_1_ACTION");
    // Spawned unit holds the city (SELF_DEFEND) and existing unit moved to moveTarget
    expect(
      snap.units.some(
        (u) => u.warlordId === p1.warlordId && u.provinceId === neutralCity.provinceId,
      ),
    ).toBe(true);
    expect(
      snap.units.some((u) => u.warlordId === p1.warlordId && u.provinceId === moveTarget),
    ).toBe(true);
    expect(snap.units.filter((u) => u.warlordId === p1.warlordId)).toHaveLength(4);

    // startState recorded in round snapshot includes the pre-adjudication spawned unit
    const round2Snap = await repo.findRoundSnapshot(ctx.matchId, 2);
    expect(
      round2Snap?.startState.units.some(
        (u) => u.warlordId === p1.warlordId && u.provinceId === neutralCity.provinceId,
      ),
    ).toBe(true);

    service.dispose();
  });

  it("strips draft order when marking a unit for disband in PHASE_1_ACTION and rejects orders for marked units", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const broadcaster = new RecordingBroadcaster();
    const service = new MatchRuntimeService({ repository: repo, broadcaster, clock });

    const ctx = createTestContext(store, clock, { armyMode: "CLASSIC_CITY_LINKED" });
    await service.registerNewMatch(ctx);

    const p1 = ctx.players[0]!;
    const p2 = ctx.players[1]!;
    const snap = service.getRuntimeSnapshotForTest(ctx.matchId)!;

    // Put p1 at delta = -1 (2 cities, 3 units)
    const p1City = snap.cities.find((c) => c.ownerWarlordId === p1.warlordId)!;
    p1City.ownerWarlordId = p2.warlordId;
    const p1Units = snap.units.filter((u) => u.warlordId === p1.warlordId);
    const unitToDisband = p1Units[0]!;
    const unitToKeep = p1Units[1]!;

    const stateBefore = await service.getPlayerScopedState(ctx.matchId, p1.userId);
    expect(stateBefore.myPendingBuildDelta).toBe(-1);

    // Draft orders for BOTH units first
    await service.saveDraftOrders(ctx.matchId, p1.userId, 1, [
      {
        unitProvinceId: unitToDisband.provinceId,
        actionType: "DEFEND",
        targetProvinceId: unitToDisband.provinceId,
        relic: null,
        orderIndex: 0,
      },
      {
        unitProvinceId: unitToKeep.provinceId,
        actionType: "DEFEND",
        targetProvinceId: unitToKeep.provinceId,
        relic: null,
        orderIndex: 1,
      },
    ]);

    // Mark unitToDisband for disband -> its draft order is stripped automatically
    broadcaster.matchStates.length = 0;
    await service.submitBuildDisband(ctx.matchId, p1.userId, 1, [unitToDisband.provinceId]);
    expect(broadcaster.matchStates).toHaveLength(1);
    const afterMark = broadcaster.matchStates[0]!.state;
    expect(afterMark.myPendingBuildProvinces).toEqual([unitToDisband.provinceId]);
    expect(afterMark.myOrders.map((o) => o.unitProvinceId)).toEqual([unitToKeep.provinceId]);

    // Trying to save a draft order targeting the marked unit must be rejected with ERR_INVALID_ORDER
    await expect(
      service.saveDraftOrders(ctx.matchId, p1.userId, 1, [
        {
          unitProvinceId: unitToDisband.provinceId,
          actionType: "DEFEND",
          targetProvinceId: unitToDisband.provinceId,
          relic: null,
          orderIndex: 0,
        },
      ]),
    ).rejects.toMatchObject({ code: "ERR_INVALID_ORDER" } satisfies Partial<MatchRuntimeError>);

    // Locking and resolving removes unitToDisband
    await service.lockOrders(ctx.matchId, p1.userId, 1);
    await service.lockOrders(ctx.matchId, p2.userId, 1);
    expect(
      snap.units.some(
        (u) => u.warlordId === p1.warlordId && u.provinceId === unitToDisband.provinceId,
      ),
    ).toBe(false);
    expect(
      snap.units.some(
        (u) => u.warlordId === p1.warlordId && u.provinceId === unitToKeep.provinceId,
      ),
    ).toBe(true);

    service.dispose();
  });

  it("supports ELITE_CAP (cap 4): losing a unit in Round 1 grants myPendingBuildDelta === 1 in Round 2", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const service = new MatchRuntimeService({ repository: repo, clock });

    const ctx = createTestContext(store, clock, {
      armyMode: "ELITE_CAP",
      eliteUnitCap: 4,
    });
    await service.registerNewMatch(ctx);

    const p1 = ctx.players[0]!;
    const p2 = ctx.players[1]!;
    const snap = service.getRuntimeSnapshotForTest(ctx.matchId)!;

    // Complete Round 1 normally (all 3 home cities occupied -> delta 0)
    await service.lockOrders(ctx.matchId, p1.userId, 1);
    await service.lockOrders(ctx.matchId, p2.userId, 1);

    expect(snap.currentRound).toBe(2);
    expect(snap.currentPhase).toBe("PHASE_1_ACTION");
    expect((await service.getPlayerScopedState(ctx.matchId, p1.userId)).myPendingBuildDelta).toBe(0);

    // Simulate losing 1 unit for p1 at the start of Round 2 (3 owned home cities, 2 remaining units -> cap 4 allows reviving 1)
    const lostUnitIdx = snap.units.findIndex((u) => u.warlordId === p1.warlordId);
    expect(lostUnitIdx).toBeGreaterThanOrEqual(0);
    const lostProvinceId = snap.units[lostUnitIdx]!.provinceId;
    snap.units.splice(lostUnitIdx, 1);

    const p1StateR2 = await service.getPlayerScopedState(ctx.matchId, p1.userId);
    expect(p1StateR2.config.armyMode).toBe("ELITE_CAP");
    expect(p1StateR2.config.eliteUnitCap).toBe(4);
    expect(p1StateR2.myPendingBuildDelta).toBe(1);

    // Revive 1 unit in Round 2 at lostProvinceId (pre-adjudication build)
    await service.submitBuildDisband(ctx.matchId, p1.userId, 2, [lostProvinceId]);
    await service.lockOrders(ctx.matchId, p1.userId, 2);
    await service.lockOrders(ctx.matchId, p2.userId, 2);

    expect(snap.units.filter((u) => u.warlordId === p1.warlordId)).toHaveLength(3);
    expect(
      snap.units.some((u) => u.warlordId === p1.warlordId && u.provinceId === lostProvinceId),
    ).toBe(true);

    service.dispose();
  });

  it("enforces UNLIMITED phase1Duration and host-only forceAdvancePhase", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const service = new MatchRuntimeService({ repository: repo, clock });

    const unlimitedCtx = createTestContext(store, clock, {
      phase1Duration: "UNLIMITED",
    });
    await service.registerNewMatch(unlimitedCtx);

    const host = unlimitedCtx.players[0]!;
    const guest = unlimitedCtx.players[1]!;

    const state = await service.getPlayerScopedState(unlimitedCtx.matchId, host.userId);
    expect(state.phaseEndsAt).toBeNull();
    expect(clock.getPendingTimerCount()).toBe(0);

    // Non-host cannot force advance
    await expect(
      service.forceAdvancePhase(unlimitedCtx.matchId, guest.userId, 1),
    ).rejects.toMatchObject({ code: "ERR_NOT_HOST" } satisfies Partial<MatchRuntimeError>);

    // Host can force advance
    await service.forceAdvancePhase(unlimitedCtx.matchId, host.userId, 1);
    const after = await service.getPlayerScopedState(unlimitedCtx.matchId, host.userId);
    expect(after.currentRound).toBe(2);

    service.dispose();

    // Timed match rejects forceAdvancePhase even by host
    const timedStore = new InMemoryMatchStore();
    const timedService = new MatchRuntimeService({
      repository: new InMemoryMatchRepository(timedStore),
      clock,
    });
    const timedCtx = createTestContext(timedStore, clock, {
      phase1Duration: "90S",
    });
    await timedService.registerNewMatch(timedCtx);
    await expect(
      timedService.forceAdvancePhase(timedCtx.matchId, timedCtx.players[0]!.userId, 1),
    ).rejects.toMatchObject({
      code: "ERR_FORCE_ADVANCE_NOT_ALLOWED",
    } satisfies Partial<MatchRuntimeError>);
    timedService.dispose();
  });

  it("lowers Vote Draw threshold to ceil(2/3) at stalemate >= 8 and finishes with VOTE_DRAW", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const broadcaster = new RecordingBroadcaster();
    const service = new MatchRuntimeService({ repository: repo, broadcaster, clock });

    const ctx = createTestContext(store, clock, {}, 3);
    await service.registerNewMatch(ctx);

    const snap = service.getRuntimeSnapshotForTest(ctx.matchId)!;
    // Simulate stalemate warning threshold (8 rounds)
    snap.stalemateCounter = 8;

    // ceil(2*3/3) = 2 YES votes suffice instead of 3
    const v1 = await service.voteDraw(ctx.matchId, ctx.players[0]!.userId, 1, true);
    expect(v1.finished).toBe(false);
    const v2 = await service.voteDraw(ctx.matchId, ctx.players[1]!.userId, 1, true);
    expect(v2.finished).toBe(true);

    expect(broadcaster.matchFinished).toHaveLength(1);
    expect(broadcaster.matchFinished[0]!.payload.reason).toBe("VOTE_DRAW");
    expect(broadcaster.matchFinished[0]!.payload.winnerWarlordIds).toHaveLength(3);
    service.dispose();
  });

  it("excludes AFK players after 2 rounds, auto-surrenders at 4 rounds without resetting stalemate, and disables auto-surrender on UNLIMITED", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const broadcaster = new RecordingBroadcaster();
    const service = new MatchRuntimeService({ repository: repo, broadcaster, clock });

    const ctx = createTestContext(
      store,
      clock,
      {
        phase1Duration: "90S",
        afkExcludeDenominatorRounds: 2,
        afkAutoSurrenderRounds: 4,
      },
      3,
    );
    await service.registerNewMatch(ctx);
    const [p1, p2, p3] = ctx.players as [
      StartedMatchContext["players"][number],
      StartedMatchContext["players"][number],
      StartedMatchContext["players"][number],
    ];

    const snap = service.getRuntimeSnapshotForTest(ctx.matchId)!;
    // Round 1 & 2: p1 and p2 lock empty orders (active), p3 does nothing (AFK)
    await service.lockOrders(ctx.matchId, p1.userId, 1);
    await service.lockOrders(ctx.matchId, p2.userId, 1);
    await clock.advanceBy(90_000);
    expect(snap.players.find((p) => p.warlordId === p3.warlordId)?.consecutiveAfkRounds).toBe(1);

    await service.lockOrders(ctx.matchId, p1.userId, 2);
    await service.lockOrders(ctx.matchId, p2.userId, 2);
    await clock.advanceBy(90_000);
    expect(snap.players.find((p) => p.warlordId === p3.warlordId)?.consecutiveAfkRounds).toBe(2);

    // Round 3: p3 is now excluded from denominator, so locking p1 + p2 advances EARLY!
    const stateR3 = await service.getPlayerScopedState(ctx.matchId, p1.userId);
    expect(stateR3.lockProgress.activeCount).toBe(2);

    await service.lockOrders(ctx.matchId, p1.userId, 3);
    const r3Advance = await service.lockOrders(ctx.matchId, p2.userId, 3);
    expect(r3Advance.advanced).toBe(true);
    expect(snap.players.find((p) => p.warlordId === p3.warlordId)?.consecutiveAfkRounds).toBe(3);

    const stalemateBeforeAfkSurrender = snap.stalemateCounter;
    // Round 4: p3 hits 4 consecutive AFK rounds -> auto-surrender without resetting stalemateCounter!
    await service.lockOrders(ctx.matchId, p1.userId, 4);
    await service.lockOrders(ctx.matchId, p2.userId, 4);

    expect(snap.players.find((p) => p.warlordId === p3.warlordId)?.status).toBe("SURRENDERED");
    expect(snap.units.some((u) => u.warlordId === p3.warlordId)).toBe(false);
    // stalemateCounter was NOT reset to 0 (it incremented +1 from no real captures)
    expect(snap.stalemateCounter).toBe(stalemateBeforeAfkSurrender + 1);
    service.dispose();

    // UNLIMITED disables auto-surrender even at 4+ AFK rounds
    const unlimStore = new InMemoryMatchStore();
    const unlimService = new MatchRuntimeService({
      repository: new InMemoryMatchRepository(unlimStore),
      clock,
    });
    const unlimCtx = createTestContext(unlimStore, clock, {
      phase1Duration: "UNLIMITED",
      afkAutoSurrenderRounds: 4,
    });
    await unlimService.registerNewMatch(unlimCtx);
    for (let r = 1; r <= 5; r += 1) {
      await unlimService.forceAdvancePhase(unlimCtx.matchId, unlimCtx.players[0]!.userId, r);
    }
    const unlimSnap = unlimService.getRuntimeSnapshotForTest(unlimCtx.matchId)!;
    expect(unlimSnap.players.every((p) => p.status === "ALIVE")).toBe(true);
    expect(unlimSnap.players[1]!.consecutiveAfkRounds).toBe(5);
    unlimService.dispose();
  });

  it("recovers active match after restart preserving locked orders and buildProvinces and granting 15s grace when overdue", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const firstService = new MatchRuntimeService({ repository: repo, clock });

    const ctx = createTestContext(store, clock, {
      phase1Duration: "90S",
      spawnMode: "ALL_EMPTY_CITIES",
    });
    await firstService.registerNewMatch(ctx);
    const p1 = ctx.players[0]!;
    const p2 = ctx.players[1]!;

    // Resolve Round 1 first so a persisted round snapshot exists for recovery hydration
    await firstService.lockOrders(ctx.matchId, p1.userId, 1);
    await firstService.lockOrders(ctx.matchId, p2.userId, 1);

    // Persist a captured neutral city in Round 1's endState so p1 has pending build delta +1 in Round 2
    const snapBefore = firstService.getRuntimeSnapshotForTest(ctx.matchId)!;
    const neutralCity = snapBefore.cities.find((c) => c.ownerWarlordId === null)!;
    neutralCity.ownerWarlordId = p1.warlordId;
    const r1Snaps = store.snapshotsByMatchId.get(ctx.matchId)!;
    const r1SnapCity = r1Snaps[0]!.endState.cities.find(
      (c) => c.provinceId === neutralCity.provinceId,
    )!;
    (r1SnapCity as { ownerWarlordId: WarlordId | null }).ownerWarlordId = p1.warlordId;

    // User A saves a build selection and a real order, then locks mid-Round 2 Phase 1
    const p1Unit = snapBefore.units.find((u) => u.warlordId === p1.warlordId)!;
    const occupied = new Set(snapBefore.units.map((u) => u.provinceId));
    occupied.add(neutralCity.provinceId);
    const target = findAdjacentProvinceForAttack(ctx.mapSnapshot, p1Unit.provinceId, occupied)!;

    await firstService.submitBuildDisband(ctx.matchId, p1.userId, 2, [neutralCity.provinceId]);
    await firstService.saveDraftOrders(ctx.matchId, p1.userId, 2, [
      {
        unitProvinceId: p1Unit.provinceId,
        actionType: "ATTACK",
        targetProvinceId: target,
        relic: null,
        orderIndex: 0,
      },
    ]);
    await firstService.lockOrders(ctx.matchId, p1.userId, 2);

    // Verify repository stored buildProvinces immediately on lock
    const storedKey = `${ctx.matchId}:2:${p1.warlordId}`;
    expect(store.lockedOrders.get(storedKey)?.buildProvinces).toEqual([neutralCity.provinceId]);

    // Simulate crash: dispose old runtime timers and advance clock past phaseEndsAt (90s + 30s downtime)
    firstService.dispose();
    clock.setNow(clock.now() + 120_000);

    // Restart with a fresh MatchRuntimeService on the same repository
    const broadcasterAfter = new RecordingBroadcaster();
    const recoveredService = new MatchRuntimeService({
      repository: repo,
      broadcaster: broadcasterAfter,
      clock,
    });
    const recoveredCount = await recoveredService.recoverActiveMatches();
    expect(recoveredCount).toBe(1);

    const stateAfter = await recoveredService.getPlayerScopedState(ctx.matchId, p1.userId);
    expect(stateAfter.myOrdersLocked).toBe(true);
    expect(stateAfter.myOrders).toHaveLength(1);
    expect(stateAfter.myOrders[0]!.targetProvinceId).toBe(target);
    expect(stateAfter.myPendingBuildProvinces).toEqual([neutralCity.provinceId]);
    // Overdue match gets exact 15s grace period before resolving
    expect(Date.parse(stateAfter.phaseEndsAt!) - clock.now()).toBe(15_000);

    // At +14s still NOT resolved
    await clock.advanceBy(14_000);
    expect(broadcasterAfter.phaseResolved).toHaveLength(0);

    // At +1s (total 15s grace) resolves with p1's locked order and buildProvinces intact (p1 NOT counted AFK)
    await clock.advanceBy(1_000);
    expect(broadcasterAfter.phaseResolved.length).toBe(2);
    const p1Resolution: RoundResolution = broadcasterAfter.phaseResolved[0]!.payload.resolution;
    expect(
      p1Resolution.orders.some(
        (o) => o.warlordId === (p1.warlordId as WarlordId) && o.targetProvinceId === target,
      ),
    ).toBe(true);

    const snapAfter = recoveredService.getRuntimeSnapshotForTest(ctx.matchId)!;
    expect(
      snapAfter.units.some(
        (u) => u.warlordId === p1.warlordId && u.provinceId === neutralCity.provinceId,
      ),
    ).toBe(true);
    expect(snapAfter.players.find((p) => p.warlordId === p1.warlordId)?.consecutiveAfkRounds).toBe(0);
    expect(snapAfter.players.find((p) => p.warlordId === p2.warlordId)?.consecutiveAfkRounds).toBe(1);

    recoveredService.dispose();
  });

  it("emits match:state on non-advancing lockOrders/unlockOrders and allows commanding newly spawned units after Phase 2", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const broadcaster = new RecordingBroadcaster();
    const service = new MatchRuntimeService({ repository: repo, broadcaster, clock });

    const ctx = createTestContext(store, clock, {
      spawnMode: "ALL_EMPTY_CITIES",
      armyMode: "CLASSIC_CITY_LINKED",
    });
    await service.registerNewMatch(ctx);

    const p1 = ctx.players[0]!;
    const p2 = ctx.players[1]!;

    // lockOrders when !advanced must emit match:state with myOrdersLocked=true
    const lock1 = await service.lockOrders(ctx.matchId, p1.userId, 1);
    expect(lock1.advanced).toBe(false);
    const lockedEmit = broadcaster.matchStates.at(-1);
    expect(lockedEmit?.userId).toBe(p1.userId);
    expect(lockedEmit?.state.myOrdersLocked).toBe(true);

    // unlockOrders must emit match:state with myOrdersLocked=false
    await service.unlockOrders(ctx.matchId, p1.userId, 1);
    const unlockedEmit = broadcaster.matchStates.at(-1);
    expect(unlockedEmit?.userId).toBe(p1.userId);
    expect(unlockedEmit?.state.myOrdersLocked).toBe(false);

    // Capture a neutral city (or move unit) so we can verify Phase 2 spawn -> Phase 1 order
    const snap = service.getRuntimeSnapshotForTest(ctx.matchId)!;
    const neutralIds = new Set(
      snap.cities.filter((c) => c.ownerWarlordId === null).map((c) => c.provinceId),
    );
    const p1Units = snap.units.filter((u) => u.warlordId === p1.warlordId);
    let captureOrder: { unitProvinceId: string; targetProvinceId: string } | null = null;
    for (const unit of p1Units) {
      for (const edge of ctx.mapSnapshot.edges) {
        if (!edge.directLand && edge.engineType !== "land") continue;
        const neighbor =
          edge.u === unit.provinceId ? edge.v : edge.v === unit.provinceId ? edge.u : null;
        if (neighbor && neutralIds.has(neighbor)) {
          captureOrder = { unitProvinceId: unit.provinceId, targetProvinceId: neighbor };
          break;
        }
      }
      if (captureOrder) break;
    }

    if (captureOrder) {
      await service.saveDraftOrders(ctx.matchId, p1.userId, 1, [
        {
          unitProvinceId: captureOrder.unitProvinceId,
          actionType: "ATTACK",
          targetProvinceId: captureOrder.targetProvinceId,
          relic: null,
          orderIndex: 0,
        },
      ]);
      const unitsBeforeBuildIds = new Set(snap.units.map((u) => u.provinceId));
      await service.lockOrders(ctx.matchId, p1.userId, 1);
      await service.lockOrders(ctx.matchId, p2.userId, 1);

      expect(snap.currentPhase).toBe("PHASE_2_BUILD_DISBAND");
      // Submit explicit empty-city build on the vacated origin province
      await service.submitBuildDisband(ctx.matchId, p1.userId, 1, [captureOrder.unitProvinceId]);
      expect(snap.currentPhase).toBe("PHASE_1_ACTION");
      expect(snap.currentRound).toBe(2);

      const spawnedUnit = snap.units.find(
        (u) => u.warlordId === p1.warlordId && !unitsBeforeBuildIds.has(u.provinceId),
      );
      expect(spawnedUnit).toBeDefined();

      // Newly spawned unit must immediately accept a valid draft order in Round 2
      const savedR2 = await service.saveDraftOrders(ctx.matchId, p1.userId, 2, [
        {
          unitProvinceId: spawnedUnit!.provinceId,
          actionType: "DEFEND",
          targetProvinceId: spawnedUnit!.provinceId,
          relic: null,
          orderIndex: 0,
        },
      ]);
      expect(savedR2.myOrders).toHaveLength(1);
      expect(savedR2.myOrders[0]?.unitProvinceId).toBe(spawnedUnit!.provinceId);
    }

    service.dispose();
  });
});
