import {
  createRelicPlugin,
  getValidTargets,
} from "@diplomacy-chess/game-core";
import { useEffect, useMemo, useState } from "react";
import { MapBoardSvg } from "./modules/board-renderer/index.js";
import {
  AuthView,
  LobbyView,
  RoomDetailView,
  UpgradeGuestModal,
  buildCoreStateFromScoped,
  useAuthStore,
  useLobbyStore,
  useMatchStore,
} from "./modules/lobby-network/index.js";
import {
  MatchFinishedModal,
  MatchHeaderBar,
  OrderCommandBar,
  TacticalSidebar,
} from "./modules/tactical-controls/index.js";

function parseHashRoute(): { view: "lobby" } | { view: "room"; roomCode: string } | { view: "match"; matchId: string } {
  const hash = window.location.hash.replace(/^#/, "");
  const roomMatch = /^\/room\/([A-Za-z0-9_-]{4,12})$/.exec(hash);
  if (roomMatch && roomMatch[1]) {
    return { view: "room", roomCode: roomMatch[1].toUpperCase() };
  }
  const matchMatch = /^\/match\/([0-9a-fA-F-]{36})$/.exec(hash);
  if (matchMatch && matchMatch[1]) {
    return { view: "match", matchId: matchMatch[1] };
  }
  return { view: "lobby" };
}

function setHash(path: string): void {
  const next = `#${path}`;
  if (window.location.hash !== next) {
    window.location.hash = next;
  }
}

function MatchWorkspace({ onBackToLobby }: { readonly onBackToLobby: () => void }) {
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

  const isHost = Boolean(
    user && currentRoom && currentRoom.hostUserId === user.id,
  );

  if (loading || !mapSnapshot || !matchState || !coreState) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-sm text-amber-200">
        Đang tải bản đồ và đồng bộ trạng thái trận đấu...
      </div>
    );
  }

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

    // Otherwise select friendly unit if present at provinceId
    const unit = matchState.units.find((u) => u.provinceId === provinceId);
    if (unit && unit.warlordId === matchState.myWarlordId) {
      selectUnit(provinceId);
    } else {
      selectUnit(null);
    }
  };

  const handleReturn = (): void => {
    leaveMatch();
    onBackToLobby();
  };

  const selectedUnitCanCommand =
    matchState.viewerRole === "PLAYER" &&
    matchState.currentPhase === "PHASE_1_ACTION" &&
    !matchState.myOrdersLocked &&
    selectedUnitProvinceId !== null;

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
            lastRoundResolution={matchState.lastRoundResolution}
            showLastRoundOverlay={showLastRoundOverlay}
            selectedUnitProvinceId={selectedUnitProvinceId}
            selectedAction={selectedAction}
            selectedRelic={selectedRelic}
            buildSelection={buildSelection}
            onProvinceClick={handleProvinceClick}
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
          />
        </div>
      </div>

      {finishedPayload && (
        <MatchFinishedModal
          payload={finishedPayload}
          onReturnToLobby={handleReturn}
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

  const [upgradeOpen, setUpgradeOpen] = useState(false);

  // Hydrate auth on mount
  useEffect(() => {
    void hydrateFromStorage();
  }, [hydrateFromStorage]);

  // Bind Socket.IO events for lobby & match once mounted
  useEffect(() => {
    const offLobby = bindLobbySocket();
    const offMatch = bindMatchSocket();
    return () => {
      offLobby();
      offMatch();
    };
  }, [bindLobbySocket, bindMatchSocket]);

  // Restore hash route (#/room/:code or #/match/:id) after auth hydration
  useEffect(() => {
    if (!hydrated || !user) return;
    const route = parseHashRoute();
    if (route.view === "match" && matchId !== route.matchId) {
      void enterMatch(route.matchId);
    } else if (route.view === "room" && currentRoom?.roomCode !== route.roomCode && !matchId) {
      void openRoom(route.roomCode);
    }
  }, [hydrated, user, matchId, currentRoom?.roomCode, enterMatch, openRoom]);

  // Transition automatically into match when room starts
  useEffect(() => {
    if (!startedMatchId) return;
    clearStartedMatchId();
    setHash(`/match/${startedMatchId}`);
    void enterMatch(startedMatchId);
  }, [startedMatchId, clearStartedMatchId, enterMatch]);

  // Auto-dismiss error toast after 4.5s
  const toastMessage = lastSocketError?.message ?? matchError ?? lobbyError;
  useEffect(() => {
    if (!toastMessage) return;
    const id = window.setTimeout(() => {
      clearLobbyError();
      clearMatchError();
    }, 4500);
    return () => window.clearTimeout(id);
  }, [toastMessage, clearLobbyError, clearMatchError]);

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
    leaveMatch();
    setHash("/");
  };

  return (
    <>
      {matchId ? (
        <MatchWorkspace onBackToLobby={goToLobby} />
      ) : currentRoom ? (
        <RoomDetailView onLeftRoom={() => setHash("/")} />
      ) : (
        <LobbyView
          onOpenUpgradeModal={() => setUpgradeOpen(true)}
          onEnterRoom={(code) => setHash(`/room/${code}`)}
        />
      )}

      <UpgradeGuestModal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} />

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
