import {
  createRelicPlugin,
  getPendingBuildDelta,
  getValidSpawnProvinces,
  getValidTargets,
  type RelicType,
  type RoundResolution,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  MatchSettingsModal,
  type MatchSettingsHelpSubTab,
  type MatchSettingsTab,
} from "../components/MatchSettingsModal.js";
import { TftPhaseBanner, TftUrgentBorder } from "../components/TftPhaseBanner.js";
import {
  MapBoardSvg,
  loadShowProvinceLabels,
  saveShowProvinceLabels,
  type MapBoardSvgHandle,
} from "../modules/board-renderer/index.js";
import {
  ChatHeadsDock,
  PublicChatOverlay,
  SpectatorChatOverlay,
  useChatStore,
  type ReportMessageInfo,
} from "../modules/chat-overlay/index.js";
import {
  apiClient,
  buildCoreStateFromScoped,
  gameSocket,
  useAuthStore,
  useLobbyStore,
  useMatchStore,
} from "../modules/lobby-network/index.js";
import {
  DEFAULT_KEYBINDS,
  DraftOrdersRail,
  MatchActionDock,
  MatchFinishedModal,
  MatchHeaderBar,
  ReplayBar,
  ReportModal,
  ScoreboardRail,
  formatKeyCodeLabel,
  getRelicAvailability,
  getReplayRoundNumbers,
  loadKeybinds,
  loadShowKeybindBadges,
  pickNextUnitByTab,
  rebindAction,
  resolveShortcutCode,
  saveKeybinds,
  saveShowKeybindBadges,
  sortTargetsClockwise,
  type KeybindAction,
  type KeybindMap,
  type ProvinceCoord,
  type ReportModalTarget,
} from "../modules/tactical-controls/index.js";

export { resolveShortcutCode };

export interface MatchWorkspaceProps {
  readonly onBackToLobby: () => void;
  readonly onOpenFullReplay: (matchId: string) => void;
  readonly onNotify: (msg: string) => void;
}

const PAN_STEP_PX = 80;
const UNIT_RELIC_BUTTONS: readonly {
  readonly relic: RelicType;
  readonly action: KeybindAction;
  readonly icon: string;
  readonly label: string;
}[] = [
  { relic: "IRON_HORSE", action: "RELIC_IRON_HORSE", icon: "🐎", label: "Ngựa Sắt" },
  { relic: "MAGIC_CROSSBOW", action: "RELIC_MAGIC_CROSSBOW", icon: "🏹", label: "Nỏ Thần" },
  { relic: "CO_LOA_SEAL", action: "RELIC_CO_LOA_SEAL", icon: "🛡", label: "Ấn Cổ Loa" },
];

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable
  );
}

