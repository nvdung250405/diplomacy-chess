import type { RoundResolution } from "@diplomacy-chess/game-core";
import { getRelicLabel } from "./helpers.js";
import { buildReplaySummaryStats } from "./replay-helpers.js";

export type ReplayStage = "BEFORE" | "AFTER";

export interface ReplayBarProps {
  readonly roundNumbers: readonly number[];
  readonly selectedRound: number | null;
  readonly resolution: RoundResolution | null;
  readonly isFullReplay: boolean;
  readonly loading?: boolean;
  readonly inline?: boolean;
  readonly stage?: ReplayStage;
  readonly isPlaying?: boolean;
  readonly onChangeStage?: (stage: ReplayStage) => void;
  readonly onTogglePlay?: () => void;
  readonly onSelectRound: (roundNumber: number) => void;
  readonly onClose: () => void;
}

export function ReplayBar({
  roundNumbers,
  selectedRound,
  resolution,
  isFullReplay,
  loading = false,
  inline = false,
  stage = "BEFORE",
  isPlaying = false,
  onChangeStage,
  onTogglePlay,
  onSelectRound,
  onClose,
}: ReplayBarProps) {
  if (roundNumbers.length === 0) return null;

  const currentIdx = selectedRound !== null ? roundNumbers.indexOf(selectedRound) : -1;
  const prevRound = currentIdx > 0 ? (roundNumbers[currentIdx - 1] ?? null) : null;
  const nextRound =
    currentIdx >= 0 && currentIdx < roundNumbers.length - 1
      ? (roundNumbers[currentIdx + 1] ?? null)
      : null;

  const stats = resolution ? buildReplaySummaryStats(resolution) : null;
  const relicEvents = resolution
    ? [...resolution.claimedCityRelics, ...resolution.pickedDynamicDrops]
    : [];

  return (
    <div
      className={`pointer-events-auto rounded-2xl border border-amber-500/60 bg-slate-950/92 px-4 py-2 text-xs shadow-2xl backdrop-blur-md ${
        inline
          ? "w-[min(92vw,640px)]"
          : "absolute bottom-3 left-1/2 z-20 w-[min(92%,640px)] -translate-x-1/2"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 uppercase">
            {isFullReplay ? "Full Replay" : "Replay Vòng"}
          </span>
          <button
            type="button"
            disabled={prevRound === null || loading}
            aria-label="Vòng trước"
            title="Vòng trước"
            onClick={() => prevRound !== null && onSelectRound(prevRound)}
            className="flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-30 max-lg:min-h-10 max-lg:min-w-10"
          >
            ←
          </button>
          <select
            aria-label="Chọn vòng xem lại"
            value={selectedRound ?? ""}
            onChange={(e) => {
              const num = Number(e.target.value);
              if (Number.isInteger(num) && num >= 1) onSelectRound(num);
            }}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-amber-100 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
          >
            {roundNumbers.map((num) => (
              <option key={num} value={num}>
                Vòng {num}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={nextRound === null || loading}
            aria-label="Vòng tiếp theo"
            title="Vòng tiếp theo"
            onClick={() => nextRound !== null && onSelectRound(nextRound)}
            className="flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-30 max-lg:min-h-10 max-lg:min-w-10"
          >
            →
          </button>

          {onTogglePlay && roundNumbers.length > 0 && (
            <button
              type="button"
              aria-pressed={isPlaying}
              onClick={onTogglePlay}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                isPlaying
                  ? "border-amber-400 bg-amber-500/20 text-amber-200"
                  : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
              }`}
              title={isPlaying ? "Tạm dừng tự động phát" : "Tự động chuyển vòng mỗi 1,6s"}
            >
              {isPlaying ? "⏸ Tạm dừng" : "▶ Phát"}
            </button>
          )}

          {onChangeStage && (
            <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5">
              <button
                type="button"
                aria-pressed={stage === "BEFORE"}
                onClick={() => onChangeStage("BEFORE")}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                  stage === "BEFORE"
                    ? "bg-amber-500 text-slate-950"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                Trước
              </button>
              <button
                type="button"
                aria-pressed={stage === "AFTER"}
                onClick={() => onChangeStage("AFTER")}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                  stage === "AFTER"
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                Sau
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          Đóng
        </button>
      </div>

      {loading && (
        <div className="mt-1.5 text-[11px] text-amber-200">Đang tải dữ liệu vòng...</div>
      )}

      {!loading && stats && (
        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
          <span>
            Tiêu diệt: <strong className="text-rose-300">{stats.destroyedCount}</strong>
          </span>
          <span>
            Đổi chủ thành: <strong className="text-amber-300">{stats.cityChangesCount}</strong>
          </span>
          <span>
            Bảo vật:{" "}
            <strong className="text-emerald-300">{stats.revealedRelicsCount}</strong> hiện
            {stats.hiddenRelicsCount > 0 && (
              <>
                {" "}
                / <strong className="text-slate-400">{stats.hiddenRelicsCount} ẩn (?)</strong>
              </>
            )}
          </span>
          {relicEvents.length > 0 && (
            <span className="truncate text-[10px] text-amber-200/90">
              [{relicEvents.map((e) => (e.relic ? getRelicLabel(e.relic) : "?")).join(", ")}]
            </span>
          )}
        </div>
      )}
    </div>
  );
}
