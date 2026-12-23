import {
  OrderInputSchema,
  createRelicPlugin,
  getPendingBuildDelta,
  getValidSpawnProvinces,
  validateBuildDisband,
  validatePartialBuildSelection,
  validatePath,
  type ActionType,
  type CoreGameState,
  type MapSnapshotV25,
  type Order,
  type OrderInput,
  type PlayerScopedMatchState,
  type RelicType,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import { create } from "zustand";
import { apiClient, ApiError } from "../api-client.js";
import { gameSocket } from "../socket-client.js";
import type { MatchFinishedSocketPayload, SocketErrorPayload } from "../types.js";

/**
 * Pure helper computing UTC clock offset between server and client.
 */
export function computeClockOffsetMs(serverTimeIso: string, localNowMs: number): number {
  const serverMs = Date.parse(serverTimeIso);
  if (!Number.isFinite(serverMs)) return 0;
  return serverMs - localNowMs;
}

/**
 * Pure helper reconstructing CoreGameState from immutable MapSnapshotV25
 * and PlayerScopedMatchState so FE can reuse game-core's validatePath,
 * getValidTargets, getValidSpawnProvinces, and validateBuildDisband directly.
 */
export function buildCoreStateFromScoped(
  mapSnapshot: MapSnapshotV25,
  matchState: PlayerScopedMatchState,
): CoreGameState {
  const relicBags: Partial<Record<WarlordId, readonly RelicType[]>> = {};
  const eliminatedWarlords: WarlordId[] = [];

  for (const faction of matchState.factions) {
    if (faction.status !== "ALIVE") {
      eliminatedWarlords.push(faction.warlordId);
    }
    if (faction.warlordId === matchState.myWarlordId) {
      relicBags[faction.warlordId] = [...matchState.myRelicBag];
    } else if (faction.publicRelicBag !== null) {
      relicBags[faction.warlordId] = [...faction.publicRelicBag];
    }
  }

  return {
    roundNumber: matchState.currentRound,
    config: matchState.config,
    map: {
      provinces: mapSnapshot.provinces,
      edges: mapSnapshot.edges,
    },
    units: matchState.units,
    cities: matchState.cities,
    dynamicRelicDrops: matchState.dynamicRelicDrops,
    relicBags,
    eliminatedWarlords,
    stalemateCounter: matchState.stalemateCounter,
  };
}

/**
 * Converts server-scoped Order[] into BOPLA-safe OrderInput[] (never contains warlordId).
 */
export function stripOrdersToInputs(orders: readonly Order[]): OrderInput[] {
  return [...orders]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((order, idx) =>
      OrderInputSchema.parse({
        unitProvinceId: order.unitProvinceId,
        actionType: order.actionType,
        targetProvinceId: order.targetProvinceId,
        relic: order.relic,
        orderIndex: idx,
      }),
    );
}

/**
 * Pure helper inserting/updating a draft order by unitProvinceId while keeping
 * contiguous orderIndex (0, 1, 2, ...) and forbidding warlordId via OrderInputSchema.
 */
export function upsertDraftOrder(
  orders: readonly OrderInput[],
  input: Omit<OrderInput, "orderIndex">,
): OrderInput[] {
  const existingIdx = orders.findIndex((o) => o.unitProvinceId === input.unitProvinceId);
  const next = [...orders];
  const sanitized = OrderInputSchema.parse({
    unitProvinceId: input.unitProvinceId,
    actionType: input.actionType,
    targetProvinceId: input.targetProvinceId,
    relic: input.relic,
    orderIndex: existingIdx >= 0 ? existingIdx : orders.length,
  });

  if (existingIdx >= 0) {
    next[existingIdx] = sanitized;
  } else {
    next.push(sanitized);
  }

  return next.map((o, idx) => ({ ...o, orderIndex: idx }));
}

export function removeDraftOrderByOrigin(
  orders: readonly OrderInput[],
  unitProvinceId: string,
): OrderInput[] {
  return orders
    .filter((o) => o.unitProvinceId !== unitProvinceId)
    .map((o, idx) => ({ ...o, orderIndex: idx }));
}

export function reorderDraftOrdersList(
  orders: readonly OrderInput[],
  fromIdx: number,
  toIdx: number,
): OrderInput[] {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= orders.length ||
    toIdx >= orders.length ||
    fromIdx === toIdx
  ) {
    return [...orders];
  }
  const next = [...orders];
  const [moved] = next.splice(fromIdx, 1);
  if (!moved) return [...orders];
  next.splice(toIdx, 0, moved);
  return next.map((o, idx) => ({ ...o, orderIndex: idx }));
}