export default function MatchWorkspace({
  onBackToLobby,
  onOpenFullReplay,
  onNotify,
}: MatchWorkspaceProps) {
  const { user, connectionStatus } = useAuthStore(
    useShallow((s) => ({
      user: s.user,
      connectionStatus: s.connectionStatus,
    })),
  );
  const currentRoom = useLobbyStore((s) => s.currentRoom);
  const {
    mapSnapshot,
    matchState,
    clockOffsetMs,
    finishedPayload,
    draftOrders,
    selectedUnitProvinceId,
    selectedAction,
    selectedRelic,
    buildSelection,
    buildSubmittedRound,
    showLastRoundOverlay,
    loading,
    selectUnit,
    setAction,
    setRelic,
    assignTarget,
    defendIdleUnits,
    removeOrder,
    reorderDraftOrder,
    lockOrders,
    unlockOrders,
    forceAdvance,
    toggleBuildProvince,
    submitBuildDisband,
    voteDraw,
    surrender,
    setShowLastRoundOverlay,
    leaveMatch,
  } = useMatchStore(
    useShallow((s) => ({
      mapSnapshot: s.mapSnapshot,
      matchState: s.matchState,
      clockOffsetMs: s.clockOffsetMs,
      finishedPayload: s.finishedPayload,
      draftOrders: s.draftOrders,
      selectedUnitProvinceId: s.selectedUnitProvinceId,
      selectedAction: s.selectedAction,
      selectedRelic: s.selectedRelic,
      buildSelection: s.buildSelection,
      buildSubmittedRound: s.buildSubmittedRound,
      showLastRoundOverlay: s.showLastRoundOverlay,
      loading: s.loading,
      selectUnit: s.selectUnit,
      setAction: s.setAction,
      setRelic: s.setRelic,
      assignTarget: s.assignTarget,
      defendIdleUnits: s.defendIdleUnits,
      removeOrder: s.removeOrder,
      reorderDraftOrder: s.reorderDraftOrder,
      lockOrders: s.lockOrders,
      unlockOrders: s.unlockOrders,
      forceAdvance: s.forceAdvance,
      toggleBuildProvince: s.toggleBuildProvince,
      submitBuildDisband: s.submitBuildDisband,
      voteDraw: s.voteDraw,
      surrender: s.surrender,
      setShowLastRoundOverlay: s.setShowLastRoundOverlay,
      leaveMatch: s.leaveMatch,
    })),
  );
  const handleProvinceShiftClick = useChatStore((s) => s.handleProvinceShiftClick);
  const setChatMatchContext = useChatStore((s) => s.setMatchContext);
  const publicChatExpanded = useChatStore((s) => s.publicExpanded);
  const setPublicChatExpanded = useChatStore((s) => s.setPublicExpanded);
  const tftChatPosition = useChatStore((s) => s.tftPosition);

  const [drawerOpen, setDrawerOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<MatchSettingsTab>("DISPLAY");
  const [helpSubTab, setHelpSubTab] = useState<MatchSettingsHelpSubTab>("RULES");
  const [showProvinceLabels, setShowProvinceLabels] = useState(() =>
    loadShowProvinceLabels(true),
  );
  const [keybinds, setKeybinds] = useState<KeybindMap>(() => loadKeybinds());
  const [showKeybindBadges, setShowKeybindBadges] = useState(() => loadShowKeybindBadges(true));
  const [phase2FxResolution, setPhase2FxResolution] = useState<RoundResolution | null>(null);
  const [keyboardTargetProvinceId, setKeyboardTargetProvinceId] = useState<string | null>(null);
  const [replayOpen, setReplayOpen] = useState(false);
  const [replayRounds, setReplayRounds] = useState<number[]>([]);
  const [replaySelectedRound, setReplaySelectedRound] = useState<number | null>(null);
  const [replayResolution, setReplayResolution] = useState<RoundResolution | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportModalTarget | null>(null);
  const [resolvedHostUserId, setResolvedHostUserId] = useState<string | null>(null);
  const [disbandMode, setDisbandMode] = useState(false);

  const mapRef = useRef<MapBoardSvgHandle | null>(null);
  const replayAbortRef = useRef<AbortController | null>(null);
  const replaySeqRef = useRef(0);
  const lastResyncAtRef = useRef(0);
  const lastSeenMatchIdRef = useRef<string | null>(null);
  const lastSeenResolutionRoundRef = useRef<number | null>(null);
  const phase2FxTimerRef = useRef<number | null>(null);

  // Sync chat channels from authoritative matchState
  useEffect(() => {
    if (!matchState) return;
    setChatMatchContext(matchState.matchId, matchState.chatChannels);
  }, [matchState, setChatMatchContext]);

  // Auto-resync if phase countdown expired > 2s ago without a phase transition packet
  useEffect(() => {
    if (!matchState || matchState.matchStatus !== "ACTIVE" || !matchState.phaseEndsAt) return;
    const endMs = Date.parse(matchState.phaseEndsAt);
    if (!Number.isFinite(endMs)) return;

    const timer = window.setInterval(() => {
      const serverNow = Date.now() + clockOffsetMs;
      if (serverNow - endMs >= 2000 && Date.now() - lastResyncAtRef.current >= 3000) {
        lastResyncAtRef.current = Date.now();
        gameSocket.syncMatch(matchState.matchId);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [matchState, clockOffsetMs]);

  // Dynamic document.title synced with current round
  const currentRound = matchState?.currentRound ?? null;
  useEffect(() => {
    if (currentRound === null) return;
    document.title = `Trận đấu • Vòng ${currentRound} — Đại Việt Cổ Đồ`;
  }, [currentRound]);

  // Abort any in-flight replay fetch and clear FX timer on unmount
  useEffect(() => {
    return () => {
      replayAbortRef.current?.abort();
      if (phase2FxTimerRef.current !== null) {
        window.clearTimeout(phase2FxTimerRef.current);
      }
    };
  }, []);

  // Trigger transient Phase 2 resolution FX when round advances live (never on F5/initial mount)
  useEffect(() => {
    if (!matchState) return;
    if (lastSeenMatchIdRef.current !== matchState.matchId) {
      lastSeenMatchIdRef.current = matchState.matchId;
      lastSeenResolutionRoundRef.current = matchState.lastRoundResolution?.roundNumber ?? 0;
      setPhase2FxResolution(null);
      if (phase2FxTimerRef.current !== null) {
        window.clearTimeout(phase2FxTimerRef.current);
        phase2FxTimerRef.current = null;
      }
      return;
    }

    const incoming = matchState.lastRoundResolution;
    const incomingRound = incoming?.roundNumber ?? 0;
    if (lastSeenResolutionRoundRef.current === null) {
      lastSeenResolutionRoundRef.current = incomingRound;
      return;
    }
    if (incoming && incomingRound > lastSeenResolutionRoundRef.current) {
      lastSeenResolutionRoundRef.current = incomingRound;
      setPhase2FxResolution(incoming);
      if (phase2FxTimerRef.current !== null) {
        window.clearTimeout(phase2FxTimerRef.current);
      }
      phase2FxTimerRef.current = window.setTimeout(() => {
        setPhase2FxResolution(null);
        phase2FxTimerRef.current = null;
      }, 1150);
    }
  }, [matchState?.matchId, matchState?.lastRoundResolution]);

  // Reset keyboard target highlight whenever selection/action/relic/phase changes
  useEffect(() => {
    setKeyboardTargetProvinceId(null);
  }, [selectedUnitProvinceId, selectedAction, selectedRelic, matchState?.currentPhase]);

  const closeReplay = useCallback((): void => {
    replayAbortRef.current?.abort();
    replaySeqRef.current += 1;
    setReplayOpen(false);
    setReplayResolution(null);
    setReplaySelectedRound(null);
    setReplayLoading(false);
  }, []);

  // Restore hostUserId if the user refreshed directly on #/match/:id without room state in RAM
  const matchRoomCode = matchState?.roomCode ?? null;
  useEffect(() => {
    if (currentRoom?.hostUserId || !matchRoomCode) return;
    const controller = new AbortController();
    apiClient
      .getRoom(matchRoomCode, controller.signal)
      .then((room) => {
        setResolvedHostUserId(room.hostUserId);
      })
      .catch(() => {
        // Ignore if room is already closed or request aborted
      });
    return () => controller.abort();
  }, [currentRoom?.hostUserId, matchRoomCode]);

  const coreState = useMemo(() => {
    if (!mapSnapshot || !matchState) return null;
    return buildCoreStateFromScoped(mapSnapshot, matchState);
  }, [mapSnapshot, matchState]);

  const provinceNameById = useMemo(() => {
    const map = new Map<string, string>();
    if (mapSnapshot) {
      for (const p of mapSnapshot.provinces) map.set(p.id, p.name);
    }
    return map;
  }, [mapSnapshot]);

  const provinceCoordsById = useMemo<Record<string, ProvinceCoord>>(() => {
    const record: Record<string, ProvinceCoord> = {};
    if (mapSnapshot) {
      for (const p of mapSnapshot.provinces) {
        record[p.id] = { cx: p.centroid.c, cy: p.centroid.r };
      }
    }
    return record;
  }, [mapSnapshot]);

  const currentValidTargets = useMemo(() => {
    if (
      !coreState ||
      !matchState ||
      matchState.viewerRole !== "PLAYER" ||
      matchState.myWarlordId === null ||
      matchState.currentPhase !== "PHASE_1_ACTION" ||
      matchState.myOrdersLocked ||
      !selectedUnitProvinceId
    ) {
      return [];
    }
    const hooks = createRelicPlugin(coreState.config);
    return getValidTargets(
      coreState,
      matchState.myWarlordId,
      selectedUnitProvinceId,
      selectedAction,
      selectedRelic,
      hooks,
    );
  }, [coreState, matchState, selectedUnitProvinceId, selectedAction, selectedRelic]);

  const sortedValidTargets = useMemo(() => {
    if (!selectedUnitProvinceId || currentValidTargets.length === 0) return [];
    return sortTargetsClockwise(selectedUnitProvinceId, currentValidTargets, provinceCoordsById);
  }, [selectedUnitProvinceId, currentValidTargets, provinceCoordsById]);

  const myUnitProvinceIds = useMemo(() => {
    if (!matchState || !matchState.myWarlordId) return [];
    return matchState.units
      .filter((u) => u.warlordId === matchState.myWarlordId)
      .map((u) => u.provinceId);
  }, [matchState]);

  const myCityCount = useMemo(() => {
    if (!matchState || !matchState.myWarlordId) return 0;
    return matchState.cities.filter((c) => c.ownerWarlordId === matchState.myWarlordId).length;
  }, [matchState]);

  const pendingBuildDelta = useMemo(() => {
    if (!coreState || !matchState || matchState.viewerRole !== "PLAYER" || !matchState.myWarlordId) {
      return 0;
    }
    return getPendingBuildDelta(coreState, matchState.myWarlordId);
  }, [coreState, matchState]);

  const validSpawnProvinceIds = useMemo(() => {
    if (!coreState || !matchState || !matchState.myWarlordId || pendingBuildDelta <= 0) {
      return [];
    }
    return getValidSpawnProvinces(coreState, matchState.myWarlordId);
  }, [coreState, matchState, pendingBuildDelta]);

  // Auto-exit disband mode when delta >= 0, round/phase changes, orders lock, or user selects a unit
  useEffect(() => {
    if (
      pendingBuildDelta >= 0 ||
      matchState?.currentPhase !== "PHASE_1_ACTION" ||
      matchState?.myOrdersLocked ||
      selectedUnitProvinceId !== null
    ) {
      setDisbandMode(false);
    }
  }, [
    pendingBuildDelta,
    matchState?.currentRound,
    matchState?.currentPhase,
    matchState?.myOrdersLocked,
    selectedUnitProvinceId,
  ]);

  // Reset disband mode on round transitions even if delta stays negative
  useEffect(() => {
    setDisbandMode(false);
  }, [matchState?.currentRound]);

  const handleToggleDisbandMode = useCallback((): void => {
    if (pendingBuildDelta >= 0 || matchState?.myOrdersLocked) return;
    setDisbandMode((prev) => {
      const next = !prev;
      if (next) selectUnit(null);
      return next;
    });
  }, [pendingBuildDelta, matchState?.myOrdersLocked, selectUnit]);

  const handleToggleProvinceLabels = useCallback((): void => {
    setShowProvinceLabels((prev) => {
      const next = !prev;
      saveShowProvinceLabels(next);
      return next;
    });
  }, []);

  const handleToggleKeybindBadges = useCallback((): void => {
    setShowKeybindBadges((prev) => {
      const next = !prev;
      saveShowKeybindBadges(next);
      return next;
    });
  }, []);

  const handleRebindKey = useCallback((action: KeybindAction, newCode: string): void => {
    setKeybinds((prev) => {
      const next = rebindAction(prev, action, newCode);
      saveKeybinds(next);
      return next;
    });
  }, []);

  const handleResetKeybinds = useCallback((): void => {
    const next: KeybindMap = { ...DEFAULT_KEYBINDS };
    setKeybinds(next);
    saveKeybinds(next);
  }, []);

  const handleSelectNextUnorderedUnit = useCallback((): void => {
    if (
      !matchState ||
      matchState.viewerRole !== "PLAYER" ||
      matchState.currentPhase !== "PHASE_1_ACTION" ||
      matchState.myOrdersLocked ||
      myUnitProvinceIds.length === 0
    ) {
      return;
    }
    const orderedSet = new Set(draftOrders.map((o) => o.unitProvinceId));
    const nextId = pickNextUnitByTab(myUnitProvinceIds, orderedSet, selectedUnitProvinceId, 1);
    if (nextId) {
      if (replayOpen) closeReplay();
      selectUnit(nextId);
    }
  }, [matchState, myUnitProvinceIds, draftOrders, selectedUnitProvinceId, replayOpen, closeReplay, selectUnit]);

  const startNewReplayRequest = useCallback((): { seq: number; signal: AbortSignal } => {
    replayAbortRef.current?.abort();
    const controller = new AbortController();
    replayAbortRef.current = controller;
    replaySeqRef.current += 1;
    return { seq: replaySeqRef.current, signal: controller.signal };
  }, []);

  const openInMatchReplay = useCallback(async (): Promise<void> => {
    if (!matchState) return;
    const { seq, signal } = startNewReplayRequest();
    selectUnit(null);
    setReplayOpen(true);
    setReplayLoading(true);
    try {
      const list = await apiClient.listMatchRounds(matchState.matchId, signal);
      if (replaySeqRef.current !== seq) return;
      const numbers = getReplayRoundNumbers(list.rounds);
      setReplayRounds(numbers);
      const latest = numbers[numbers.length - 1] ?? null;
      if (latest !== null) {
        setReplaySelectedRound(latest);
        const detail = await apiClient.getMatchRoundDetail(matchState.matchId, latest, signal);
        if (replaySeqRef.current !== seq) return;
        setReplayResolution(detail);
      }
    } catch (err) {
      if (signal.aborted || replaySeqRef.current !== seq) return;
      onNotify(err instanceof Error ? err.message : "Không tải được danh sách vòng Replay.");
    } finally {
      if (replaySeqRef.current === seq) {
        setReplayLoading(false);
      }
    }
  }, [matchState, startNewReplayRequest, selectUnit, onNotify]);

  const toggleReplay = useCallback((): void => {
    if (replayOpen) {
      closeReplay();
    } else if (matchState?.lastRoundResolution) {
      void openInMatchReplay();
    }
  }, [replayOpen, closeReplay, matchState?.lastRoundResolution, openInMatchReplay]);

  const anyModalOpen = settingsOpen || reportTarget !== null || finishedPayload !== null;
  const selectedUnitCanCommand = Boolean(
    matchState &&
      matchState.viewerRole === "PLAYER" &&
      matchState.currentPhase === "PHASE_1_ACTION" &&
      !matchState.myOrdersLocked &&
      selectedUnitProvinceId !== null,
  );

  // Full keyboard shortcut controller using physical ev.code to bypass IME (Telex/VNI)
  useEffect(() => {
    if (!matchState) return;

    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.repeat) return;

      // Escape priority chain: Modal -> PublicChat -> Deselect unit -> ReplayBar -> Tactical Rail
      if (ev.key === "Escape") {
        if (settingsOpen) {
          ev.preventDefault();
          setSettingsOpen(false);
          return;
        }
        if (reportTarget !== null) {
          return; // ReportModal handles its own Escape
        }
        if (publicChatExpanded) {
          ev.preventDefault();
          setPublicChatExpanded(false);
          return;
        }
        if (selectedUnitProvinceId !== null) {
          ev.preventDefault();
          selectUnit(null);
          return;
        }
        if (disbandMode) {
          ev.preventDefault();
          setDisbandMode(false);
          return;
        }
        if (replayOpen) {
          ev.preventDefault();
          closeReplay();
          return;
        }
        if (drawerOpen) {
          ev.preventDefault();
          setDrawerOpen(false);
        }
        return;
      }

      if (isEditableTarget(ev.target)) return;
      if (reportTarget !== null || finishedPayload !== null) return;

      const code = resolveShortcutCode(ev);
      const noMods = !ev.ctrlKey && !ev.metaKey && !ev.altKey;

      // '?' opens/toggles MatchSettingsModal on HELP -> SHORTCUTS
      if (ev.key === "?" || (code === "Slash" && ev.shiftKey)) {
        ev.preventDefault();
        if (settingsOpen && settingsTab === "HELP" && helpSubTab === "SHORTCUTS") {
          setSettingsOpen(false);
        } else {
          setSettingsTab("HELP");
          setHelpSubTab("SHORTCUTS");
          setSettingsOpen(true);
        }
        return;
      }

      // 'M' toggles MatchSettingsModal
      if (noMods && (code === "KeyM" || code.toLowerCase() === "m")) {
        ev.preventDefault();
        setSettingsOpen((prev) => !prev);
        return;
      }

      // 'R' opens/toggles MatchSettingsModal on HELP -> RULES
      if (noMods && (code === "KeyR" || code.toLowerCase() === "r")) {
        ev.preventDefault();
        if (settingsOpen && settingsTab === "HELP" && helpSubTab === "RULES") {
          setSettingsOpen(false);
        } else {
          setSettingsTab("HELP");
          setHelpSubTab("RULES");
          setSettingsOpen(true);
        }
        return;
      }

      // 'L' opens/toggles MatchSettingsModal on DISPLAY (Legend)
      if (noMods && (code === "KeyL" || code.toLowerCase() === "l")) {
        ev.preventDefault();
        if (settingsOpen && settingsTab === "DISPLAY") {
          setSettingsOpen(false);
        } else {
          setSettingsTab("DISPLAY");
          setSettingsOpen(true);
        }
        return;
      }

      if (settingsOpen) return;

      // Ctrl+Enter locks/unlocks orders in Phase 1
      if (
        (ev.key === "Enter" || code === "Enter") &&
        (ev.ctrlKey || ev.metaKey) &&
        matchState.viewerRole === "PLAYER" &&
        matchState.currentPhase === "PHASE_1_ACTION" &&
        matchState.matchStatus === "ACTIVE"
      ) {
        ev.preventDefault();
        if (matchState.myOrdersLocked) unlockOrders();
        else lockOrders();
        return;
      }

      // HUD toggles
      const boundValues = new Set(Object.values(keybinds));
      if (noMods && code === keybinds.TOGGLE_HUD) {
        ev.preventDefault();
        setDrawerOpen((prev) => !prev);
        return;
      }
      if (
        noMods &&
        (code === "KeyV" || code.toLowerCase() === "v") &&
        matchState.lastRoundResolution
      ) {
        ev.preventDefault();
        setShowLastRoundOverlay(!showLastRoundOverlay);
        return;
      }
      if (
        noMods &&
        (code === "KeyH" || code.toLowerCase() === "h") &&
        matchState.lastRoundResolution
      ) {
        ev.preventDefault();
        toggleReplay();
        return;
      }
      if (noMods && (code === "KeyN" || code.toLowerCase() === "n")) {
        ev.preventDefault();
        handleToggleProvinceLabels();
        return;
      }

      // Map Zoom / Reset / Pan
      if (ev.key === "+" || ev.key === "=" || code === "Equal" || code === "NumpadAdd") {
        ev.preventDefault();
        mapRef.current?.zoomIn();
        return;
      }
      if (ev.key === "-" || ev.key === "_" || code === "Minus" || code === "NumpadSubtract") {
        ev.preventDefault();
        mapRef.current?.zoomOut();
        return;
      }
      if (
        code === "Digit0" ||
        code === "Numpad0" ||
        code === "KeyF" ||
        code.toLowerCase() === "f" ||
        code === "0"
      ) {
        ev.preventDefault();
        mapRef.current?.resetView();
        return;
      }
      if (code === "KeyW" || code.toLowerCase() === "w") {
        ev.preventDefault();
        mapRef.current?.panBy(0, PAN_STEP_PX);
        return;
      }
      if (code === "KeyS" || code.toLowerCase() === "s") {
        ev.preventDefault();
        mapRef.current?.panBy(0, -PAN_STEP_PX);
        return;
      }
      if (code === "KeyA" || code.toLowerCase() === "a") {
        ev.preventDefault();
        mapRef.current?.panBy(PAN_STEP_PX, 0);
        return;
      }
      if (code === "KeyD" || code.toLowerCase() === "d") {
        ev.preventDefault();
        mapRef.current?.panBy(-PAN_STEP_PX, 0);
        return;
      }

      // Arrow keys always pan map consistently
      if (ev.key === "ArrowUp" || code === "ArrowUp") {
        ev.preventDefault();
        mapRef.current?.panBy(0, PAN_STEP_PX);
        return;
      }
      if (ev.key === "ArrowDown" || code === "ArrowDown") {
        ev.preventDefault();
        mapRef.current?.panBy(0, -PAN_STEP_PX);
        return;
      }
      if (ev.key === "ArrowLeft" || code === "ArrowLeft") {
        ev.preventDefault();
        mapRef.current?.panBy(PAN_STEP_PX, 0);
        return;
      }
      if (ev.key === "ArrowRight" || code === "ArrowRight") {
        ev.preventDefault();
        mapRef.current?.panBy(-PAN_STEP_PX, 0);
        return;
      }

      // Lock / Unlock in Phase 1 (customizable, default Space)
      if (
        noMods &&
        (code === keybinds.LOCK_ORDERS || (keybinds.LOCK_ORDERS === "Space" && ev.key === " ")) &&
        matchState.viewerRole === "PLAYER" &&
        matchState.currentPhase === "PHASE_1_ACTION" &&
        matchState.matchStatus === "ACTIVE"
      ) {
        ev.preventDefault();
        if (matchState.myOrdersLocked) unlockOrders();
        else lockOrders();
        return;
      }

      // Tab / Shift+Tab:
      // - No unit selected -> cycle friendly units (prioritizing unordered units)
      // - Unit selected in Phase 1 -> cycle valid targets clockwise (Shift+Tab counter-clockwise)
      if (
        (ev.key === "Tab" || code === "Tab") &&
        matchState.viewerRole === "PLAYER" &&
        matchState.currentPhase === "PHASE_1_ACTION" &&
        !matchState.myOrdersLocked
      ) {
        ev.preventDefault();
        const step: 1 | -1 = ev.shiftKey ? -1 : 1;
        if (selectedUnitProvinceId !== null) {
          if (sortedValidTargets.length === 0) return;
          setKeyboardTargetProvinceId((prev) => {
            const idx = prev ? sortedValidTargets.indexOf(prev) : -1;
            if (idx === -1) {
              return step === 1
                ? (sortedValidTargets[0] ?? null)
                : (sortedValidTargets[sortedValidTargets.length - 1] ?? null);
            }
            const nextIdx =
              (idx + step + sortedValidTargets.length) % sortedValidTargets.length;
            return sortedValidTargets[nextIdx] ?? null;
          });
          return;
        }
        if (myUnitProvinceIds.length > 0) {
          const orderedSet = new Set(draftOrders.map((o) => o.unitProvinceId));
          const nextId = pickNextUnitByTab(myUnitProvinceIds, orderedSet, null, step);
          if (nextId) {
            if (replayOpen) closeReplay();
            selectUnit(nextId);
          }
        }
        return;
      }

      // Unit command shortcuts when a unit is selected in Phase 1
      if (!selectedUnitCanCommand || !selectedUnitProvinceId) return;

      const isAttackKey =
        code === keybinds.ATTACK || (!boundValues.has("KeyQ") && code === "KeyQ");
      if (isAttackKey) {
        ev.preventDefault();
        setAction("ATTACK");
        return;
      }
      const isDefendKey =
        code === keybinds.DEFEND || (!boundValues.has("KeyE") && code === "KeyE");
      if (isDefendKey) {
        ev.preventDefault();
        setAction("DEFEND");
        return;
      }
      const matchedRelicBtn = UNIT_RELIC_BUTTONS.find((btn) => keybinds[btn.action] === code);
      if (matchedRelicBtn) {
        ev.preventDefault();
        const avail = getRelicAvailability(
          matchState.myRelicBag,
          draftOrders,
          selectedAction,
          matchState.config.relicMode,
          selectedUnitProvinceId,
        );
        const opt = avail.find((o) => o.relic === matchedRelicBtn.relic);
        if (opt && !opt.disabled) {
          setRelic(selectedRelic === matchedRelicBtn.relic ? null : matchedRelicBtn.relic);
        }
        return;
      }
      if ((ev.key === "Enter" || code === "Enter") && keyboardTargetProvinceId) {
        ev.preventDefault();
        assignTarget(keyboardTargetProvinceId);
        setKeyboardTargetProvinceId(null);
        return;
      }
      if (
        ev.key === "Delete" ||
        ev.key === "Backspace" ||
        code === "Delete" ||
        code === "Backspace"
      ) {
        ev.preventDefault();
        removeOrder(selectedUnitProvinceId);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    matchState,
    settingsOpen,
    settingsTab,
    helpSubTab,
    reportTarget,
    finishedPayload,
    publicChatExpanded,
    setPublicChatExpanded,
    selectedUnitProvinceId,
    selectedUnitCanCommand,
    disbandMode,
    selectedAction,
    selectedRelic,
    draftOrders,
    myUnitProvinceIds,
    sortedValidTargets,
    keyboardTargetProvinceId,
    replayOpen,
    drawerOpen,
    showLastRoundOverlay,
    selectUnit,
    setAction,
    setRelic,
    assignTarget,
    defendIdleUnits,
    removeOrder,
    lockOrders,
    unlockOrders,
    setShowLastRoundOverlay,
    handleToggleProvinceLabels,
    closeReplay,
    toggleReplay,
    keybinds,
  ]);

  const hostUserId = currentRoom?.hostUserId ?? resolvedHostUserId;
  const isHost = Boolean(user && hostUserId && hostUserId === user.id);

  if (loading || !mapSnapshot || !matchState || !coreState) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-950 text-sm text-amber-200">
        Đang tải bản đồ và đồng bộ trạng thái trận đấu...
      </div>
    );
  }

  const selectReplayRound = async (roundNumber: number): Promise<void> => {
    const { seq, signal } = startNewReplayRequest();
    setReplaySelectedRound(roundNumber);
    setReplayLoading(true);
    try {
      const detail = await apiClient.getMatchRoundDetail(matchState.matchId, roundNumber, signal);
      if (replaySeqRef.current !== seq) return;
      setReplayResolution(detail);
    } catch (err) {
      if (signal.aborted || replaySeqRef.current !== seq) return;
      onNotify(err instanceof Error ? err.message : "Không tải được dữ liệu vòng này.");
    } finally {
      if (replaySeqRef.current === seq) {
        setReplayLoading(false);
      }
    }
  };

  const handleProvinceClick = (provinceId: string): void => {
    if (replayOpen) {
      closeReplay();
    }

    if (!provinceId) {
      selectUnit(null);
      return;
    }

    if (matchState.viewerRole !== "PLAYER" || matchState.myWarlordId === null) {
      return;
    }

    if (matchState.currentPhase === "PHASE_2_BUILD_DISBAND") {
      if (buildSubmittedRound === matchState.currentRound) return;
      toggleBuildProvince(provinceId);
      return;
    }

    if (matchState.currentPhase !== "PHASE_1_ACTION" || matchState.myOrdersLocked) {
      return;
    }

    if (disbandMode && pendingBuildDelta < 0) {
      const isOwnUnit = matchState.units.some(
        (u) => u.provinceId === provinceId && u.warlordId === matchState.myWarlordId,
      );
      if (!isOwnUnit) return;
      const alreadyMarked = buildSelection.includes(provinceId);
      const required = Math.abs(pendingBuildDelta);
      toggleBuildProvince(provinceId);
      if (!alreadyMarked && buildSelection.length + 1 >= required) {
        setDisbandMode(false);
      }
      return;
    }

    if (
      selectedUnitProvinceId === null &&
      pendingBuildDelta > 0 &&
      (validSpawnProvinceIds.includes(provinceId) || buildSelection.includes(provinceId))
    ) {
      toggleBuildProvince(provinceId);
      return;
    }

    if (selectedUnitProvinceId === provinceId) {
      const existing = draftOrders.find((o) => o.unitProvinceId === provinceId);
      const isAlreadySelfDefend =
        existing?.actionType === "DEFEND" && existing.targetProvinceId === provinceId;
      if (selectedAction === "DEFEND") {
        if (!isAlreadySelfDefend || selectedRelic !== (existing?.relic ?? null)) {
          assignTarget(provinceId);
        } else {
          selectUnit(null);
        }
        return;
      }
      if (!isAlreadySelfDefend) {
        setAction("DEFEND");
        setRelic(null);
        assignTarget(provinceId);
      } else {
        selectUnit(null);
      }
      return;
    }

    if (selectedUnitProvinceId && currentValidTargets.includes(provinceId)) {
      assignTarget(provinceId);
      return;
    }

    const unit = matchState.units.find((u) => u.provinceId === provinceId);
    if (unit && unit.warlordId === matchState.myWarlordId) {
      selectUnit(provinceId);
    } else {
      selectUnit(null);
    }
  };

  const handleProvinceRightClick = (provinceId: string): void => {
    if (
      matchState.viewerRole !== "PLAYER" ||
      matchState.currentPhase !== "PHASE_1_ACTION" ||
      matchState.myOrdersLocked
    ) {
      return;
    }
    if (!provinceId) {
      selectUnit(null);
      return;
    }
    const hasDraft = draftOrders.some((o) => o.unitProvinceId === provinceId);
    if (hasDraft) {
      removeOrder(provinceId);
      return;
    }
    if (selectedUnitProvinceId !== null) {
      selectUnit(null);
    }
  };

  const handleProvinceDoubleClick = (provinceId: string): void => {
    if (
      matchState.viewerRole !== "PLAYER" ||
      matchState.myWarlordId === null ||
      matchState.currentPhase !== "PHASE_1_ACTION" ||
      matchState.myOrdersLocked
    ) {
      return;
    }
    const unit = matchState.units.find(
      (u) => u.provinceId === provinceId && u.warlordId === matchState.myWarlordId,
    );
    if (!unit) return;
    if (replayOpen) closeReplay();
    selectUnit(provinceId);
    setAction("DEFEND");
    setRelic(null);
    assignTarget(provinceId);
  };

  const handleReturn = (): void => {
    replayAbortRef.current?.abort();
    setChatMatchContext(null, []);
    leaveMatch();
    onBackToLobby();
  };

  const handleReportMessage = (info: ReportMessageInfo): void => {
    setReportTarget({
      targetWarlordId: info.targetWarlordId,
      targetDisplayName: info.senderDisplayName,
      channelId: info.channelId,
      messageId: info.messageId,
      roundNumber: info.roundNumber,
    });
  };

  const handleReportFaction = (warlordId: WarlordId, displayName: string): void => {
    setReportTarget({
      targetWarlordId: warlordId,
      targetDisplayName: displayName,
      roundNumber: matchState.currentRound,
    });
  };

  const displayedResolution =
    replayOpen && replayResolution ? replayResolution : matchState.lastRoundResolution;
  const displayedShowOverlay = (replayOpen && replayResolution !== null) || showLastRoundOverlay;

  const canShowPublicChat =
    matchState.config.publicChatEnabled &&
    (matchState.viewerRole === "PLAYER" || matchState.config.spectatorChatWithAlive);
  const draftOrdersTopOffsetPx =
    canShowPublicChat && tftChatPosition.x < 330
      ? Math.max(198, tftChatPosition.y + (publicChatExpanded ? 262 : 134))
      : 64;

  const renderUnitCommandStrip = (): React.JSX.Element | null => {
    if (!selectedUnitCanCommand || !selectedUnitProvinceId || replayOpen) return null;
    const hasDraftOrder = draftOrders.some((o) => o.unitProvinceId === selectedUnitProvinceId);
    const availability = getRelicAvailability(
      matchState.myRelicBag,
      draftOrders,
      selectedAction,
      matchState.config.relicMode,
      selectedUnitProvinceId,
    );
    const availByRelic = new Map(availability.map((opt) => [opt.relic, opt]));

    return (
      <div
        role="toolbar"
        aria-label={`Điều khiển quân ${provinceNameById.get(selectedUnitProvinceId) ?? selectedUnitProvinceId}`}
        className="pointer-events-auto flex max-w-full flex-nowrap items-center justify-start gap-1.5 overflow-x-auto rounded-2xl border border-amber-500/65 bg-slate-950/92 px-3 py-1.5 text-xs shadow-2xl backdrop-blur-md sm:flex-wrap sm:justify-center sm:overflow-visible"
      >
        <span className="mr-0.5 max-w-[120px] shrink-0 truncate font-semibold text-amber-200">
          {provinceNameById.get(selectedUnitProvinceId) ?? selectedUnitProvinceId}
        </span>

        <button
          type="button"
          aria-pressed={selectedAction === "ATTACK"}
          onClick={(ev) => {
            ev.currentTarget.blur();
            setAction("ATTACK");
          }}
          className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition max-sm:min-h-11 max-sm:px-3 ${
            selectedAction === "ATTACK"
              ? "border-rose-400 bg-rose-600 text-white"
              : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
          }`}
        >
          <span>⚔ Công</span>
          {showKeybindBadges && (
            <kbd
              aria-hidden="true"
              className="rounded border border-current/30 bg-slate-950/40 px-1 py-0.2 font-mono text-[9px] max-sm:hidden [@media(pointer:coarse)]:hidden"
            >
              {formatKeyCodeLabel(keybinds.ATTACK)}
            </kbd>
          )}
        </button>

        <button
          type="button"
          aria-pressed={selectedAction === "DEFEND"}
          onClick={(ev) => {
            ev.currentTarget.blur();
            setAction("DEFEND");
          }}
          className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition max-sm:min-h-11 max-sm:px-3 ${
            selectedAction === "DEFEND"
              ? "border-sky-400 bg-sky-600 text-white"
              : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
          }`}
        >
          <span>🛡 Thủ</span>
          {showKeybindBadges && (
            <kbd
              aria-hidden="true"
              className="rounded border border-current/30 bg-slate-950/40 px-1 py-0.2 font-mono text-[9px] max-sm:hidden [@media(pointer:coarse)]:hidden"
            >
              {formatKeyCodeLabel(keybinds.DEFEND)}
            </kbd>
          )}
        </button>

        <div className="h-5 w-px shrink-0 bg-slate-700/80" />

        {UNIT_RELIC_BUTTONS.map((btn) => {
          const opt = availByRelic.get(btn.relic);
          const disabled = !opt || opt.disabled;
          const active = selectedRelic === btn.relic && !disabled;
          return (
            <button
              key={btn.relic}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              title={opt?.reason ?? btn.label}
              onClick={(ev) => {
                ev.currentTarget.blur();
                if (!disabled) {
                  setRelic(active ? null : btn.relic);
                }
              }}
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition max-sm:min-h-11 max-sm:px-3 ${
                active
                  ? "border-amber-300 bg-amber-500 text-slate-950"
                  : disabled
                    ? "cursor-not-allowed border-slate-800 bg-slate-950/60 text-slate-400 opacity-35 grayscale"
                    : "border-amber-500/60 bg-slate-800 text-amber-200 hover:bg-slate-700"
              }`}
            >
              <span>
                {btn.icon} {btn.label}
              </span>
              {showKeybindBadges && (
                <kbd
                  aria-hidden="true"
                  className="rounded border border-current/30 bg-slate-950/40 px-1 py-0.2 font-mono text-[9px] max-sm:hidden [@media(pointer:coarse)]:hidden"
                >
                  {formatKeyCodeLabel(keybinds[btn.action])}
                </kbd>
              )}
            </button>
          );
        })}

        {hasDraftOrder && (
          <button
            type="button"
            onClick={(ev) => {
              ev.currentTarget.blur();
              removeOrder(selectedUnitProvinceId);
              selectUnit(null);
            }}
            aria-label="Xóa lệnh nháp"
            title="Xóa lệnh nháp (Del)"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-800/60 text-rose-300 hover:bg-rose-950 max-sm:h-11 max-sm:w-11"
          >
            🗑
          </button>
        )}

        <button
          type="button"
          onClick={(ev) => {
            ev.currentTarget.blur();
            selectUnit(null);
          }}
          aria-label="Hủy chọn quân"
          title="Hủy chọn quân (Esc)"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white max-sm:h-11 max-sm:w-11"
        >
          ✕
        </button>
      </div>
    );
  };

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#2d515d] text-slate-100">
      {/* Full-viewport interactive map */}
      <div className="absolute inset-0">
        <MapBoardSvg
          ref={mapRef}
          mapSnapshot={mapSnapshot}
          mode="match"
          coreState={coreState}
          currentPhase={matchState.currentPhase}
          myWarlordId={matchState.myWarlordId}
          units={matchState.units}
          cities={matchState.cities}
          dynamicRelicDrops={matchState.dynamicRelicDrops}
          draftOrders={draftOrders}
          lastRoundResolution={displayedResolution}
          showLastRoundOverlay={displayedShowOverlay}
          phase2FxResolution={phase2FxResolution}
          showProvinceLabels={showProvinceLabels}
          selectedUnitProvinceId={selectedUnitProvinceId}
          selectedAction={selectedAction}
          selectedRelic={selectedRelic}
          buildSelection={buildSelection}
          disbandMode={disbandMode}
          pendingBuildDelta={pendingBuildDelta}
          validSpawnProvinceIds={validSpawnProvinceIds}
          keyboardTargetProvinceId={keyboardTargetProvinceId}
          onProvinceClick={handleProvinceClick}
          onProvinceShiftClick={handleProvinceShiftClick}
          onProvinceRightClick={handleProvinceRightClick}
          onProvinceDoubleClick={handleProvinceDoubleClick}
        />
      </div>

      {/* Top Floating Bar */}
      <MatchHeaderBar
        matchState={matchState}
        clockOffsetMs={clockOffsetMs}
        connectionStatus={connectionStatus}
        myCityCount={myCityCount}
        myUnitCount={myUnitProvinceIds.length}
        drawerOpen={drawerOpen}
        settingsOpen={settingsOpen}
        onToggleDrawer={() => setDrawerOpen((prev) => !prev)}
        onToggleSettings={() => setSettingsOpen((prev) => !prev)}
        onBackToLobby={handleReturn}
      />

      {/* TFT-style final-10s warning pulse & phase transition banner */}
      <TftUrgentBorder matchState={matchState} clockOffsetMs={clockOffsetMs} />
      <TftPhaseBanner matchState={matchState} />

      {/* Bottom-Center Dock (unit command bar right above MatchActionDock) */}
      <div className="pointer-events-none fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 z-25 flex w-[calc(100vw-1rem)] max-w-fit -translate-x-1/2 flex-col items-center gap-2">
        {replayOpen ? (
          <ReplayBar
            inline={true}
            roundNumbers={replayRounds}
            selectedRound={replaySelectedRound}
            resolution={replayResolution}
            isFullReplay={false}
            loading={replayLoading}
            onSelectRound={(n) => void selectReplayRound(n)}
            onClose={closeReplay}
          />
        ) : (
          <>
            {renderUnitCommandStrip()}
            <MatchActionDock
              matchState={matchState}
              coreState={coreState}
              buildSelection={buildSelection}
              buildSubmitted={
                matchState.currentPhase === "PHASE_2_BUILD_DISBAND" &&
                buildSubmittedRound === matchState.currentRound
              }
              draftOrderCount={draftOrders.length}
              myUnitCount={myUnitProvinceIds.length}
              isHost={isHost}
              disbandMode={disbandMode}
              pendingBuildDelta={pendingBuildDelta}
              validSpawnProvinceIds={validSpawnProvinceIds}
              showKeybindBadges={showKeybindBadges}
              keybinds={keybinds}
              onLockOrders={lockOrders}
              onUnlockOrders={unlockOrders}
              onForceAdvance={forceAdvance}
              onSubmitBuild={submitBuildDisband}
              onToggleDisbandMode={handleToggleDisbandMode}
              onSelectNextUnorderedUnit={handleSelectNextUnorderedUnit}
              onDefendIdleUnits={() => {
                defendIdleUnits();
              }}
            />
          </>
        )}
      </div>

      {/* Left Floating Priority Rail (only visible when >= 2 friendly ATTACK orders share a target) */}
      <DraftOrdersRail
        isOpen={drawerOpen}
        mapSnapshot={mapSnapshot}
        matchState={matchState}
        draftOrders={draftOrders}
        myUnitCount={myUnitProvinceIds.length}
        topOffsetPx={draftOrdersTopOffsetPx}
        onReorderOrder={reorderDraftOrder}
        onRemoveOrder={removeOrder}
      />

      {/* Right Floating Scoreboard Rail (TFT style) */}
      <ScoreboardRail
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        matchState={matchState}
        onReportFaction={handleReportFaction}
      />

      {/* Diplomacy Chat overlays */}
      <PublicChatOverlay
        matchState={matchState}
        onReportMessage={handleReportMessage}
        suppressGlobalEnter={selectedUnitCanCommand || anyModalOpen}
      />
      <ChatHeadsDock matchState={matchState} onReportMessage={handleReportMessage} />
      <SpectatorChatOverlay matchState={matchState} onReportMessage={handleReportMessage} />

      <MatchSettingsModal
        open={settingsOpen}
        activeTab={settingsTab}
        helpSubTab={helpSubTab}
        matchState={matchState}
        showProvinceLabels={showProvinceLabels}
        showLastRoundOverlay={showLastRoundOverlay}
        showKeybindBadges={showKeybindBadges}
        keybinds={keybinds}
        onChangeTab={setSettingsTab}
        onChangeHelpSubTab={setHelpSubTab}
        onToggleProvinceLabels={handleToggleProvinceLabels}
        onToggleLastRoundOverlay={setShowLastRoundOverlay}
        onToggleKeybindBadges={handleToggleKeybindBadges}
        onRebindKey={handleRebindKey}
        onResetKeybinds={handleResetKeybinds}
        onOpenReplayBar={() => {
          void openInMatchReplay();
        }}
        onVoteDraw={voteDraw}
        onSurrender={surrender}
        onClose={() => setSettingsOpen(false)}
      />

      <ReportModal
        matchId={matchState.matchId}
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmitted={onNotify}
      />

      {finishedPayload && (
        <MatchFinishedModal
          payload={finishedPayload}
          onReturnToLobby={handleReturn}
          onViewReplay={() => {
            const finishedMatchId = matchState.matchId;
            setChatMatchContext(null, []);
            leaveMatch();
            onOpenFullReplay(finishedMatchId);
          }}
        />
      )}
    </div>
  );
}
