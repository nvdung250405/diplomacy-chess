import {
  generateValidatedMap,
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
  it("advances early on 100% lock, enters PHASE_2_BUILD_DISBAND on city capture, and auto-builds on Phase 2 timeout", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const broadcaster = new RecordingBroadcaster();
    const service = new MatchRuntimeService({ repository: repo, broadcaster, clock });

    const ctx = createTestContext(store, clock, {
      spawnMode: "ALL_EMPTY_CITIES",
    });
    await service.registerNewMatch(ctx);

    const p1 = ctx.players[0]!;
    const p2 = ctx.players[1]!;

    // Find a neutral city adjacent to one of p1's home units so p1 captures it in round 1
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
    } else {
      // Fallback: move unit to any adjacent empty province to still test early lock -> next round
      const unit = p1Units[0]!;
      const occupied = new Set(snap.units.map((u) => u.provinceId));
      const target = findAdjacentProvinceForAttack(ctx.mapSnapshot, unit.provinceId, occupied)!;
      await service.saveDraftOrders(ctx.matchId, p1.userId, 1, [
        {
          unitProvinceId: unit.provinceId,
          actionType: "ATTACK",
          targetProvinceId: target,
          relic: null,
          orderIndex: 0,
        },
      ]);
    }

    // Lock both players -> triggers immediate resolve before 90s timer expires
    const lock1 = await service.lockOrders(ctx.matchId, p1.userId, 1);
    expect(lock1.advanced).toBe(false);
    const lock2 = await service.lockOrders(ctx.matchId, p2.userId, 1);
    expect(lock2.advanced).toBe(true);

    expect(broadcaster.phaseResolved).toHaveLength(2);

    if (captureOrder) {
      // P1 captured a city -> now has delta +1 -> PHASE_2_BUILD_DISBAND
      expect(snap.currentPhase).toBe("PHASE_2_BUILD_DISBAND");
      const unitsBeforeBuild = snap.units.filter((u) => u.warlordId === p1.warlordId).length;
      expect(unitsBeforeBuild).toBe(3);

      // Advance clock past Phase 2 (20s) -> auto-build runs and advances to Round 2
      await clock.advanceBy(20_000);
      expect(snap.currentPhase).toBe("PHASE_1_ACTION");
      expect(snap.currentRound).toBe(2);
      const unitsAfterBuild = snap.units.filter((u) => u.warlordId === p1.warlordId).length;
      expect(unitsAfterBuild).toBe(4);
    } else {
      expect(snap.currentPhase).toBe("PHASE_1_ACTION");
      expect(snap.currentRound).toBe(2);
    }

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

  it("recovers active match after restart preserving locked orders and granting 15s grace when overdue", async () => {
    const store = new InMemoryMatchStore();
    const repo = new InMemoryMatchRepository(store);
    const clock = new FakeClock();
    const firstService = new MatchRuntimeService({ repository: repo, clock });

    const ctx = createTestContext(store, clock, { phase1Duration: "90S" });
    await firstService.registerNewMatch(ctx);
    const p1 = ctx.players[0]!;
    const p2 = ctx.players[1]!;

    // User A saves and locks a real order mid-Phase 1
    const snapBefore = firstService.getRuntimeSnapshotForTest(ctx.matchId)!;
    const p1Unit = snapBefore.units.find((u) => u.warlordId === p1.warlordId)!;
    const target = findAdjacentProvinceForAttack(
      ctx.mapSnapshot,
      p1Unit.provinceId,
      new Set(snapBefore.units.map((u) => u.provinceId)),
    )!;

    await firstService.saveDraftOrders(ctx.matchId, p1.userId, 1, [
      {
        unitProvinceId: p1Unit.provinceId,
        actionType: "ATTACK",
        targetProvinceId: target,
        relic: null,
        orderIndex: 0,
      },
    ]);
    await firstService.lockOrders(ctx.matchId, p1.userId, 1);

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
    // Overdue match gets exact 15s grace period before resolving
    expect(Date.parse(stateAfter.phaseEndsAt!) - clock.now()).toBe(15_000);

    // At +14s still NOT resolved
    await clock.advanceBy(14_000);
    expect(broadcasterAfter.phaseResolved).toHaveLength(0);

    // At +1s (total 15s grace) resolves with p1's locked order intact (p1 NOT counted AFK)
    await clock.advanceBy(1_000);
    expect(broadcasterAfter.phaseResolved.length).toBe(2);
    const p1Resolution: RoundResolution = broadcasterAfter.phaseResolved[0]!.payload.resolution;
    expect(
      p1Resolution.orders.some(
        (o) => o.warlordId === (p1.warlordId as WarlordId) && o.targetProvinceId === target,
      ),
    ).toBe(true);

    const snapAfter = recoveredService.getRuntimeSnapshotForTest(ctx.matchId)!;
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
