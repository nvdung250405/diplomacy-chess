import {
  WARLORD_MAP,
  createRelicPlugin,
  getValidTargets,
  type RoundResolution,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import { useEffect, useMemo, useState } from "react";
import { MapBoardSvg } from "./modules/board-renderer/index.js";
import {
  ChatHeadsDock,
  PublicChatOverlay,
  SpectatorChatOverlay,
  useChatStore,
  type ReportMessageInfo,
} from "./modules/chat-overlay/index.js";
import {
  AuthView,
  LobbyView,
  RoomDetailView,
  UpgradeGuestModal,
  apiClient,
  buildCoreStateFromScoped,
  useAuthStore,
  useLobbyStore,
  useMatchStore,
  type FullMatchReplay,
} from "./modules/lobby-network/index.js";
import {
  MatchFinishedModal,
  MatchHeaderBar,
  OrderCommandBar,
  ReplayBar,
  ReportModal,
  TacticalSidebar,
  getFinishReasonLabel,
  getReplayRoundNumbers,
  type ReportModalTarget,
} from "./modules/tactical-controls/index.js";

type AppRoute =
  | { readonly view: "lobby" }
  | { readonly view: "room"; readonly roomCode: string }
  | { readonly view: "match"; readonly matchId: string }
  | { readonly view: "replay"; readonly matchId: string };

function parseHashRoute(): AppRoute {
  const hash = window.location.hash.replace(/^#/, "");
  const roomMatch = /^\/room\/([A-Za-z0-9_-]{4,12})$/.exec(hash);
  if (roomMatch && roomMatch[1]) {
    return { view: "room", roomCode: roomMatch[1].toUpperCase() };
  }
  const matchMatch = /^\/match\/([0-9a-fA-F-]{36})$/.exec(hash);
  if (matchMatch && matchMatch[1]) {
    return { view: "match", matchId: matchMatch[1] };
  }
  const replayMatch = /^\/replay\/([0-9a-fA-F-]{36})$/.exec(hash);
  if (replayMatch && replayMatch[1]) {
    return { view: "replay", matchId: replayMatch[1] };
  }
  return { view: "lobby" };
}

function setHash(path: string): void {
  const next = `#${path}`;
  if (window.location.hash !== next) {
    window.location.hash = next;
  }
}

function ReplayWorkspace({
  matchId,
  onBackToLobby,
}: {
  readonly matchId: string;
  readonly onBackToLobby: () => void;
}) {
  const [replay, setReplay] = useState<FullMatchReplay | null>(null);
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiClient
      .getMatchReplay(matchId)
      .then((data) => {
        if (!active) return;
        setReplay(data);
        const firstRound = data.rounds[0]?.roundNumber ?? null;
        setSelectedRound(firstRound);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Không tải được dữ liệu Full Replay.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [matchId]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-sm text-amber-200">
        Đang tải Full Replay...
      </div>
    );
  }

  if (error || !replay) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-slate-950 p-6 text-center text-slate-200">
        <div className="rounded-xl border border-rose-500/50 bg-rose-950/60 px-5 py-3 text-sm text-rose-200">
          {error ?? "Không tìm thấy Replay."}
        </div>
        <button
          type="button"
          onClick={onBackToLobby}
          className="rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400"
        >
          Quay về Sảnh chờ
        </button>
      </div>
    );
  }

  const roundNumbers = replay.rounds.map((r) => r.roundNumber).sort((a, b) => a - b);
  const activeResolution =
    replay.rounds.find((r) => r.roundNumber === selectedRound) ?? replay.rounds[0] ?? null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-900/40 bg-slate-900/95 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-3">
          <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300 uppercase">
            Full Replay
          </span>
          <span className="font-bold text-amber-50">{getFinishReasonLabel(replay.finishReason)}</span>
          <span className="font-mono text-[11px] text-slate-400">
            Map {replay.config.mapSize} • mapSeed {replay.mapSeed} • rngSeed {replay.rngSeed}
          </span>
        </div>
        <button
          type="button"
          onClick={onBackToLobby}
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
        >
          Quay về Sảnh chờ
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        <div className="relative min-h-[420px] p-3 lg:col-span-9">
          <MapBoardSvg
            mapSnapshot={replay.mapSnapshot}
            mode="preview"
            lastRoundResolution={activeResolution}
            showLastRoundOverlay={activeResolution !== null}
          />
          <ReplayBar
            roundNumbers={roundNumbers}
            selectedRound={selectedRound}
            resolution={activeResolution}
            isFullReplay={true}
            onSelectRound={setSelectedRound}
            onClose={onBackToLobby}
          />
        </div>

        <aside className="flex flex-col gap-3 overflow-y-auto border-l border-amber-900/40 bg-slate-900/95 p-4 text-xs lg:col-span-3">
          <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
            <h2 className="mb-2 font-bold text-amber-200">Phe chiến thắng</h2>
            <div className="flex flex-wrap gap-1.5">
              {replay.winnerWarlordIds.map((id) => (
                <span
                  key={id}
                  className="rounded-full border border-amber-400 bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-200"
                >
                  🏆 {WARLORD_MAP[id].name}
                </span>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
            <h2 className="mb-2 font-bold text-amber-100">Danh tính thật đã mở</h2>
            <div className="space-y-1.5">
              {replay.revealedIdentities.map((item) => {
                const wl = WARLORD_MAP[item.warlordId];
                return (
                  <div
                    key={item.warlordId}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: wl.color }}
                      />
                      <span className="truncate font-semibold text-slate-100">{wl.name}</span>
                    </div>
                    <span className="truncate text-[11px] text-amber-300">{item.username}</span>
                  </div>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function MatchWorkspace({
  onBackToLobby,
  onOpenFullReplay,
  onNotify,
}: {
  readonly onBackToLobby: () => void;
  readonly onOpenFullReplay: (matchId: string) => void;
  readonly onNotify: (msg: string) => void;
}) {
  const { user } = useAuthStore();
  const { currentRoom } = useLobbyStore();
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
  } = useMatchStore();
  const handleProvinceShiftClick = useChatStore((s) => s.handleProvinceShiftClick);
  const setChatMatchContext = useChatStore((s) => s.setMatchContext);

  const [replayOpen, setReplayOpen] = useState(false);
  const [replayRounds, setReplayRounds] = useState<number[]>([]);
  const [replaySelectedRound, setReplaySelectedRound] = useState<number | null>(null);
  const [replayResolution, setReplayResolution] = useState<RoundResolution | null>(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportModalTarget | null>(null);

  // Sync chat channels from authoritative matchState
  useEffect(() => {
    if (!matchState) return;
    setChatMatchContext(matchState.matchId, matchState.chatChannels);
  }, [matchState, setChatMatchContext]);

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

  const isHost = Boolean(user && currentRoom && currentRoom.hostUserId === user.id);

  if (loading || !mapSnapshot || !matchState || !coreState) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-sm text-amber-200">
        Đang tải bản đồ và đồng bộ trạng thái trận đấu...
      </div>
    );
  }

  const openInMatchReplay = async (): Promise<void> => {
    setReplayOpen(true);
    setReplayLoading(true);
    try {
      const list = await apiClient.listMatchRounds(matchState.matchId);
      const numbers = getReplayRoundNumbers(list.rounds);
      setReplayRounds(numbers);
      const latest = numbers[numbers.length - 1] ?? null;
      if (latest !== null) {
        setReplaySelectedRound(latest);
        const detail = await apiClient.getMatchRoundDetail(matchState.matchId, latest);
        setReplayResolution(detail);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không tải được danh sách vòng Replay.");
    } finally {
      setReplayLoading(false);
    }
  };

  const selectReplayRound = async (roundNumber: number): Promise<void> => {
    setReplaySelectedRound(roundNumber);
    setReplayLoading(true);
    try {
      const detail = await apiClient.getMatchRoundDetail(matchState.matchId, roundNumber);
      setReplayResolution(detail);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Không tải được dữ liệu vòng này.");
    } finally {
      setReplayLoading(false);
    }
  };

  const closeReplay = (): void => {
    setReplayOpen(false);
    setReplayResolution(null);
    setReplaySelectedRound(null);
  };

  const handleProvinceClick = (provinceId: string): void => {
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
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <MatchHeaderBar
        matchState={matchState}
        clockOffsetMs={clockOffsetMs}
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

          {selectedUnitCanCommand && selectedUnitProvinceId && (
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

        <div className="min-h-0 lg:col-span-3">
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

export function App() {
  const { user, hydrated, hydrateFromStorage } = useAuthStore();
  const {
    currentRoom,
    startedMatchId,
    error: lobbyError,
    openRoom,
    clearStartedMatchId,
    clearError: clearLobbyError,
    bindSocketEvents: bindLobbySocket,
  } = useLobbyStore();
  const {
    matchId,
    error: matchError,
    lastSocketError,
    enterMatch,
    leaveMatch,
    clearError: clearMatchError,
    bindSocketEvents: bindMatchSocket,
  } = useMatchStore();
  const bindChatSocket = useChatStore((s) => s.bindSocketEvents);

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [replayMatchId, setReplayMatchId] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  // Hydrate auth on mount
  useEffect(() => {
    void hydrateFromStorage();
  }, [hydrateFromStorage]);

  // Bind Socket.IO events for lobby, match & diplomacy chat once mounted
  useEffect(() => {
    const offLobby = bindLobbySocket();
    const offMatch = bindMatchSocket();
    const offChat = bindChatSocket();
    return () => {
      offLobby();
      offMatch();
      offChat();
    };
  }, [bindLobbySocket, bindMatchSocket, bindChatSocket]);

  // Restore hash route (#/room/:code, #/match/:id, or #/replay/:id) after auth hydration
  useEffect(() => {
    if (!hydrated || !user) return;
    const route = parseHashRoute();
    if (route.view === "replay" && replayMatchId !== route.matchId) {
      setReplayMatchId(route.matchId);
    } else if (route.view === "match" && matchId !== route.matchId) {
      setReplayMatchId(null);
      void enterMatch(route.matchId);
    } else if (
      route.view === "room" &&
      currentRoom?.roomCode !== route.roomCode &&
      !matchId &&
      !replayMatchId
    ) {
      void openRoom(route.roomCode);
    }
  }, [hydrated, user, matchId, replayMatchId, currentRoom?.roomCode, enterMatch, openRoom]);

  // Transition automatically into match when room starts
  useEffect(() => {
    if (!startedMatchId) return;
    clearStartedMatchId();
    setReplayMatchId(null);
    setHash(`/match/${startedMatchId}`);
    void enterMatch(startedMatchId);
  }, [startedMatchId, clearStartedMatchId, enterMatch]);

  // Auto-dismiss error/info toasts after 4.5s
  const toastMessage = lastSocketError?.message ?? matchError ?? lobbyError;
  useEffect(() => {
    if (!toastMessage) return;
    const id = window.setTimeout(() => {
      clearLobbyError();
      clearMatchError();
    }, 4500);
    return () => window.clearTimeout(id);
  }, [toastMessage, clearLobbyError, clearMatchError]);

  useEffect(() => {
    if (!infoNotice) return;
    const id = window.setTimeout(() => setInfoNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [infoNotice]);

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-amber-200">
        Đang khởi tạo Đại Việt Cổ Đồ...
      </div>
    );
  }

  if (!user) {
    return <AuthView />;
  }

  const goToLobby = (): void => {
    setReplayMatchId(null);
    leaveMatch();
    setHash("/");
  };

  const openFullReplay = (id: string): void => {
    leaveMatch();
    setReplayMatchId(id);
    setHash(`/replay/${id}`);
  };

  const resumeMatch = (id: string): void => {
    setReplayMatchId(null);
    setHash(`/match/${id}`);
    void enterMatch(id);
  };

  return (
    <>
      {replayMatchId ? (
        <ReplayWorkspace matchId={replayMatchId} onBackToLobby={goToLobby} />
      ) : matchId ? (
        <MatchWorkspace
          onBackToLobby={goToLobby}
          onOpenFullReplay={openFullReplay}
          onNotify={setInfoNotice}
        />
      ) : currentRoom ? (
        <RoomDetailView onLeftRoom={() => setHash("/")} />
      ) : (
        <LobbyView
          onOpenUpgradeModal={() => setUpgradeOpen(true)}
          onEnterRoom={(code) => setHash(`/room/${code}`)}
          onResumeMatch={resumeMatch}
          onOpenReplay={openFullReplay}
        />
      )}

      <UpgradeGuestModal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} />

      {infoNotice && !toastMessage && (
        <div
          role="status"
          className="fixed top-4 right-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-emerald-500/60 bg-emerald-950/95 px-4 py-2.5 text-xs text-emerald-100 shadow-2xl"
        >
          <span className="flex-1">{infoNotice}</span>
          <button
            type="button"
            onClick={() => setInfoNotice(null)}
            className="text-emerald-300 hover:text-white"
          >
            ✕
          </button>
        </div>
      )}

      {toastMessage && (
        <div
          role="alert"
          className="fixed top-4 right-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-rose-500/60 bg-rose-950/95 px-4 py-2.5 text-xs text-rose-100 shadow-2xl"
        >
          <span className="flex-1">{toastMessage}</span>
          <button
            type="button"
            onClick={() => {
              clearLobbyError();
              clearMatchError();
            }}
            className="text-rose-300 hover:text-white"
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}
