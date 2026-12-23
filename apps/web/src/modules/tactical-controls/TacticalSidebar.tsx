import {
  WARLORD_MAP,
  getWinThreshold,
  type MapSnapshotV25,
  type OrderInput,
  type PlayerScopedMatchState,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import { useMemo, useState } from "react";
import { getActionLabel, getPlayerStatusLabel, getRelicLabel } from "./helpers.js";

export interface ScoreboardRailProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly matchState: PlayerScopedMatchState;
  readonly onReportFaction?: (warlordId: WarlordId, displayName: string) => void;
}

export function ScoreboardRail({
  isOpen,
  onClose,
  matchState,
  onReportFaction,
}: ScoreboardRailProps) {
  const [scoreboardExpanded, setScoreboardExpanded] = useState(true);

  const sortedFactions = useMemo(() => {
    return [...matchState.factions].sort((a, b) => {
      if (a.status === "ALIVE" && b.status !== "ALIVE") return -1;
      if (a.status !== "ALIVE" && b.status === "ALIVE") return 1;
      if (b.cityCount !== a.cityCount) return b.cityCount - a.cityCount;
      if (b.unitCount !== a.unitCount) return b.unitCount - a.unitCount;
      return a.warlordId < b.warlordId ? -1 : a.warlordId > b.warlordId ? 1 : 0;
    });
  }, [matchState.factions]);

  if (!isOpen) return null;

  const winThreshold = getWinThreshold(matchState.config);
  const isEliteCap = matchState.config.armyMode === "ELITE_CAP";

  return (
    <aside
      aria-label="Bảng chiến thuật và sứ quân"
      className="pointer-events-none fixed top-14 right-3 bottom-20 z-25 flex w-64 max-w-[calc(100vw-1.5rem)] flex-col text-xs"
    >
      <section className="pointer-events-auto flex max-h-full flex-col overflow-hidden rounded-xl border border-amber-800/45 bg-slate-950/82 shadow-xl backdrop-blur-md">
        <div className="flex items-center justify-between border-b border-slate-800/80 px-2.5 py-1.5">
          <button
            type="button"
            onClick={(ev) => {
              ev.currentTarget.blur();
              setScoreboardExpanded((prev) => !prev);
            }}
            aria-expanded={scoreboardExpanded}
            className="flex flex-1 items-center gap-1.5 text-left font-bold text-amber-200 hover:text-amber-100"
          >
            <span className="text-[10px] text-slate-400">{scoreboardExpanded ? "▾" : "▸"}</span>
            <span>Bảng Sứ quân</span>
            {winThreshold !== null && (
              <span className="ml-auto mr-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
                Mốc {winThreshold}■
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={(ev) => {
              ev.currentTarget.blur();
              onClose();
            }}
            aria-label="Đóng bảng chiến thuật"
            title="Thu gọn (O)"
            className="flex h-5 w-5 items-center justify-center rounded text-[11px] text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            »
          </button>
        </div>

        {scoreboardExpanded && (
          <ul className="space-y-1 overflow-y-auto p-1.5">
            {sortedFactions.map((faction) => {
              const wl = WARLORD_MAP[faction.warlordId];
              const isMe = faction.warlordId === matchState.myWarlordId;
              const isAlive = faction.status === "ALIVE";
              const progressPct =
                winThreshold !== null && winThreshold > 0
                  ? Math.min(100, Math.max(0, Math.round((faction.cityCount / winThreshold) * 100)))
                  : null;
              const cityText =
                winThreshold !== null
                  ? `${faction.cityCount}/${winThreshold}■`
                  : `${faction.cityCount}■`;
              const unitText = isEliteCap
                ? `${faction.unitCount}/${matchState.config.eliteUnitCap}⚔`
                : `${faction.unitCount}⚔`;

              return (
                <li
                  key={faction.warlordId}
                  title={`${faction.displayName} • ${getPlayerStatusLabel(faction.status)}`}
                  className={`group rounded-lg px-2 py-1.5 transition ${
                    isMe
                      ? "border border-amber-500/50 bg-amber-950/35"
                      : isAlive
                        ? "border border-transparent hover:bg-slate-900/85"
                        : "border border-transparent opacity-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/40"
                        style={{ backgroundColor: wl.color }}
                      />
                      <span className="truncate text-[11px] font-medium text-slate-100">
                        {faction.displayName}
                      </span>
                      {faction.consecutiveAfkRounds > 0 && (
                        <span className="shrink-0 rounded bg-rose-950/90 px-1 font-mono text-[9px] font-bold text-rose-300">
                          AFK
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <span className="font-mono text-[10px] font-semibold text-amber-200">
                        {cityText} {unitText}
                      </span>
                      {onReportFaction && !isMe && (
                        <button
                          type="button"
                          onClick={() => onReportFaction(faction.warlordId, faction.displayName)}
                          className="flex h-5 w-5 items-center justify-center rounded text-[10px] text-slate-400 opacity-0 transition hover:bg-rose-950 hover:text-rose-300 group-hover:opacity-100 focus:opacity-100"
                          title="Báo cáo sứ quân này"
                          aria-label={`Báo cáo sứ quân ${faction.displayName}`}
                        >
                          ⚑
                        </button>
                      )}
                    </div>
                  </div>

                  {progressPct !== null && (
                    <div
                      aria-hidden="true"
                      className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-800/90"
                    >
                      <div
                        className="h-full rounded-full transition-[width] duration-300"
                        style={{
                          width: `${progressPct}%`,
                          backgroundColor: wl.color,
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </aside>
  );
}

export interface DraftOrdersRailProps {
  readonly isOpen: boolean;
  readonly mapSnapshot: MapSnapshotV25;
  readonly matchState: PlayerScopedMatchState;
  readonly draftOrders: readonly OrderInput[];
  readonly myUnitCount: number;
  readonly topOffsetPx?: number;
  readonly onReorderOrder: (fromIdx: number, toIdx: number) => void;
  readonly onRemoveOrder: (unitProvinceId: string) => void;
}

export function DraftOrdersRail({
  isOpen,
  mapSnapshot,
  matchState,
  draftOrders,
  myUnitCount,
  topOffsetPx = 198,
  onReorderOrder,
  onRemoveOrder,
}: DraftOrdersRailProps) {
  const [ordersExpanded, setOrdersExpanded] = useState(true);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const provinceNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of mapSnapshot.provinces) map.set(p.id, p.name);
    return map;
  }, [mapSnapshot]);

  const isPlayer = matchState.viewerRole === "PLAYER" && matchState.myWarlordId !== null;
  const isPhase1 =
    matchState.currentPhase === "PHASE_1_ACTION" && matchState.matchStatus === "ACTIVE";

  if (!isOpen || !isPlayer || !isPhase1) return null;

  const remainingUnordered = Math.max(0, myUnitCount - draftOrders.length);
  const canDrag = !matchState.myOrdersLocked;

  const clearDrag = (): void => {
    setDragFromIdx(null);
    setDragOverIdx(null);
  };

  return (
    <aside
      aria-label="Danh sách lệnh nháp"
      style={{
        top: `${topOffsetPx}px`,
        maxHeight: `calc(100vh - ${topOffsetPx + 144}px)`,
      }}
      className="pointer-events-none fixed left-3 z-25 flex w-64 max-w-[calc(100vw-1.5rem)] flex-col text-xs"
    >
      <section className="pointer-events-auto flex min-h-0 flex-col overflow-hidden rounded-xl border border-amber-800/45 bg-slate-950/82 shadow-xl backdrop-blur-md">
        <div className="flex items-center justify-between border-b border-slate-800/80 px-2.5 py-1.5">
          <button
            type="button"
            onClick={(ev) => {
              ev.currentTarget.blur();
              setOrdersExpanded((prev) => !prev);
            }}
            aria-expanded={ordersExpanded}
            className="flex flex-1 items-center gap-1.5 text-left font-bold text-amber-200 hover:text-amber-100"
          >
            <span className="text-[10px] text-slate-400">{ordersExpanded ? "▾" : "▸"}</span>
            <span>
              Lệnh nháp ({draftOrders.length}/{myUnitCount})
            </span>
          </button>
          {matchState.myOrdersLocked && (
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
              ĐÃ KHÓA
            </span>
          )}
        </div>

        {ordersExpanded && (
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {draftOrders.length === 0 ? (
              <p className="px-1.5 py-1 text-[11px] text-slate-400">
                Chưa có lệnh • <kbd className="font-mono text-amber-200">Tab</kbd> để chọn quân
              </p>
            ) : (
              <div className="space-y-1">
                {draftOrders.map((order, idx) => {
                  const isDropTarget =
                    dragOverIdx === idx && dragFromIdx !== null && dragFromIdx !== idx;
                  return (
                    <div
                      key={order.unitProvinceId}
                      draggable={canDrag}
                      onDragStart={(ev) => {
                        if (!canDrag) return;
                        setDragFromIdx(idx);
                        ev.dataTransfer.effectAllowed = "move";
                        ev.dataTransfer.setData("text/plain", String(idx));
                      }}
                      onDragOver={(ev) => {
                        if (!canDrag || dragFromIdx === null) return;
                        ev.preventDefault();
                        ev.dataTransfer.dropEffect = "move";
                        if (dragOverIdx !== idx) setDragOverIdx(idx);
                      }}
                      onDragLeave={() => {
                        if (dragOverIdx === idx) setDragOverIdx(null);
                      }}
                      onDrop={(ev) => {
                        if (!canDrag) return;
                        ev.preventDefault();
                        const from = dragFromIdx;
                        clearDrag();
                        if (from !== null && from !== idx) {
                          onReorderOrder(from, idx);
                        }
                      }}
                      onDragEnd={clearDrag}
                      className={`flex items-center gap-1 rounded-lg border bg-slate-900/90 px-1.5 py-1 transition ${
                        isDropTarget
                          ? "border-amber-400 ring-1 ring-amber-400/60"
                          : dragFromIdx === idx
                            ? "border-amber-500/60 opacity-60"
                            : "border-slate-800"
                      }`}
                    >
                      {canDrag && (
                        <span
                          title="Kéo thả để đổi thứ tự ưu tiên"
                          className="shrink-0 cursor-grab select-none px-0.5 text-[11px] leading-none text-slate-500 hover:text-amber-300 active:cursor-grabbing"
                        >
                          ⋮⋮
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-semibold text-slate-100">
                          <span className="mr-1 font-mono text-amber-400">#{idx + 1}</span>
                          {provinceNameById.get(order.unitProvinceId) ?? order.unitProvinceId} →{" "}
                          {provinceNameById.get(order.targetProvinceId) ?? order.targetProvinceId}
                        </div>
                        <div className="truncate text-[9px] text-slate-400">
                          {getActionLabel(order.actionType)}
                          {order.relic ? ` • ${getRelicLabel(order.relic)}` : ""}
                        </div>
                      </div>
                      {canDrag && (
                        <div className="flex shrink-0 items-center">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onReorderOrder(idx, idx - 1)}
                            className="flex h-5 w-5 items-center justify-center rounded text-[10px] text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                            title="Tăng thứ tự ưu tiên"
                            aria-label={`Tăng thứ tự ưu tiên lệnh ${idx + 1}`}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={idx === draftOrders.length - 1}
                            onClick={() => onReorderOrder(idx, idx + 1)}
                            className="flex h-5 w-5 items-center justify-center rounded text-[10px] text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                            title="Giảm thứ tự ưu tiên"
                            aria-label={`Giảm thứ tự ưu tiên lệnh ${idx + 1}`}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveOrder(order.unitProvinceId)}
                            className="flex h-5 w-5 items-center justify-center rounded text-[10px] text-rose-300 hover:bg-rose-950"
                            title="Xóa lệnh"
                            aria-label={`Xóa lệnh ${idx + 1}`}
                          >
                            ✕
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                {remainingUnordered > 0 && (
                  <p className="px-1 pt-0.5 text-[10px] text-amber-300/85">
                    Còn {remainingUnordered} quân mặc định Tự thủ
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </aside>
  );
}

export interface TacticalSidebarProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly mapSnapshot: MapSnapshotV25;
  readonly matchState: PlayerScopedMatchState;
  readonly draftOrders: readonly OrderInput[];
  readonly myUnitCount: number;
  readonly leftTopOffsetPx?: number;
  readonly onReorderOrder: (fromIdx: number, toIdx: number) => void;
  readonly onRemoveOrder: (unitProvinceId: string) => void;
  readonly onReportFaction?: (warlordId: WarlordId, displayName: string) => void;
}

export function TacticalSidebar({
  isOpen,
  onClose,
  mapSnapshot,
  matchState,
  draftOrders,
  myUnitCount,
  leftTopOffsetPx,
  onReorderOrder,
  onRemoveOrder,
  onReportFaction,
}: TacticalSidebarProps) {
  return (
    <>
      <DraftOrdersRail
        isOpen={isOpen}
        mapSnapshot={mapSnapshot}
        matchState={matchState}
        draftOrders={draftOrders}
        myUnitCount={myUnitCount}
        topOffsetPx={leftTopOffsetPx}
        onReorderOrder={onReorderOrder}
        onRemoveOrder={onRemoveOrder}
      />
      <ScoreboardRail
        isOpen={isOpen}
        onClose={onClose}
        matchState={matchState}
        onReportFaction={onReportFaction}
      />
    </>
  );
}
