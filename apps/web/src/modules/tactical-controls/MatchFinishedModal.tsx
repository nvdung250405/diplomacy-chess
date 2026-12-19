import { WARLORD_MAP } from "@diplomacy-chess/game-core";
import { useEffect, useId, useRef } from "react";
import type { MatchFinishedSocketPayload } from "../lobby-network/types.js";
import { getFinishReasonLabel } from "./helpers.js";

export interface MatchFinishedModalProps {
  readonly payload: MatchFinishedSocketPayload;
  readonly onReturnToLobby: () => void;
  readonly onViewReplay?: () => void;
}

export function MatchFinishedModal({
  payload,
  onReturnToLobby,
  onViewReplay,
}: MatchFinishedModalProps) {
  const titleId = useId();
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    primaryButtonRef.current?.focus();
  }, []);

  const identityByWarlord = new Map(
    payload.revealedIdentities.map((item) => [item.warlordId, item.username]),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="w-full max-w-lg rounded-2xl border border-amber-500/60 bg-slate-900 p-6 shadow-2xl">
        <div className="text-center">
          <div className="text-[11px] font-semibold tracking-[0.2em] text-amber-400 uppercase">
            Trận đấu kết thúc
          </div>
          <h2 id={titleId} className="mt-1 text-xl font-bold text-amber-50">
            {getFinishReasonLabel(payload.reason)}
          </h2>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {payload.winnerWarlordIds.map((wlId) => (
              <span
                key={wlId}
                className="rounded-full border border-amber-400 bg-amber-500/20 px-3 py-1 text-xs font-bold text-amber-200"
              >
                🏆 {WARLORD_MAP[wlId].name}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/80 p-3">
          <h3 className="mb-2 text-xs font-bold text-amber-200">
            Bảng xếp hạng & Lộ danh tính thật
          </h3>
          <div className="space-y-1.5 text-xs">
            {payload.finalStandings.map((row, idx) => {
              const wl = WARLORD_MAP[row.warlordId];
              const realName = identityByWarlord.get(row.warlordId) ?? row.displayName;
              const isWinner = payload.winnerWarlordIds.includes(row.warlordId);
              return (
                <div
                  key={row.warlordId}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 ${
                    isWinner ? "border border-amber-500/50 bg-amber-950/30" : "bg-slate-900/70"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="w-5 font-mono text-slate-400">#{idx + 1}</span>
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: wl.color }}
                    />
                    <span className="font-semibold text-slate-100">{wl.name}</span>
                    <span className="text-[11px] text-amber-300">({realName})</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-300">
                    {row.cityCount} thành / {row.unitCount} quân
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap justify-center gap-3">
          {onViewReplay && (
            <button
              type="button"
              onClick={onViewReplay}
              className="rounded-xl border border-amber-500/70 bg-amber-500/15 px-5 py-2.5 text-sm font-bold text-amber-200 hover:bg-amber-500/25"
            >
              Xem Full Replay
            </button>
          )}
          <button
            ref={primaryButtonRef}
            type="button"
            onClick={onReturnToLobby}
            className="rounded-xl bg-amber-500 px-6 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
          >
            Quay về Sảnh chờ
          </button>
        </div>
      </div>
    </div>
  );
}