export interface MatchStoreState {
  matchId: string | null;
  mapSnapshot: MapSnapshotV25 | null;
  matchState: PlayerScopedMatchState | null;
  clockOffsetMs: number;
  finishedPayload: MatchFinishedSocketPayload | null;
  lastSocketError: SocketErrorPayload | null;
  loading: boolean;
  error: string | null;

  draftOrders: OrderInput[];
  selectedUnitProvinceId: string | null;
  selectedAction: ActionType;
  selectedRelic: RelicType | null;
  buildSelection: string[];
  buildSubmittedRound: number | null;
  showLastRoundOverlay: boolean;

  enterMatch(matchId: string): Promise<boolean>;
  leaveMatch(): void;
  selectUnit(provinceId: string | null): void;
  setAction(action: ActionType): void;
  setRelic(relic: RelicType | null): void;
  assignTarget(targetProvinceId: string): boolean;
  defendIdleUnits(): number;
  removeOrder(unitProvinceId: string): void;
  reorderDraftOrder(fromIdx: number, toIdx: number): void;
  lockOrders(): void;
  unlockOrders(): void;
  forceAdvance(): void;
  toggleBuildProvince(provinceId: string): void;
  submitBuildDisband(): void;
  voteDraw(accept: boolean): void;
  surrender(): void;
  setShowLastRoundOverlay(show: boolean): void;
  clearError(): void;
  bindSocketEvents(): () => void;
}

export function applyIncomingMatchState(
  prev: Pick<
    MatchStoreState,
    "matchState" | "buildSelection" | "buildSubmittedRound" | "selectedUnitProvinceId" | "selectedRelic"
  >,
  incoming: PlayerScopedMatchState,
): Partial<MatchStoreState> {
  const sameRound =
    prev.matchState !== null &&
    prev.matchState.currentRound === incoming.currentRound &&
    prev.matchState.currentPhase === incoming.currentPhase;

  return {
    matchState: incoming,
    clockOffsetMs: computeClockOffsetMs(incoming.serverTime, Date.now()),
    draftOrders: stripOrdersToInputs(incoming.myOrders),
    buildSelection:
      incoming.currentPhase === "PHASE_1_ACTION"
        ? [...(incoming.myPendingBuildProvinces ?? [])]
        : sameRound
          ? prev.buildSelection
          : [...(incoming.myPendingBuildProvinces ?? [])],
    buildSubmittedRound: sameRound ? prev.buildSubmittedRound : null,
    selectedUnitProvinceId: sameRound ? prev.selectedUnitProvinceId : null,
    selectedRelic: sameRound ? prev.selectedRelic : null,
  };
}

