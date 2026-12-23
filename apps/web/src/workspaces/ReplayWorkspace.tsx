import { WARLORD_MAP } from "@diplomacy-chess/game-core";
import { useEffect, useState } from "react";
import { MapBoardSvg } from "../modules/board-renderer/index.js";
import { apiClient, type FullMatchReplay } from "../modules/lobby-network/index.js";
import {
  ReplayBar,
  getFinishReasonLabel,
  type ReplayStage,
} from "../modules/tactical-controls/index.js";

export interface ReplayWorkspaceProps {
  readonly matchId: string;
  readonly onBackToLobby: () => void;
}

export default function ReplayWorkspace({ matchId, onBackToLobby }: ReplayWorkspaceProps) {
  const [replay, setReplay] = useState<FullMatchReplay | null>(null);
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const [stage, setStage] = useState<ReplayStage>("BEFORE");
  const [isPlaying, setIsPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Replay trận đấu — Đại Việt Cổ Đồ";
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError(null);
    apiClient
      .getMatchReplay(matchId, controller.signal)
      .then((data) => {
        if (!active) return;
        setReplay(data);
        const firstRound = data.rounds[0]?.roundNumber ?? null;
        setSelectedRound(firstRound);
        setStage("BEFORE");
        setIsPlaying(false);
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Không tải được dữ liệu Full Replay.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [matchId]);

  // Auto-advance round every 1.6s when Play mode is active
  useEffect(() => {
    if (!isPlaying || !replay) return;
    const sorted = replay.rounds.map((r) => r.roundNumber).sort((a, b) => a - b);
    if (sorted.length === 0) return;

    const timer = window.setInterval(() => {
      setSelectedRound((prev) => {
        const idx = prev !== null ? sorted.indexOf(prev) : -1;
        const nextIdx = idx + 1;
        if (nextIdx >= sorted.length) {
          setIsPlaying(false);
          return prev;
        }
        return sorted[nextIdx] ?? prev;
      });
    }, 1600);

    return () => window.clearInterval(timer);
  }, [isPlaying, replay]);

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
  const activeState =
    replay.roundStates?.find((s) => s.roundNumber === selectedRound) ??
    replay.roundStates?.[0] ??
    null;
  const boardState = activeState
    ? stage === "BEFORE"
      ? activeState.startState
      : activeState.endState
    : null;

  const handleTogglePlay = (): void => {
    if (roundNumbers.length === 0) return;
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    const lastRound = roundNumbers[roundNumbers.length - 1] ?? null;
    if (selectedRound === lastRound) {
      setSelectedRound(roundNumbers[0] ?? null);
    }
    setIsPlaying(true);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100 lg:h-screen lg:overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-900/40 bg-slate-900/95 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-3">
          <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300 uppercase">
            Full Replay
          </span>
          <span className="font-bold text-amber-50">{getFinishReasonLabel(replay.finishReason)}</span>
          <span className="text-[11px] text-slate-400">
            Bản đồ {replay.config.mapSize} người • Mã bản đồ #{replay.mapSeed}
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
            mode="replay"
            readOnly={true}
            units={boardState?.units ?? []}
            cities={boardState?.cities ?? []}
            dynamicRelicDrops={boardState?.dynamicRelicDrops ?? []}
            lastRoundResolution={activeResolution}
            showLastRoundOverlay={stage === "BEFORE" && activeResolution !== null}
          />
          {!activeState && (
            <div className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 rounded-lg border border-amber-500/40 bg-slate-950/85 px-3 py-1 text-[11px] text-amber-200">
              Trận cũ chưa có ảnh chụp bàn cờ theo vòng — đang hiển thị mũi tên phân xử.
            </div>
          )}
          <ReplayBar
            roundNumbers={roundNumbers}
            selectedRound={selectedRound}
            resolution={activeResolution}
            isFullReplay={true}
            stage={stage}
            isPlaying={isPlaying}
            onChangeStage={setStage}
            onTogglePlay={handleTogglePlay}
            onSelectRound={(n) => {
              setIsPlaying(false);
              setSelectedRound(n);
            }}
            onClose={onBackToLobby}
          />
        </div>

        <aside className="flex flex-col gap-3 border-t border-amber-900/40 bg-slate-900/95 p-4 text-xs lg:col-span-3 lg:overflow-y-auto lg:border-t-0 lg:border-l">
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
