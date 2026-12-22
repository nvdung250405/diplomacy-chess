import type { PlayerScopedMatchState, RoundResolution } from "@diplomacy-chess/game-core";
import { useEffect, useRef, useState } from "react";
import { getRemainingSeconds } from "../modules/tactical-controls/helpers.js";

export interface TftPhaseBannerProps {
  readonly matchState: PlayerScopedMatchState;
}

interface BannerContent {
  readonly id: number;
  readonly title: string;
  readonly subtitle: string | null;
  readonly tone: "amber" | "emerald" | "rose";
}

export function buildPhase1Subtitle(
  res: RoundResolution | null,
  pendingBuildDelta = 0,
): string | null {
  const parts: string[] = [];
  if (res) {
    if (res.destroyedUnits.length > 0) {
      parts.push(`${res.destroyedUnits.length} quân bị diệt`);
    }
    if (res.cityOwnershipChanges.length > 0) {
      parts.push(`${res.cityOwnershipChanges.length} Thành đổi chủ`);
    }
    if (res.spawnedDynamicDrops.length > 0) {
      parts.push(`${res.spawnedDynamicDrops.length} Bảo vật rơi`);
    }
  }
  if (pendingBuildDelta > 0) {
    parts.push(`+Sinh ${pendingBuildDelta} quân`);
  } else if (pendingBuildDelta < 0) {
    parts.push(`Cần giải tán ${Math.abs(pendingBuildDelta)} quân`);
  }
  return parts.length > 0 ? parts.join(" • ") : null;
}

function buildPhase2Subtitle(delta: number): string {
  if (delta > 0) return `Sinh thêm +${delta} quân`;
  if (delta < 0) return `Giải tán ${Math.abs(delta)} quân`;
  return "Quân số cân bằng";
}

export function TftPhaseBanner({ matchState }: TftPhaseBannerProps) {
  const [banner, setBanner] = useState<BannerContent | null>(null);
  const seqRef = useRef(0);
  const hideTimerRef = useRef<number | null>(null);
  const prevRef = useRef<{
    matchId: string;
    round: number;
    phase: PlayerScopedMatchState["currentPhase"];
    stalemateCounter: number;
    resolutionRound: number | null;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const resRound = matchState.lastRoundResolution?.roundNumber ?? null;
    const prev = prevRef.current;

    // Seed baseline on initial mount (F5 / entering match) without popping a banner
    if (!prev || prev.matchId !== matchState.matchId) {
      prevRef.current = {
        matchId: matchState.matchId,
        round: matchState.currentRound,
        phase: matchState.currentPhase,
        stalemateCounter: matchState.stalemateCounter,
        resolutionRound: resRound,
      };
      return;
    }

    const phaseChanged =
      prev.round !== matchState.currentRound || prev.phase !== matchState.currentPhase;
    const hitStalemate8 =
      matchState.config.antiStalemateEnabled &&
      prev.stalemateCounter < 8 &&
      matchState.stalemateCounter >= 8;

    prevRef.current = {
      matchId: matchState.matchId,
      round: matchState.currentRound,
      phase: matchState.currentPhase,
      stalemateCounter: matchState.stalemateCounter,
      resolutionRound: resRound,
    };

    if (matchState.matchStatus !== "ACTIVE") return;

    let next: Omit<BannerContent, "id"> | null = null;

    if (phaseChanged) {
      if (matchState.currentPhase === "PHASE_1_ACTION") {
        next = {
          title: `VÒNG ${matchState.currentRound} • LẬP LỆNH`,
          subtitle: buildPhase1Subtitle(
            matchState.lastRoundResolution,
            matchState.myPendingBuildDelta,
          ),
          tone: "amber",
        };
      } else if (matchState.currentPhase === "PHASE_2_BUILD_DISBAND") {
        next = {
          title: `VÒNG ${matchState.currentRound} • SINH / GIẢI TÁN`,
          subtitle: buildPhase2Subtitle(matchState.myPendingBuildDelta),
          tone: "emerald",
        };
      }
    } else if (hitStalemate8) {
      next = {
        title: "BẾ TẮC 8/12",
        subtitle: "Đã mở khóa Hòa 2/3",
        tone: "rose",
      };
    }

    if (!next) return;

    seqRef.current += 1;
    setBanner({ ...next, id: seqRef.current });

    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      setBanner(null);
      hideTimerRef.current = null;
    }, 2200);
  }, [
    matchState.matchId,
    matchState.matchStatus,
    matchState.currentRound,
    matchState.currentPhase,
    matchState.stalemateCounter,
    matchState.config.antiStalemateEnabled,
    matchState.lastRoundResolution,
    matchState.myPendingBuildDelta,
  ]);

  if (!banner) return null;

  const toneClass =
    banner.tone === "emerald"
      ? "border-emerald-400/70 bg-slate-950/92 text-emerald-200 shadow-emerald-950/50"
      : banner.tone === "rose"
        ? "border-rose-400/75 bg-slate-950/92 text-rose-200 shadow-rose-950/50"
        : "border-amber-400/75 bg-slate-950/92 text-amber-200 shadow-amber-950/50";

  return (
    <div
      key={banner.id}
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed top-16 left-1/2 z-40 -translate-x-1/2 rounded-2xl border px-5 py-2.5 text-center shadow-2xl backdrop-blur-md ${toneClass}`}
    >
      <div className="text-sm font-extrabold tracking-wide">{banner.title}</div>
      {banner.subtitle && (
        <div className="mt-0.5 text-[11px] font-medium text-slate-200">{banner.subtitle}</div>
      )}
    </div>
  );
}

export interface TftUrgentBorderProps {
  readonly matchState: PlayerScopedMatchState;
  readonly clockOffsetMs: number;
}

/**
 * Isolated 500ms timer component so the final-10s warning pulse never re-renders MapBoardSvg.
 */
export function TftUrgentBorder({ matchState, clockOffsetMs }: TftUrgentBorderProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  const eligible =
    matchState.matchStatus === "ACTIVE" &&
    matchState.currentPhase === "PHASE_1_ACTION" &&
    matchState.viewerRole === "PLAYER" &&
    !matchState.myOrdersLocked &&
    matchState.phaseEndsAt !== null;

  useEffect(() => {
    if (!eligible) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [eligible, matchState.phaseEndsAt]);

  if (!eligible) return null;

  const remainingSec = getRemainingSeconds(matchState.phaseEndsAt, clockOffsetMs, nowMs);
  if (remainingSec === null || remainingSec > 10) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-20 ring-2 ring-inset ring-rose-500/60 animate-pulse"
    />
  );
}
