import { WARLORD_MAP, type PlayerScopedMatchState } from "@diplomacy-chess/game-core";
import { useEffect, useState } from "react";
import type { ConnectionStatus } from "../lobby-network/socket-client.js";
import { formatCountdown, getPhaseLabel, getRemainingSeconds } from "./helpers.js";

export interface MatchHeaderBarProps {
  readonly matchState: PlayerScopedMatchState;
  readonly clockOffsetMs: number;
  readonly connectionStatus?: ConnectionStatus;
  readonly draftCount?: number;
  readonly drawerOpen?: boolean;
  readonly replayOpen?: boolean;
  readonly shortcutsOpen?: boolean;
  readonly onToggleDrawer?: () => void;
  readonly onToggleReplay?: () => void;
  readonly onToggleShortcuts?: () => void;
  readonly onBackToLobby: () => void;
}

export function MatchHeaderBar({
  matchState,
  clockOffsetMs,
  connectionStatus = "connected",
  draftCount = 0,
  drawerOpen = false,
  replayOpen = false,
  shortcutsOpen = false,
  onToggleDrawer,
  onToggleReplay,
  onToggleShortcuts,
  onBackToLobby,
}: MatchHeaderBarProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  const countdown = formatCountdown(matchState.phaseEndsAt, clockOffsetMs, nowMs);
  const remainingSec = getRemainingSeconds(matchState.phaseEndsAt, clockOffsetMs, nowMs);
  const timerUrgent = remainingSec !== null && remainingSec < 30;
  const myWarlord = matchState.myWarlordId ? WARLORD_MAP[matchState.myWarlordId] : null;
  const stalemateWarning = matchState.config.antiStalemateEnabled && matchState.stalemateCounter >= 8;

  return (
    <header className="absolute top-0 inset-x-0 z-30 flex h-12 items-center justify-between gap-2 border-b border-amber-900/40 bg-slate-950/85 px-3 text-xs backdrop-blur-md">
      {/* Left: Back, Room, Round, Phase, Connection */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onBackToLobby}
          className="shrink-0 rounded-lg border border-slate-700/80 px-2.5 py-1 text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          ← Sảnh
        </button>
        <div className="flex min-w-0 items-center gap-1.5 truncate">
          <span className="font-mono text-amber-300">Phòng {matchState.roomCode}</span>
          <span className="text-slate-400">•</span>
          <span className="font-bold text-slate-100">Vòng {matchState.currentRound}</span>
          <span className="hidden text-slate-400 sm:inline">•</span>
          <span className="hidden truncate text-amber-200 sm:inline">
            {getPhaseLabel(matchState.currentPhase, matchState.matchStatus)}
          </span>
        </div>
        {connectionStatus !== "connected" && (
          <div
            role="status"
            className={`shrink-0 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
              connectionStatus === "reconnecting"
                ? "border-amber-500/70 bg-amber-950/60 text-amber-200"
                : "border-rose-500/70 bg-rose-950/60 text-rose-200"
            }`}
          >
            {connectionStatus === "reconnecting" ? "Đang kết nối lại..." : "Mất kết nối"}
          </div>
        )}
      </div>

      {/* Center: UTC Countdown, Lock progress, Stalemate */}
      <div className="flex shrink-0 items-center gap-2">
        <div
          className={`rounded-lg border px-2.5 py-0.5 font-mono text-sm font-bold ${
            matchState.phaseEndsAt === null
              ? "border-slate-700 bg-slate-800 text-slate-300"
              : timerUrgent
                ? "border-rose-500/70 bg-rose-950/60 text-rose-300"
                : "border-amber-500/60 bg-amber-950/40 text-amber-300"
          }`}
        >
          ⏱ {countdown}
        </div>

        <div className="hidden rounded-lg border border-slate-700 bg-slate-800/90 px-2 py-0.5 text-slate-200 md:block">
          Đã khóa:{" "}
          <strong className="text-amber-300">
            {matchState.lockProgress.lockedCount}/{matchState.lockProgress.activeCount}
          </strong>
        </div>

        <div
          className={`hidden rounded-lg border px-2 py-0.5 md:block ${
            stalemateWarning
              ? "border-rose-500/70 bg-rose-950/50 text-rose-200"
              : "border-slate-700 bg-slate-800/90 text-slate-300"
          }`}
          title="Mốc 8 vòng hạ Vote Draw xuống 2/3; mốc 12 vòng tự động Hòa"
        >
          Bế tắc: <strong>{matchState.stalemateCounter}/12</strong>
        </div>
      </div>

      {/* Right: Warlord badge + Drawer, Replay, Shortcuts */}
      <div className="flex shrink-0 items-center gap-1.5">
        {matchState.viewerRole === "PLAYER" && myWarlord ? (
          <div
            className="hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold text-white xl:flex"
            style={{
              backgroundColor: `${myWarlord.color}33`,
              borderColor: myWarlord.color,
            }}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: myWarlord.color }}
            />
            {myWarlord.name}
          </div>
        ) : (
          <div className="hidden rounded-full border border-slate-600 bg-slate-800 px-2.5 py-0.5 font-semibold text-slate-300 xl:block">
            👁 Khán giả
          </div>
        )}

        {onToggleDrawer && (
          <button
            type="button"
            aria-label="Mở bảng chiến thuật và sứ quân"
            aria-pressed={drawerOpen}
            onClick={onToggleDrawer}
            title="Bảng chiến thuật & sứ quân (O)"
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition ${
              drawerOpen
                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                : "border-slate-700 bg-slate-900/90 text-slate-200 hover:bg-slate-800"
            }`}
          >
            <span>Chiến thuật</span>
            {draftCount > 0 && (
              <span className="rounded bg-amber-500/25 px-1 font-mono text-[10px] text-amber-300">
                {draftCount}
              </span>
            )}
            <kbd className="hidden rounded border border-slate-600 bg-slate-800 px-1 font-mono text-[9px] text-slate-300 sm:inline">
              O
            </kbd>
          </button>
        )}

        {matchState.lastRoundResolution && onToggleReplay && (
          <button
            type="button"
            aria-label="Duyệt Replay các vòng trước"
            aria-pressed={replayOpen}
            onClick={onToggleReplay}
            title="Replay các vòng trước (H)"
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition ${
              replayOpen
                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                : "border-slate-700 bg-slate-900/90 text-slate-200 hover:bg-slate-800"
            }`}
          >
            <span className="hidden sm:inline">Replay</span>
            <span className="sm:hidden">⟲</span>
            <kbd className="hidden rounded border border-slate-600 bg-slate-800 px-1 font-mono text-[9px] text-slate-300 sm:inline">
              H
            </kbd>
          </button>
        )}

        {onToggleShortcuts && (
          <button
            type="button"
            aria-label="Xem bảng phím tắt"
            aria-pressed={shortcutsOpen}
            onClick={onToggleShortcuts}
            title="Bảng phím tắt (?)"
            className={`flex h-7 w-7 items-center justify-center rounded-lg border font-mono font-bold transition ${
              shortcutsOpen
                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                : "border-slate-700 bg-slate-900/90 text-slate-200 hover:bg-slate-800"
            }`}
          >
            ?
          </button>
        )}
      </div>
    </header>
  );
}
