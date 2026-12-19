import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useChatStore } from "./modules/chat-overlay/index.js";
import {
  AuthView,
  LobbyView,
  RoomDetailView,
  UpgradeGuestModal,
  useAuthStore,
  useLobbyStore,
  useMatchStore,
} from "./modules/lobby-network/index.js";

const MatchWorkspace = lazy(() => import("./workspaces/MatchWorkspace.js"));
const ReplayWorkspace = lazy(() => import("./workspaces/ReplayWorkspace.js"));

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

export function App() {
  const { user, hydrated, connectionStatus, hydrateFromStorage } = useAuthStore(
    useShallow((s) => ({
      user: s.user,
      hydrated: s.hydrated,
      connectionStatus: s.connectionStatus,
      hydrateFromStorage: s.hydrateFromStorage,
    })),
  );
  const {
    currentRoom,
    startedMatchId,
    error: lobbyError,
    openRoom,
    clearStartedMatchId,
    clearError: clearLobbyError,
    bindSocketEvents: bindLobbySocket,
  } = useLobbyStore(
    useShallow((s) => ({
      currentRoom: s.currentRoom,
      startedMatchId: s.startedMatchId,
      error: s.error,
      openRoom: s.openRoom,
      clearStartedMatchId: s.clearStartedMatchId,
      clearError: s.clearError,
      bindSocketEvents: s.bindSocketEvents,
    })),
  );
  const {
    matchId,
    error: matchError,
    lastSocketError,
    enterMatch,
    leaveMatch,
    clearError: clearMatchError,
    bindSocketEvents: bindMatchSocket,
  } = useMatchStore(
    useShallow((s) => ({
      matchId: s.matchId,
      error: s.error,
      lastSocketError: s.lastSocketError,
      enterMatch: s.enterMatch,
      leaveMatch: s.leaveMatch,
      clearError: s.clearError,
      bindSocketEvents: s.bindSocketEvents,
    })),
  );
  const bindChatSocket = useChatStore((s) => s.bindSocketEvents);
  const resetChat = useChatStore((s) => s.reset);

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

  const syncRouteFromHash = useCallback(() => {
    const route = parseHashRoute();
    if (route.view === "replay") {
      if (useMatchStore.getState().matchId) {
        resetChat();
        leaveMatch();
      }
      setReplayMatchId(route.matchId);
    } else if (route.view === "match") {
      setReplayMatchId(null);
      if (useMatchStore.getState().matchId !== route.matchId) {
        void enterMatch(route.matchId);
      }
    } else if (route.view === "room") {
      setReplayMatchId(null);
      if (useMatchStore.getState().matchId) {
        resetChat();
        leaveMatch();
      }
      if (useLobbyStore.getState().currentRoom?.roomCode !== route.roomCode) {
        void openRoom(route.roomCode);
      }
    } else {
      setReplayMatchId(null);
      if (useMatchStore.getState().matchId) {
        resetChat();
        leaveMatch();
      }
    }
  }, [enterMatch, leaveMatch, openRoom, resetChat]);

  // Restore hash route on auth hydration and sync on browser Back/Forward
  useEffect(() => {
    if (!hydrated || !user) return;
    syncRouteFromHash();
    window.addEventListener("hashchange", syncRouteFromHash);
    return () => {
      window.removeEventListener("hashchange", syncRouteFromHash);
    };
  }, [hydrated, user, syncRouteFromHash]);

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
    resetChat();
    leaveMatch();
    setHash("/");
  };

  const openFullReplay = (id: string): void => {
    resetChat();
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
      {connectionStatus !== "connected" && !matchId && (
        <div
          role="status"
          className={`fixed bottom-4 left-4 z-40 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-xl ${
            connectionStatus === "reconnecting"
              ? "border-amber-500/60 bg-amber-950/90 text-amber-200"
              : "border-rose-500/60 bg-rose-950/90 text-rose-200"
          }`}
        >
          {connectionStatus === "reconnecting" ? "Đang kết nối lại..." : "Mất kết nối máy chủ"}
        </div>
      )}

      {replayMatchId ? (
        <Suspense
          fallback={
            <div className="flex h-screen items-center justify-center bg-slate-950 text-sm text-amber-200">
              Đang tải màn hình Replay...
            </div>
          }
        >
          <ReplayWorkspace matchId={replayMatchId} onBackToLobby={goToLobby} />
        </Suspense>
      ) : matchId ? (
        <Suspense
          fallback={
            <div className="flex h-screen items-center justify-center bg-slate-950 text-sm text-amber-200">
              Đang tải bàn cờ trận đấu...
            </div>
          }
        >
          <MatchWorkspace
            onBackToLobby={goToLobby}
            onOpenFullReplay={openFullReplay}
            onNotify={setInfoNotice}
          />
        </Suspense>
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
            aria-label="Đóng thông báo"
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
            aria-label="Đóng cảnh báo lỗi"
            className="text-rose-300 hover:text-white"
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}
