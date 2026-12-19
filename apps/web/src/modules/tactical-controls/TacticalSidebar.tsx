import {
  WARLORD_MAP,
  type MapSnapshotV25,
  type OrderInput,
  type PlayerScopedMatchState,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import { useMemo, useState } from "react";
import { getActionLabel, getPlayerStatusLabel, getRelicLabel } from "./helpers.js";

export interface TacticalSidebarProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly mapSnapshot: MapSnapshotV25;
  readonly matchState: PlayerScopedMatchState;
  readonly draftOrders: readonly OrderInput[];
  readonly showLastRoundOverlay: boolean;
  readonly onReorderOrder: (fromIdx: number, toIdx: number) => void;
  readonly onRemoveOrder: (unitProvinceId: string) => void;
  readonly onSurrender: () => void;
  readonly onToggleLastRoundOverlay: (show: boolean) => void;
  readonly onReportFaction?: (warlordId: WarlordId, displayName: string) => void;
}

export function TacticalSidebar({
  isOpen,
  onClose,
  mapSnapshot,
  matchState,
  draftOrders,
  showLastRoundOverlay,
  onReorderOrder,
  onRemoveOrder,
  onSurrender,
  onToggleLastRoundOverlay,
  onReportFaction,
}: TacticalSidebarProps) {
  const [confirmSurrender, setConfirmSurrender] = useState(false);

  const provinceNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of mapSnapshot.provinces) map.set(p.id, p.name);
    return map;
  }, [mapSnapshot]);

  if (!isOpen) return null;

  const isPlayer = matchState.viewerRole === "PLAYER" && matchState.myWarlordId !== null;
  const isPhase1 = matchState.currentPhase === "PHASE_1_ACTION" && matchState.matchStatus === "ACTIVE";

  return (
    <aside
      aria-label="Bảng chiến thuật và sứ quân"
      className="fixed top-14 right-4 bottom-20 z-35 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto rounded-2xl border border-amber-700/50 bg-slate-900/95 p-3.5 text-xs shadow-2xl backdrop-blur-md"
    >
      {/* Drawer Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <h2 className="font-bold text-amber-200">Chiến thuật & Sứ quân</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng bảng chiến thuật"
          title="Đóng (O / Esc)"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          ✕
        </button>
      </div>

      {/* Phase 1 Draft Orders */}
      {isPlayer && isPhase1 && (
        <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-bold text-amber-200">Lệnh nháp ({draftOrders.length})</h3>
            {matchState.myOrdersLocked && (
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                ĐÃ KHÓA
              </span>
            )}
          </div>

          {draftOrders.length === 0 ? (
            <p className="py-1.5 text-[11px] text-slate-400">
              Chọn quân ta trên bản đồ hoặc nhấn <kbd className="font-mono text-amber-200">Tab</kbd> để lập lệnh. Quân chưa có lệnh mặc định Tự thủ.
            </p>
          ) : (
            <div className="space-y-1.5">
              {draftOrders.map((order, idx) => (
                <div
                  key={order.unitProvinceId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-100">
                      <span className="mr-1 font-mono text-amber-400">#{idx + 1}</span>
                      {provinceNameById.get(order.unitProvinceId) ?? order.unitProvinceId} →{" "}
                      {provinceNameById.get(order.targetProvinceId) ?? order.targetProvinceId}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {getActionLabel(order.actionType)}
                      {order.relic ? ` • ${getRelicLabel(order.relic)}` : ""}
                    </div>
                  </div>
                  {!matchState.myOrdersLocked && (
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onReorderOrder(idx, idx - 1)}
                        className="flex min-h-7 min-w-7 items-center justify-center rounded text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                        title="Tăng thứ tự ưu tiên"
                        aria-label={`Tăng thứ tự ưu tiên lệnh ${idx + 1}`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={idx === draftOrders.length - 1}
                        onClick={() => onReorderOrder(idx, idx + 1)}
                        className="flex min-h-7 min-w-7 items-center justify-center rounded text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                        title="Giảm thứ tự ưu tiên"
                        aria-label={`Giảm thứ tự ưu tiên lệnh ${idx + 1}`}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveOrder(order.unitProvinceId)}
                        className="flex min-h-7 min-w-7 items-center justify-center rounded text-rose-300 hover:bg-rose-950"
                        title="Xóa lệnh"
                        aria-label={`Xóa lệnh ${idx + 1}`}
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Last Round Resolution Overlay Toggle */}
      {matchState.lastRoundResolution && (
        <button
          type="button"
          onClick={() => onToggleLastRoundOverlay(!showLastRoundOverlay)}
          className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left font-medium transition ${
            showLastRoundOverlay
              ? "border-amber-500 bg-amber-500/20 text-amber-200"
              : "border-slate-800 bg-slate-950/70 text-slate-300 hover:bg-slate-800"
          }`}
        >
          <span>
            {showLastRoundOverlay ? "✓ Đang xem" : "Xem"} lớp kết quả vòng{" "}
            {matchState.lastRoundResolution.roundNumber}
          </span>
          <kbd className="rounded border border-slate-600 bg-slate-800 px-1 font-mono text-[9px] text-slate-300">
            V
          </kbd>
        </button>
      )}

      {/* Factions Overview */}
      <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
        <h3 className="mb-2 font-bold text-amber-100">Bảng Sứ quân</h3>
        <div className="space-y-1.5">
          {matchState.factions.map((faction) => {
            const wl = WARLORD_MAP[faction.warlordId];
            return (
              <div
                key={faction.warlordId}
                className={`rounded-lg border px-2.5 py-2 ${
                  faction.status === "ALIVE"
                    ? "border-slate-800 bg-slate-900/90"
                    : "border-slate-800/60 bg-slate-950/60 opacity-60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 truncate">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: wl.color }}
                    />
                    <span className="truncate font-semibold text-slate-100">
                      {faction.displayName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] text-amber-300">
                      {faction.cityCount} thành / {faction.unitCount} quân
                    </span>
                    {onReportFaction && faction.warlordId !== matchState.myWarlordId && (
                      <button
                        type="button"
                        onClick={() => onReportFaction(faction.warlordId, faction.displayName)}
                        className="flex min-h-7 min-w-7 items-center justify-center rounded text-[11px] text-slate-400 hover:bg-rose-950 hover:text-rose-300"
                        title="Báo cáo sứ quân này"
                        aria-label={`Báo cáo sứ quân ${faction.displayName}`}
                      >
                        ⚑
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                  <span>{getPlayerStatusLabel(faction.status)}</span>
                  {faction.consecutiveAfkRounds > 0 && (
                    <span className="rounded bg-rose-950 px-1.5 py-0.2 text-rose-300">
                      AFK {faction.consecutiveAfkRounds}
                    </span>
                  )}
                  {faction.publicRelicBag && faction.publicRelicBag.length > 0 && (
                    <span className="text-amber-300">
                      {faction.publicRelicBag.map(getRelicLabel).join(", ")}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Surrender */}
      {isPlayer && matchState.matchStatus === "ACTIVE" && (
        <div className="mt-auto pt-1">
          {!confirmSurrender ? (
            <button
              type="button"
              onClick={() => setConfirmSurrender(true)}
              className="w-full rounded-lg border border-rose-800/60 bg-rose-950/30 py-1.5 text-rose-300 hover:bg-rose-900/40"
            >
              Đầu hàng
            </button>
          ) : (
            <div className="rounded-lg border border-rose-600/70 bg-rose-950/60 p-2.5">
              <p className="mb-2 text-[11px] text-rose-100">
                Xác nhận đầu hàng? Toàn bộ quân bị xóa và bạn trở thành Khán giả.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmSurrender(false)}
                  className="flex-1 rounded bg-slate-800 py-1 text-slate-200 hover:bg-slate-700"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmSurrender(false);
                    onSurrender();
                  }}
                  className="flex-1 rounded bg-rose-600 py-1 font-bold text-white hover:bg-rose-500"
                >
                  Xác nhận
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
