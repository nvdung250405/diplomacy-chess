import {
  WARLORD_MAP,
  getValidSpawnProvinces,
  type CoreGameState,
  type MapSnapshotV25,
  type OrderInput,
  type PlayerScopedMatchState,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import { useEffect, useMemo, useRef, useState } from "react";
import { getActionLabel, getPlayerStatusLabel, getRelicLabel } from "./helpers.js";

export interface TacticalSidebarProps {
  readonly mapSnapshot: MapSnapshotV25;
  readonly matchState: PlayerScopedMatchState;
  readonly coreState: CoreGameState;
  readonly draftOrders: readonly OrderInput[];
  readonly buildSelection: readonly string[];
  readonly isHost: boolean;
  readonly showLastRoundOverlay: boolean;
  readonly onReorderOrder: (fromIdx: number, toIdx: number) => void;
  readonly onRemoveOrder: (unitProvinceId: string) => void;
  readonly onLockOrders: () => void;
  readonly onUnlockOrders: () => void;
  readonly onForceAdvance: () => void;
  readonly onSubmitBuild: () => void;
  readonly onVoteDraw: (accept: boolean) => void;
  readonly onSurrender: () => void;
  readonly onToggleLastRoundOverlay: (show: boolean) => void;
  readonly onOpenReplay?: () => void;
  readonly onReportFaction?: (warlordId: WarlordId, displayName: string) => void;
}

export function TacticalSidebar({
  mapSnapshot,
  matchState,
  coreState,
  draftOrders,
  buildSelection,
  isHost,
  showLastRoundOverlay,
  onReorderOrder,
  onRemoveOrder,
  onLockOrders,
  onUnlockOrders,
  onForceAdvance,
  onSubmitBuild,
  onVoteDraw,
  onSurrender,
  onToggleLastRoundOverlay,
  onOpenReplay,
  onReportFaction,
}: TacticalSidebarProps) {
  const [confirmSurrender, setConfirmSurrender] = useState(false);
  const [pendingLockAction, setPendingLockAction] = useState<"lock" | "unlock" | null>(null);
  const lockTimeoutRef = useRef<number | null>(null);

  // Clear pending lock/unlock guard once authoritative lock state changes
  useEffect(() => {
    setPendingLockAction(null);
    if (lockTimeoutRef.current !== null) {
      window.clearTimeout(lockTimeoutRef.current);
      lockTimeoutRef.current = null;
    }
  }, [matchState.myOrdersLocked, matchState.currentRound]);

  useEffect(() => {
    return () => {
      if (lockTimeoutRef.current !== null) {
        window.clearTimeout(lockTimeoutRef.current);
      }
    };
  }, []);

  const triggerLockAction = (action: "lock" | "unlock"): void => {
    if (pendingLockAction !== null) return;
    setPendingLockAction(action);
    if (lockTimeoutRef.current !== null) {
      window.clearTimeout(lockTimeoutRef.current);
    }
    lockTimeoutRef.current = window.setTimeout(() => {
      setPendingLockAction(null);
      lockTimeoutRef.current = null;
    }, 2500);
    if (action === "lock") {
      onLockOrders();
    } else {
      onUnlockOrders();
    }
  };

  const provinceNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of mapSnapshot.provinces) map.set(p.id, p.name);
    return map;
  }, [mapSnapshot]);

  const isPlayer = matchState.viewerRole === "PLAYER" && matchState.myWarlordId !== null;
  const isPhase1 = matchState.currentPhase === "PHASE_1_ACTION" && matchState.matchStatus === "ACTIVE";
  const isPhase2 = matchState.currentPhase === "PHASE_2_BUILD_DISBAND" && matchState.matchStatus === "ACTIVE";

  const delta = matchState.myPendingBuildDelta;
  const validSpawns =
    isPhase2 && isPlayer && matchState.myWarlordId && delta > 0
      ? getValidSpawnProvinces(coreState, matchState.myWarlordId)
      : [];
  const requiredBuildCount =
    delta > 0 ? Math.min(delta, validSpawns.length) : Math.abs(delta);
  const stuckCity = delta > 0 && validSpawns.length === 0;

  return (
    <aside className="flex h-full flex-col gap-3 overflow-y-auto border-l border-amber-900/40 bg-slate-900/95 p-3.5 text-xs">
      {/* Phase 1 Draft Orders */}
      {isPlayer && isPhase1 && (
        <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-bold text-amber-200">
              Lệnh nháp ({draftOrders.length})
            </h2>
            {matchState.myOrdersLocked && (
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                ĐÃ KHÓA
              </span>
            )}
          </div>

          {draftOrders.length === 0 ? (
            <p className="py-2 text-[11px] text-slate-400">
              Bấm vào quân cờ của bạn trên bản đồ rồi chọn chấm mục tiêu để lập lệnh. Quân chưa có lệnh mặc định Tự thủ.
            </p>
          ) : (
            <div className="mb-3 space-y-1.5">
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
                        className="flex min-h-8 min-w-8 items-center justify-center rounded text-slate-300 hover:bg-slate-800 disabled:opacity-30 max-lg:min-h-10 max-lg:min-w-10"
                        title="Tăng thứ tự ưu tiên"
                        aria-label={`Tăng thứ tự ưu tiên lệnh ${idx + 1}`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={idx === draftOrders.length - 1}
                        onClick={() => onReorderOrder(idx, idx + 1)}
                        className="flex min-h-8 min-w-8 items-center justify-center rounded text-slate-300 hover:bg-slate-800 disabled:opacity-30 max-lg:min-h-10 max-lg:min-w-10"
                        title="Giảm thứ tự ưu tiên"
                        aria-label={`Giảm thứ tự ưu tiên lệnh ${idx + 1}`}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveOrder(order.unitProvinceId)}
                        className="flex min-h-8 min-w-8 items-center justify-center rounded text-rose-300 hover:bg-rose-950 max-lg:min-h-10 max-lg:min-w-10"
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

          <div className="flex flex-col gap-2">
            {matchState.myOrdersLocked ? (
              <button
                type="button"
                disabled={pendingLockAction !== null}
                onClick={() => triggerLockAction("unlock")}
                className="w-full rounded-lg border border-amber-500/60 bg-slate-800 py-2 font-semibold text-amber-200 hover:bg-slate-700 disabled:opacity-60"
              >
                {pendingLockAction === "unlock" ? "Đang mở khóa..." : "Mở khóa lệnh"}
              </button>
            ) : (
              <button
                type="button"
                disabled={pendingLockAction !== null}
                onClick={() => triggerLockAction("lock")}
                className="w-full rounded-lg bg-amber-500 py-2 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
              >
                {pendingLockAction === "lock"
                  ? "Đang khóa lệnh..."
                  : `Khóa lệnh vòng ${matchState.currentRound}`}
              </button>
            )}

            {isHost && matchState.config.phase1Duration === "UNLIMITED" && (
              <button
                type="button"
                onClick={onForceAdvance}
                className="w-full rounded-lg border border-sky-500/50 bg-sky-950/40 py-1.5 font-semibold text-sky-200 hover:bg-sky-900/50"
              >
                Ép qua vòng (Host)
              </button>
            )}

            <button
              type="button"
              onClick={() => onVoteDraw(matchState.drawVoteStatus.myVote !== true)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 py-1.5 text-slate-200 hover:bg-slate-800"
            >
              {matchState.drawVoteStatus.myVote === true ? "Rút phiếu Hòa" : "Đề xuất / Đồng ý Hòa"}{" "}
              ({matchState.drawVoteStatus.yesVotes}/{matchState.drawVoteStatus.requiredVotes})
            </button>
          </div>
        </section>
      )}

      {/* Phase 2 Build / Disband */}
      {isPlayer && isPhase2 && (
        <section className="rounded-xl border border-emerald-600/50 bg-emerald-950/25 p-3">
          <h2 className="mb-1.5 font-bold text-emerald-200">
            Pha 2: {delta > 0 ? "Sinh quân mới" : delta < 0 ? "Giải tán quân" : "Cân bằng"}
          </h2>
          {delta === 0 ? (
            <p className="text-[11px] text-slate-300">
              Quân số của bạn đã cân bằng với số Thành thị. Đang chờ các sứ quân khác...
            </p>
          ) : stuckCity ? (
            <p className="text-[11px] text-amber-200">
              Bạn được sinh +{delta} quân nhưng hiện không còn Thành thị hợp lệ nào trống (kẹt thành). Suất sẽ tự tính lại ở vòng sau.
            </p>
          ) : (
            <>
              <p className="mb-2 text-[11px] text-slate-300">
                Chọn <strong>{requiredBuildCount}</strong>{" "}
                {delta > 0 ? "Thành thị trống (vòng xanh lá)" : "quân cần giải tán (vòng đỏ)"} trên bản đồ. Đã chọn:{" "}
                <strong>
                  {buildSelection.length}/{requiredBuildCount}
                </strong>
                .
              </p>
              {buildSelection.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1">
                  {buildSelection.map((pid) => (
                    <span
                      key={pid}
                      className="rounded bg-slate-900 px-2 py-0.5 text-[10px] text-amber-200"
                    >
                      {provinceNameById.get(pid) ?? pid}
                    </span>
                  ))}
                </div>
              )}
              <button
                type="button"
                disabled={buildSelection.length !== requiredBuildCount}
                onClick={onSubmitBuild}
                className="w-full rounded-lg bg-emerald-500 py-2 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                Xác nhận {delta > 0 ? "sinh quân" : "giải tán"}
              </button>
            </>
          )}
        </section>
      )}

      {/* Last Round Resolution Toggle */}
      {matchState.lastRoundResolution && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => onToggleLastRoundOverlay(!showLastRoundOverlay)}
            className={`rounded-xl border px-3 py-2 text-left font-medium transition ${
              showLastRoundOverlay
                ? "border-amber-500 bg-amber-500/20 text-amber-200"
                : "border-slate-800 bg-slate-950/70 text-slate-300 hover:bg-slate-800"
            }`}
          >
            {showLastRoundOverlay ? "✓ Đang xem" : "Xem"} lớp kết quả vòng{" "}
            {matchState.lastRoundResolution.roundNumber}
          </button>
          {onOpenReplay && (
            <button
              type="button"
              onClick={onOpenReplay}
              className="rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-1.5 text-left text-[11px] font-medium text-amber-200 hover:bg-slate-800"
            >
              ⟲ Duyệt Replay các vòng trước
            </button>
          )}
        </div>
      )}

      {/* Relic Bag summary */}
      {isPlayer && (
        <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <h2 className="font-bold text-amber-100">Túi Bảo vật của bạn</h2>
            <span className="font-mono text-[10px] text-slate-400">
              {matchState.myRelicBag.length}/{matchState.config.relicBagCapacity}
            </span>
          </div>
          {matchState.myRelicBag.length === 0 ? (
            <p className="text-[11px] text-slate-400">Túi đang trống.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {matchState.myRelicBag.map((relic, idx) => (
                <span
                  key={`${relic}-${idx}`}
                  className="rounded-lg border border-amber-600/50 bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-200"
                >
                  {getRelicLabel(relic)}
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Factions Overview */}
      <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
        <h2 className="mb-2 font-bold text-amber-100">Bảng Sứ quân</h2>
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
                        className="flex min-h-8 min-w-8 items-center justify-center rounded text-[11px] text-slate-400 hover:bg-rose-950 hover:text-rose-300 max-lg:min-h-10 max-lg:min-w-10"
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
