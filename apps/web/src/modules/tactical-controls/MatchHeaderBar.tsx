import {
  WARLORD_MAP,
  type Phase1Duration,
  type Phase2Duration,
  type PlayerScopedMatchState,
} from "@diplomacy-chess/game-core";
import { useEffect, useState } from "react";
import type { ConnectionStatus } from "../lobby-network/socket-client.js";
import { formatCountdown, getPhaseLabel, getRemainingSeconds } from "./helpers.js";

const PHASE1_TOTAL_SECONDS: Readonly<Record<Phase1Duration, number | null>> = {
  "90S": 90,
  "3M": 180,
  "5M": 300,
  "10M": 600,
  "15M": 900,
  UNLIMITED: null,
};

const PHASE2_TOTAL_SECONDS: Readonly<Record<Phase2Duration, number>> = {
  "20S": 20,
  "30S": 30,
  "45S": 45,
  "60S": 60,
};

export interface MatchHeaderBarProps {
  readonly matchState: PlayerScopedMatchState;
  readonly clockOffsetMs: number;
  readonly connectionStatus?: ConnectionStatus;
  readonly myCityCount?: number;
  readonly myUnitCount?: number;
  readonly drawerOpen?: boolean;
  readonly settingsOpen?: boolean;
  readonly onToggleDrawer?: () => void;
  readonly onToggleSettings?: () => void;
  readonly onBackToLobby: () => void;
}

export function MatchHeaderBar({
  matchState,
  clockOffsetMs,
  connectionStatus = "connected",
  myCityCount = 0,
  myUnitCount = 0,
  drawerOpen = false,
  settingsOpen = false,
  onToggleDrawer,
  onToggleSettings,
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

  const totalPhaseSec =
    matchState.matchStatus !== "ACTIVE" || matchState.phaseEndsAt === null
      ? null
      : matchState.currentPhase === "PHASE_1_ACTION"
        ? PHASE1_TOTAL_SECONDS[matchState.config.phase1Duration]
        : matchState.currentPhase === "PHASE_2_BUILD_DISBAND"
          ? PHASE2_TOTAL_SECONDS[matchState.config.phase2Duration]
          : null;

  const progressPct = (() => {
    if (totalPhaseSec === null || matchState.phaseEndsAt === null) return null;
    const endMs = Date.parse(matchState.phaseEndsAt);
    if (!Number.isFinite(endMs)) return null;
    const remMs = Math.max(0, endMs - (nowMs + clockOffsetMs));
    return Math.min(100, Math.max(0, (remMs / (totalPhaseSec * 1000)) * 100));
  })();

  const progressColor =
    remainingSec !== null && remainingSec <= 15
      ? "#ef4444"
      : remainingSec !== null && remainingSec <= 30
        ? "#f97316"
        : "#f59e0b";

  return (
    <header className="absolute top-0 inset-x-0 z-30 flex h-12 items-center justify-between gap-1.5 border-b border-amber-900/40 bg-slate-950/85 px-2.5 text-xs backdrop-blur-md sm:gap-2 sm:px-3">
      {/* Left: Back, Room, Round, Phase, Connection */}
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={(ev) => {
            ev.currentTarget.blur();
            onBackToLobby();
          }}
          className="shrink-0 whitespace-nowrap rounded-lg border border-slate-700/80 px-2 py-1 text-slate-300 hover:bg-slate-800 hover:text-white max-sm:min-h-9 sm:px-2.5"
        >
          ← Sảnh
        </button>
        <div className="flex min-w-0 items-center gap-1.5 truncate">
          <span className="hidden font-mono text-amber-300 sm:inline">
            Phòng {matchState.roomCode}
          </span>
          <span className="hidden text-slate-400 sm:inline">•</span>
          <span className="shrink-0 whitespace-nowrap font-bold text-slate-100">
            Vòng {matchState.currentRound}
          </span>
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

      {/* Right: Warlord badge + Settings (⚙) + compact Tactical Rail toggle */}
      <div className="flex shrink-0 items-center gap-1.5">
        {matchState.viewerRole === "PLAYER" && myWarlord ? (
          <div
            className="hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold text-white md:flex"
            style={{
              backgroundColor: `${myWarlord.color}33`,
              borderColor: myWarlord.color,
            }}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: myWarlord.color }}
            />
            <span className="hidden lg:inline">{myWarlord.name}</span>
            <span className="font-mono text-[10px] text-amber-200">
              {myCityCount}■ {myUnitCount}⚔
            </span>
          </div>
        ) : (
          <div className="hidden rounded-full border border-slate-600 bg-slate-800 px-2.5 py-0.5 font-semibold text-slate-300 md:block">
            👁 Khán giả
          </div>
        )}

        {onToggleSettings && (
          <button
            type="button"
            aria-label="Mở cài đặt và tiện ích trận đấu"
            aria-pressed={settingsOpen}
            onClick={(ev) => {
              ev.currentTarget.blur();
              onToggleSettings();
            }}
            title="Cài đặt, Chú giải, Replay & Luật chơi (M)"
            className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 font-semibold transition max-sm:min-h-9 max-sm:min-w-9 max-sm:justify-center sm:px-2.5 ${
              settingsOpen
                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                : "border-slate-700 bg-slate-900/90 text-slate-200 hover:bg-slate-800"
            }`}
          >
            <span aria-hidden="true">⚙</span>
            <span className="hidden sm:inline">Cài đặt</span>
          </button>
        )}

        {onToggleDrawer && (
          <button
            type="button"
            aria-label="Ẩn/hiện bảng chiến thuật"
            aria-pressed={drawerOpen}
            onClick={(ev) => {
              ev.currentTarget.blur();
              onToggleDrawer();
            }}
            title="Ẩn/hiện bảng chiến thuật (O)"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-[11px] font-bold transition max-sm:min-h-9 max-sm:min-w-9 ${
              drawerOpen
                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                : "border-slate-700 bg-slate-900/90 text-slate-200 hover:bg-slate-800"
            }`}
          >
            ◫
          </button>
        )}
      </div>

      {/* TFT-style Countdown Progress Bar along bottom edge of Top Bar */}
      {progressPct !== null && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-slate-900/60"
        >
          <div
            className="h-full transition-[width,background-color] duration-500 ease-linear"
            style={{
              width: `${progressPct.toFixed(1)}%`,
              backgroundColor: progressColor,
            }}
          />
        </div>
      )}
    </header>
  );
}
