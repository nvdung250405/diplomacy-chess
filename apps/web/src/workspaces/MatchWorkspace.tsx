import {
  createRelicPlugin,
  getValidTargets,
  type RoundResolution,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { MapBoardSvg } from "../modules/board-renderer/index.js";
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
  useAuthStore,
  useLobbyStore,
  useMatchStore,
} from "../modules/lobby-network/index.js";
import {
  MatchFinishedModal,
  MatchHeaderBar,
  OrderCommandBar,
  ReplayBar,
  ReportModal,
  TacticalSidebar,
  getReplayRoundNumbers,
  type ReportModalTarget,
} from "../modules/tactical-controls/index.js";

export interface MatchWorkspaceProps {
  readonly onBackToLobby: () => void;
  readonly onOpenFullReplay: (matchId: string) => void;
  readonly onNotify: (msg: string) => void;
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
    showLastRoundOverlay,
    loading,
    selectUnit,
    setAction,
    setRelic,
    assignTarget,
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
      showLastRoundOverlay: s.showLastRoundOverlay,
      loading: s.loading,
      selectUnit: s.selectUnit,
      setAction: s.setAction,
      setRelic: s.setRelic,
      assignTarget: s.assignTarget,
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

  const [replayOpen, setReplayOpen] = useState(false);
  const [replayRounds, setReplayRounds] = useState<number[]>([]);
  const [replaySelectedRound, setReplaySelectedRound] = useState<number | null>(null);
  const [replayResolution, setReplayResolution] = useState<RoundResolution | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportModalTarget | null>(null);
  const [resolvedHostUserId, setResolvedHostUserId] = useState<string | null>(null);

  const replayAbortRef = useRef<AbortController | null>(null);
  const replaySeqRef = useRef(0);

  // Sync chat channels from authoritative matchState
  useEffect(() => {
    if (!matchState) return;
    setChatMatchContext(matchState.matchId, matchState.chatChannels);
  }, [matchState, setChatMatchContext]);

  // Dynamic document.title synced with current round
  const currentRound = matchState?.currentRound ?? null;
  useEffect(() => {
    if (currentRound === null) return;
    document.title = `Trận đấu • Vòng ${currentRound} — Đại Việt Cổ Đồ`;
  }, [currentRound]);

  // Abort any in-flight replay fetch on unmount
  useEffect(() => {
    return () => {
      replayAbortRef.current?.abort();
    };
  }, []);

  const closeReplay = useCallback((): void => {
    replayAbortRef.current?.abort();
    replaySeqRef.current += 1;
    setReplayOpen(false);
    setReplayResolution(null);
    setReplaySelectedRound(null);
    setReplayLoading(false);
  }, []);

