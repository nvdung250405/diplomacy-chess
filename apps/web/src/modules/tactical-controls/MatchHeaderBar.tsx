import { WARLORD_MAP, type PlayerScopedMatchState } from "@diplomacy-chess/game-core";
import { useEffect, useState } from "react";
import type { ConnectionStatus } from "../lobby-network/socket-client.js";
import { formatCountdown, getPhaseLabel } from "./helpers.js";

export interface MatchHeaderBarProps {
  readonly matchState: PlayerScopedMatchState;
  readonly clockOffsetMs: number;
  readonly connectionStatus?: ConnectionStatus;
  readonly onBackToLobby: () => void;
}

export function MatchHeaderBar({
  matchState,
  clockOffsetMs,
  connectionStatus = "connected",
  onBackToLobby,
}: MatchHeaderBarProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  const countdown = formatCountdown(matchState.phaseEndsAt, clockOffsetMs, nowMs);
  const myWarlord = matchState.myWarlordId ? WARLORD_MAP[matchState.myWarlordId] : null;
  const stalemateWarning = matchState.config.antiStalemateEnabled && matchState.stalemateCounter >= 8;

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-900/50 bg-slate-900/95 px-4 py-2.5 text-xs">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBackToLobby}
          className="rounded-lg border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
        >
          ← Sảnh
        </button>
        <div>
          <span className="font-mono text-amber-300">Phòng {matchState.roomCode}</span>
          <span className="mx-2 text-slate-400">•</span>
          <span className="font-bold text-slate-100">Vòng {matchState.currentRound}</span>
          <span className="mx-2 text-slate-400">•</span>
          <span className="text-amber-200">
            {getPhaseLabel(matchState.currentPhase, matchState.matchStatus)}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {connectionStatus !== "connected" && (
          <div
            role="status"
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
              connectionStatus === "reconnecting"
                ? "border-amber-500/70 bg-amber-950/60 text-amber-200"
                : "border-rose-500/70 bg-rose-950/60 text-rose-200"
            }`}
          >
            {connectionStatus === "reconnecting" ? "Đang kết nối lại..." : "Mất kết nối máy chủ"}
          </div>
        )}

        {/* Timer synced via UTC phaseEndsAt + clockOffsetMs */}
        <div
          className={`rounded-lg border px-3 py-1 font-mono text-sm font-bold ${
            matchState.phaseEndsAt === null
              ? "border-slate-700 bg-slate-800 text-slate-300"
              : "border-amber-500/60 bg-amber-950/40 text-amber-300"
          }`}
        >
          ⏱ {countdown}
        </div>

        {/* Anonymous lock progress */}
        <div className="rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-slate-200">
          Đã khóa:{" "}
          <strong className="text-amber-300">
            {matchState.lockProgress.lockedCount}/{matchState.lockProgress.activeCount}
          </strong>
        </div>

        {/* Stalemate counter */}
        <div
          className={`rounded-lg border px-2.5 py-1 ${
            stalemateWarning
              ? "border-rose-500/70 bg-rose-950/50 text-rose-200"
              : "border-slate-700 bg-slate-800/90 text-slate-300"
          }`}
          title="Mốc 8 vòng hạ Vote Draw xuống 2/3; mốc 12 vòng tự động Hòa"
        >
          Bế tắc: <strong>{matchState.stalemateCounter}/12</strong>
        </div>

        {/* Viewer role badge */}
        {matchState.viewerRole === "PLAYER" && myWarlord ? (
          <div
            className="flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold text-white"
            style={{
              backgroundColor: `${myWarlord.color}33`,
              borderColor: myWarlord.color,
            }}
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: myWarlord.color }}
            />
            {myWarlord.name}
          </div>
        ) : (
          <div className="rounded-full border border-slate-600 bg-slate-800 px-3 py-1 font-semibold text-slate-300">
            👁 Khán giả
          </div>
        )}
      </div>
    </header>
  );
}
