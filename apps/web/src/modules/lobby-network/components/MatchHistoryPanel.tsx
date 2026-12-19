import { WARLORD_MAP } from "@diplomacy-chess/game-core";
import { useEffect, useState } from "react";
import { getMatchStatusLabel } from "../../tactical-controls/helpers.js";
import { apiClient } from "../api-client.js";
import type { UserMatchHistoryItem } from "../types.js";

export interface MatchHistoryPanelProps {
  readonly onResumeMatch: (matchId: string) => void;
  readonly onOpenReplay: (matchId: string) => void;
}

export function MatchHistoryPanel({ onResumeMatch, onOpenReplay }: MatchHistoryPanelProps) {
  const [items, setItems] = useState<UserMatchHistoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listMyMatches(1, 10);
      setItems([...res.items]);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được lịch sử trận đấu.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  return (
    <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-amber-100">Lịch sử trận đấu ({total})</h2>
          <p className="text-[11px] text-slate-400">
            Vào lại trận đang diễn ra hoặc mở Full Replay các trận đã kết thúc.
          </p>
        </div>
        <button
          type="button"
          aria-label="Làm mới lịch sử trận đấu"
          title="Làm mới lịch sử trận đấu"
          onClick={() => void loadHistory()}
          className="flex min-h-8 min-w-8 items-center justify-center rounded-md border border-slate-700 text-xs text-slate-300 hover:bg-slate-800 max-lg:min-h-10 max-lg:min-w-10"
        >
          ↻
        </button>
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
          {loading ? "Đang tải lịch sử trận đấu..." : "Bạn chưa tham gia trận đấu nào."}
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            const wl = WARLORD_MAP[item.myWarlordId];
            return (
              <div
                key={item.matchId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: wl.color }}
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-100">{wl.name}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                        Map {item.mapSize}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {item.totalRounds} vòng
                      </span>
                      {item.status === "FINISHED" ? (
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            item.isWinner
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {item.isWinner ? "THẮNG" : "THUA"}
                        </span>
                      ) : (
                        <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          {getMatchStatusLabel(item.status)}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      {new Date(item.createdAt).toLocaleString("vi-VN")}
                    </div>
                  </div>
                </div>

                {item.status === "ACTIVE" ? (
                  <button
                    type="button"
                    onClick={() => onResumeMatch(item.matchId)}
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    Vào lại trận
                  </button>
                ) : item.status === "FINISHED" ? (
                  <button
                    type="button"
                    onClick={() => onOpenReplay(item.matchId)}
                    className="rounded-lg border border-amber-500/60 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    Xem Replay
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