  // Unified Escape shortcut: deselect unit or close in-match Replay bar
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key !== "Escape") return;
      if (reportTarget || publicChatExpanded) return;
      if (selectedUnitProvinceId !== null) {
        ev.preventDefault();
        selectUnit(null);
      } else if (replayOpen) {
        ev.preventDefault();
        closeReplay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [reportTarget, publicChatExpanded, selectedUnitProvinceId, replayOpen, selectUnit, closeReplay]);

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

  const hostUserId = currentRoom?.hostUserId ?? resolvedHostUserId;
  const isHost = Boolean(user && hostUserId && hostUserId === user.id);

  if (loading || !mapSnapshot || !matchState || !coreState) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-sm text-amber-200">
        Đang tải bản đồ và đồng bộ trạng thái trận đấu...
      </div>
    );
  }

  const startNewReplayRequest = (): { seq: number; signal: AbortSignal } => {
    replayAbortRef.current?.abort();
    const controller = new AbortController();
    replayAbortRef.current = controller;
    replaySeqRef.current += 1;
    return { seq: replaySeqRef.current, signal: controller.signal };
  };

  const openInMatchReplay = async (): Promise<void> => {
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
  };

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
      toggleBuildProvince(provinceId);
      return;
    }

    if (matchState.currentPhase !== "PHASE_1_ACTION" || matchState.myOrdersLocked) {
      return;
    }

    if (selectedUnitProvinceId) {
      const hooks = createRelicPlugin(coreState.config);
      const validTargets = getValidTargets(
        coreState,
        matchState.myWarlordId,
        selectedUnitProvinceId,
        selectedAction,
        selectedRelic,
        hooks,
      );
      if (validTargets.includes(provinceId)) {
        assignTarget(provinceId);
        return;
      }
    }

    const unit = matchState.units.find((u) => u.provinceId === provinceId);
    if (unit && unit.warlordId === matchState.myWarlordId) {
      selectUnit(provinceId);
    } else {
      selectUnit(null);
    }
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

  const selectedUnitCanCommand =
    matchState.viewerRole === "PLAYER" &&
    matchState.currentPhase === "PHASE_1_ACTION" &&
    !matchState.myOrdersLocked &&
    selectedUnitProvinceId !== null;

  const displayedResolution = replayOpen && replayResolution ? replayResolution : matchState.lastRoundResolution;
  const displayedShowOverlay = (replayOpen && replayResolution !== null) || showLastRoundOverlay;

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100 lg:h-screen lg:overflow-hidden">
      <MatchHeaderBar
        matchState={matchState}
        clockOffsetMs={clockOffsetMs}
        connectionStatus={connectionStatus}
        onBackToLobby={handleReturn}
      />

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        <div className="relative min-h-[420px] p-3 lg:col-span-9">
          <MapBoardSvg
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
            selectedUnitProvinceId={selectedUnitProvinceId}
            selectedAction={selectedAction}
            selectedRelic={selectedRelic}
            buildSelection={buildSelection}
            onProvinceClick={handleProvinceClick}
            onProvinceShiftClick={handleProvinceShiftClick}
          />

          {!replayOpen && selectedUnitCanCommand && selectedUnitProvinceId && (
            <OrderCommandBar
              provinceName={provinceNameById.get(selectedUnitProvinceId) ?? selectedUnitProvinceId}
              selectedUnitProvinceId={selectedUnitProvinceId}
              selectedAction={selectedAction}
              selectedRelic={selectedRelic}
              relicBag={matchState.myRelicBag}
              relicMode={matchState.config.relicMode}
              draftOrders={draftOrders}
              onSelectAction={setAction}
              onSelectRelic={setRelic}
              onCancel={() => selectUnit(null)}
            />
          )}

          {replayOpen && (
            <ReplayBar
              roundNumbers={replayRounds}
              selectedRound={replaySelectedRound}
              resolution={replayResolution}
              isFullReplay={false}
              loading={replayLoading}
              onSelectRound={(n) => void selectReplayRound(n)}
              onClose={closeReplay}
            />
          )}
        </div>

        <div className="min-h-0 lg:col-span-3 lg:overflow-y-auto">
          <TacticalSidebar
            mapSnapshot={mapSnapshot}
            matchState={matchState}
            coreState={coreState}
            draftOrders={draftOrders}
            buildSelection={buildSelection}
            isHost={isHost}
            showLastRoundOverlay={showLastRoundOverlay}
            onReorderOrder={reorderDraftOrder}
            onRemoveOrder={removeOrder}
            onLockOrders={lockOrders}
            onUnlockOrders={unlockOrders}
            onForceAdvance={forceAdvance}
            onSubmitBuild={submitBuildDisband}
            onVoteDraw={voteDraw}
            onSurrender={surrender}
            onToggleLastRoundOverlay={setShowLastRoundOverlay}
            onOpenReplay={() => void openInMatchReplay()}
            onReportFaction={handleReportFaction}
          />
        </div>
      </div>

      {/* Diplomacy Chat overlays */}
      <PublicChatOverlay matchState={matchState} onReportMessage={handleReportMessage} />
      <ChatHeadsDock matchState={matchState} onReportMessage={handleReportMessage} />
      <SpectatorChatOverlay matchState={matchState} onReportMessage={handleReportMessage} />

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
