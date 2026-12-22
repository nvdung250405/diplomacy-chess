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
    clearCurrentRoom,
    clearStartedMatchId,
    clearError: clearLobbyError,
    bindSocketEvents: bindLobbySocket,
  } = useLobbyStore(
    useShallow((s) => ({
      currentRoom: s.currentRoom,
      startedMatchId: s.startedMatchId,
      error: s.error,
      openRoom: s.openRoom,
      clearCurrentRoom: s.clearCurrentRoom,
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
      if (useLobbyStore.getState().currentRoom) {
        clearCurrentRoom();
      }
    }
  }, [clearCurrentRoom, enterMatch, leaveMatch, openRoom, resetChat]);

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

  // Dynamic document.title for Auth & Lobby (Room/Match/Replay manage their own)
  useEffect(() => {
    if (!hydrated) {
      document.title = "Đại Việt Cổ Đồ — Cờ Ngoại Giao: Loạn 12 Sứ Quân";
      return;
    }
    if (!user) {
      document.title = "Đăng nhập — Đại Việt Cổ Đồ";
      return;
    }
    if (!replayMatchId && !matchId && !currentRoom) {
      document.title = "Sảnh chờ — Đại Việt Cổ Đồ";
    }
  }, [hydrated, user, replayMatchId, matchId, currentRoom]);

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
    clearCurrentRoom();
    setHash("/");
  };

  const openFullReplay = (id: string): void => {
    resetChat();
    leaveMatch();
    clearCurrentRoom();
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
        <RoomDetailView
          onLeftRoom={() => setHash("/")}
          onResumeMatch={resumeMatch}
        />
      ) : (
        <LobbyView
          onOpenUpgradeModal={() => setUpgradeOpen(true)}
          onEnterRoom={(code) => setHash(`/room/${code}`)}
          onResumeMatch={resumeMatch}
          onOpenReplay={openFullReplay}
        />
      )}

      <UpgradeGuestModal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} />

      {/* Persistent live regions so screen readers announce dynamic notifications reliably */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed top-4 right-4 z-50 flex max-w-sm flex-col gap-2"
      >
        {infoNotice && !toastMessage && (
          <div
            role="status"
            className="pointer-events-auto flex items-center gap-3 rounded-xl border border-emerald-500/60 bg-emerald-950/95 px-4 py-2.5 text-xs text-emerald-100 shadow-2xl"
          >
            <span className="flex-1">{infoNotice}</span>
            <button
              type="button"
              onClick={() => setInfoNotice(null)}
              aria-label="Đóng thông báo"
              className="flex min-h-8 min-w-8 items-center justify-center rounded text-emerald-300 hover:bg-emerald-900/60 hover:text-white max-lg:min-h-10 max-lg:min-w-10"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="pointer-events-none fixed top-4 right-4 z-50 flex max-w-sm flex-col gap-2"
      >
        {toastMessage && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-rose-500/60 bg-rose-950/95 px-4 py-2.5 text-xs text-rose-100 shadow-2xl">
            <span className="flex-1">{toastMessage}</span>
            <button
              type="button"
              onClick={() => {
                clearLobbyError();
                clearMatchError();
              }}
              aria-label="Đóng cảnh báo lỗi"
              className="flex min-h-8 min-w-8 items-center justify-center rounded text-rose-300 hover:bg-rose-900/60 hover:text-white max-lg:min-h-10 max-lg:min-w-10"
            >
              ✕
            </button>
          </div>
        )}
      </div>
    </>
  );
}