export const useMatchStore = create<MatchStoreState>((set, get) => ({
  matchId: null,
  mapSnapshot: null,
  matchState: null,
  clockOffsetMs: 0,
  finishedPayload: null,
  lastSocketError: null,
  loading: false,
  error: null,

  draftOrders: [],
  selectedUnitProvinceId: null,
  selectedAction: "ATTACK",
  selectedRelic: null,
  buildSelection: [],
  buildSubmittedRound: null,
  showLastRoundOverlay: false,

  clearError() {
    set({ error: null, lastSocketError: null });
  },

  async enterMatch(matchId) {
    set({
      matchId,
      loading: true,
      error: null,
      lastSocketError: null,
      finishedPayload: null,
      selectedUnitProvinceId: null,
      selectedRelic: null,
      buildSelection: [],
      buildSubmittedRound: null,
    });
    try {
      // Load immutable map once (cached inside ApiClient) and scoped state in parallel
      const [mapSnapshot, matchState] = await Promise.all([
        apiClient.getMatchMap(matchId),
        apiClient.getMatchState(matchId),
      ]);
      set({
        mapSnapshot,
        matchState,
        clockOffsetMs: computeClockOffsetMs(matchState.serverTime, Date.now()),
        draftOrders: stripOrdersToInputs(matchState.myOrders),
        buildSelection: [...(matchState.myPendingBuildProvinces ?? [])],
        loading: false,
      });
      gameSocket.syncMatch(matchId);
      return true;
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Không thể tải dữ liệu trận đấu.";
      set({ loading: false, error: msg });
      return false;
    }
  },

  leaveMatch() {
    gameSocket.clearActiveMatch();
    set({
      matchId: null,
      mapSnapshot: null,
      matchState: null,
      finishedPayload: null,
      lastSocketError: null,
      draftOrders: [],
      selectedUnitProvinceId: null,
      selectedAction: "ATTACK",
      selectedRelic: null,
      buildSelection: [],
      buildSubmittedRound: null,
      showLastRoundOverlay: false,
      error: null,
    });
  },

  selectUnit(provinceId) {
    const state = get().matchState;
    if (!provinceId || !state || state.viewerRole !== "PLAYER") {
      set({ selectedUnitProvinceId: null, selectedRelic: null });
      return;
    }
    const existing = get().draftOrders.find((o) => o.unitProvinceId === provinceId);
    set({
      selectedUnitProvinceId: provinceId,
      selectedAction: existing?.actionType ?? "ATTACK",
      selectedRelic: existing?.relic ?? null,
    });
  },

  setAction(action) {
    const currentRelic = get().selectedRelic;
    // Automatically clear forbidden relic pair when switching action
    const incompatible =
      (action === "ATTACK" && currentRelic === "CO_LOA_SEAL") ||
      (action === "DEFEND" && currentRelic === "MAGIC_CROSSBOW");
    set({
      selectedAction: action,
      selectedRelic: incompatible ? null : currentRelic,
    });
  },

  setRelic(relic) {
    set({ selectedRelic: relic });
  },

  assignTarget(targetProvinceId) {
    const { matchId, mapSnapshot, matchState, selectedUnitProvinceId, selectedAction, selectedRelic, draftOrders } =
      get();
    if (!matchId || !mapSnapshot || !matchState || !selectedUnitProvinceId) return false;
    if (
      matchState.viewerRole !== "PLAYER" ||
      matchState.myWarlordId === null ||
      matchState.currentPhase !== "PHASE_1_ACTION" ||
      matchState.myOrdersLocked
    ) {
      return false;
    }

    const coreState = buildCoreStateFromScoped(mapSnapshot, matchState);
    const hooks = createRelicPlugin(matchState.config);
    const check = validatePath(
      {
        state: coreState,
        warlordId: matchState.myWarlordId,
        unitProvinceId: selectedUnitProvinceId,
        actionType: selectedAction,
        targetProvinceId,
        relic: selectedRelic,
      },
      hooks,
    );
    if (!check.valid) {
      set({
        lastSocketError: {
          code: "ERR_INVALID_ORDER",
          message: `Lệnh không hợp lệ (${check.reasonCode ?? "OUT_OF_RANGE"}).`,
        },
      });
      return false;
    }

    const nextOrders = upsertDraftOrder(draftOrders, {
      unitProvinceId: selectedUnitProvinceId,
      actionType: selectedAction,
      targetProvinceId,
      relic: selectedRelic,
    });
    set({ draftOrders: nextOrders, selectedUnitProvinceId: null, selectedRelic: null });
    gameSocket.saveDraftOrders({
      matchId,
      round: matchState.currentRound,
      orders: nextOrders,
    });
    return true;
  },

  defendIdleUnits() {
    const { matchId, matchState, draftOrders, buildSelection } = get();
    if (!matchId || !matchState) return 0;
    if (
      matchState.viewerRole !== "PLAYER" ||
      matchState.myWarlordId === null ||
      matchState.currentPhase !== "PHASE_1_ACTION" ||
      matchState.myOrdersLocked
    ) {
      return 0;
    }

    const orderedSet = new Set(draftOrders.map((o) => o.unitProvinceId));
    const disbandSet =
      matchState.myPendingBuildDelta < 0 ? new Set(buildSelection) : new Set<string>();
    const idleUnits = matchState.units.filter(
      (u) =>
        u.warlordId === matchState.myWarlordId &&
        !orderedSet.has(u.provinceId) &&
        !disbandSet.has(u.provinceId),
    );
    if (idleUnits.length === 0) return 0;

    const nextOrders: OrderInput[] = [
      ...draftOrders,
      ...idleUnits.map((unit, idx) => ({
        unitProvinceId: unit.provinceId,
        actionType: "DEFEND" as const,
        targetProvinceId: unit.provinceId,
        relic: null,
        orderIndex: draftOrders.length + idx,
      })),
    ];
    set({ draftOrders: nextOrders, selectedUnitProvinceId: null, selectedRelic: null });
    gameSocket.saveDraftOrders({
      matchId,
      round: matchState.currentRound,
      orders: nextOrders,
    });
    return idleUnits.length;
  },

  removeOrder(unitProvinceId) {
    const { matchId, matchState, draftOrders } = get();
    if (!matchId || !matchState || matchState.myOrdersLocked) return;
    const nextOrders = removeDraftOrderByOrigin(draftOrders, unitProvinceId);
    set({ draftOrders: nextOrders });
    gameSocket.saveDraftOrders({
      matchId,
      round: matchState.currentRound,
      orders: nextOrders,
    });
  },

  reorderDraftOrder(fromIdx, toIdx) {
    const { matchId, matchState, draftOrders } = get();
    if (!matchId || !matchState || matchState.myOrdersLocked) return;
    const nextOrders = reorderDraftOrdersList(draftOrders, fromIdx, toIdx);
    set({ draftOrders: nextOrders });
    gameSocket.saveDraftOrders({
      matchId,
      round: matchState.currentRound,
      orders: nextOrders,
    });
  },

  lockOrders() {
    const { matchId, matchState } = get();
    if (!matchId || !matchState) return;
    gameSocket.lockOrders(matchId, matchState.currentRound);
  },

  unlockOrders() {
    const { matchId, matchState } = get();
    if (!matchId || !matchState) return;
    gameSocket.unlockOrders(matchId, matchState.currentRound);
  },

  forceAdvance() {
    const { matchId, matchState } = get();
    if (!matchId || !matchState) return;
    gameSocket.forceAdvancePhase(matchId, matchState.currentRound);
  },

  toggleBuildProvince(provinceId) {
    const {
      matchId,
      mapSnapshot,
      matchState,
      buildSelection,
      draftOrders,
      selectedUnitProvinceId,
    } = get();
    if (!matchId || !mapSnapshot || !matchState || matchState.myWarlordId === null) return;

    const isPhase1 = matchState.currentPhase === "PHASE_1_ACTION";
    const isPhase2 = matchState.currentPhase === "PHASE_2_BUILD_DISBAND";
    if (!isPhase1 && !isPhase2) return;
    if (isPhase1 && (matchState.viewerRole !== "PLAYER" || matchState.myOrdersLocked)) return;

    const coreState = buildCoreStateFromScoped(mapSnapshot, matchState);
    const delta = getPendingBuildDelta(coreState, matchState.myWarlordId);
    if (delta === 0) return;

    const isRemoving = buildSelection.includes(provinceId);
    let nextSelection: string[];

    if (isRemoving) {
      nextSelection = buildSelection.filter((id) => id !== provinceId);
    } else if (delta > 0) {
      const validSpawns = getValidSpawnProvinces(coreState, matchState.myWarlordId);
      const maxAllowed = Math.min(delta, validSpawns.length);
      if (!validSpawns.includes(provinceId) || buildSelection.length >= maxAllowed) return;
      nextSelection = [...buildSelection, provinceId];
    } else {
      const required = Math.abs(delta);
      const isOwnUnit = matchState.units.some(
        (u) => u.provinceId === provinceId && u.warlordId === matchState.myWarlordId,
      );
      if (!isOwnUnit || buildSelection.length >= required) return;
      nextSelection = [...buildSelection, provinceId];
    }

    if (isPhase1) {
      const check = validatePartialBuildSelection(
        coreState,
        matchState.myWarlordId,
        nextSelection,
      );
      if (!check.valid) return;

      const shouldDropDraft =
        !isRemoving &&
        delta < 0 &&
        draftOrders.some((o) => o.unitProvinceId === provinceId);

      if (shouldDropDraft) {
        const nextOrders = removeDraftOrderByOrigin(draftOrders, provinceId);
        set({
          buildSelection: nextSelection,
          draftOrders: nextOrders,
          selectedUnitProvinceId:
            selectedUnitProvinceId === provinceId ? null : selectedUnitProvinceId,
        });
        gameSocket.saveDraftOrders({
          matchId,
          round: matchState.currentRound,
          orders: nextOrders,
        });
      } else {
        set({
          buildSelection: nextSelection,
          selectedUnitProvinceId:
            !isRemoving && delta < 0 && selectedUnitProvinceId === provinceId
              ? null
              : selectedUnitProvinceId,
        });
      }

      gameSocket.submitBuild(matchId, matchState.currentRound, nextSelection);
      return;
    }

    set({ buildSelection: nextSelection });
  },

  submitBuildDisband() {
    const { matchId, mapSnapshot, matchState, buildSelection } = get();
    if (!matchId || !mapSnapshot || !matchState || matchState.myWarlordId === null) return;
    const coreState = buildCoreStateFromScoped(mapSnapshot, matchState);
    const check = validateBuildDisband(coreState, matchState.myWarlordId, buildSelection);
    if (!check.valid) {
      set({
        lastSocketError: {
          code: "ERR_INVALID_BUILD",
          message: check.reason ?? "Lựa chọn Sinh/Giải tán chưa hợp lệ.",
        },
      });
      return;
    }
    set({ buildSubmittedRound: matchState.currentRound });
    gameSocket.submitBuild(matchId, matchState.currentRound, buildSelection);
  },

  voteDraw(accept) {
    const { matchId, matchState } = get();
    if (!matchId || !matchState) return;
    gameSocket.voteDraw(matchId, matchState.currentRound, accept);
  },

  surrender() {
    const { matchId } = get();
    if (!matchId) return;
    gameSocket.surrender(matchId);
  },

  setShowLastRoundOverlay(show) {
    set({ showLastRoundOverlay: show });
  },

  bindSocketEvents() {
    const offState = gameSocket.on("match:state", (incoming) => {
      if (get().matchId !== incoming.matchId) return;
      set((prev) => applyIncomingMatchState(prev, incoming));
    });

    const offProgress = gameSocket.on("order:lock:progress", (payload) => {
      set((prev) => {
        if (!prev.matchState || prev.matchState.currentRound !== payload.round) return prev;
        return {
          matchState: {
            ...prev.matchState,
            lockProgress: {
              lockedCount: payload.lockedCount,
              activeCount: payload.activeCount,
            },
          },
        };
      });
    });

    const offResolved = gameSocket.on("phase:resolved", (payload) => {
      if (get().matchId !== payload.matchId) return;
      set((prev) => {
        if (!prev.matchState) return prev;
        return {
          matchState: {
            ...prev.matchState,
            lastRoundResolution: payload.resolution,
          },
        };
      });
    });

    const offPhaseChanged = gameSocket.on("phase:changed", (payload) => {
      if (get().matchId !== payload.matchId) return;
      set((prev) => applyIncomingMatchState(prev, payload.state));
    });

    const offFinished = gameSocket.on("match:finished", (payload) => {
      if (get().matchId !== payload.matchId) return;
      set((prev) => ({
        finishedPayload: payload,
        matchState: prev.matchState
          ? { ...prev.matchState, matchStatus: "FINISHED", phaseEndsAt: null }
          : null,
      }));
    });

    const offErr = gameSocket.on("socket:error", (payload) => {
      set((prev) => ({
        lastSocketError: payload,
        buildSubmittedRound:
          payload.code === "ERR_INVALID_BUILD" ? null : prev.buildSubmittedRound,
      }));
    });

    return () => {
      offState();
      offProgress();
      offResolved();
      offPhaseChanged();
      offFinished();
      offErr();
    };
  },
}));
