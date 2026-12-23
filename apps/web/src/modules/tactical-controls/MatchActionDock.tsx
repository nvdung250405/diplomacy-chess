import {
  getValidSpawnProvinces,
  type CoreGameState,
  type PlayerScopedMatchState,
} from "@diplomacy-chess/game-core";
import { useEffect, useRef, useState } from "react";
import { getRelicLabel } from "./helpers.js";
import {
  DEFAULT_KEYBINDS,
  formatKeyCodeLabel,
  type KeybindMap,
} from "./keybinds.js";

export interface MatchActionDockProps {
  readonly matchState: PlayerScopedMatchState;
  readonly coreState: CoreGameState;
  readonly buildSelection: readonly string[];
  readonly buildSubmitted?: boolean;
  readonly draftOrderCount: number;
  readonly myUnitCount: number;
  readonly isHost: boolean;
  readonly disbandMode?: boolean;
  readonly pendingBuildDelta?: number;
  readonly validSpawnProvinceIds?: readonly string[];
  readonly showKeybindBadges?: boolean;
  readonly keybinds?: Readonly<KeybindMap>;
  readonly onLockOrders: () => void;
  readonly onUnlockOrders: () => void;
  readonly onForceAdvance: () => void;
  readonly onSubmitBuild: () => void;
  readonly onToggleDisbandMode?: () => void;
  readonly onSelectNextUnorderedUnit?: () => void;
  readonly onDefendIdleUnits?: () => void;
}

export function MatchActionDock({
  matchState,
  coreState,
  buildSelection,
  buildSubmitted = false,
  draftOrderCount,
  myUnitCount,
  isHost,
  disbandMode = false,
  pendingBuildDelta,
  validSpawnProvinceIds,
  showKeybindBadges = true,
  keybinds = DEFAULT_KEYBINDS,
  onLockOrders,
  onUnlockOrders,
  onForceAdvance,
  onSubmitBuild,
  onToggleDisbandMode,
  onSelectNextUnorderedUnit,
  onDefendIdleUnits,
}: MatchActionDockProps) {
  const [pendingLockAction, setPendingLockAction] = useState<"lock" | "unlock" | null>(null);
  const lockTimeoutRef = useRef<number | null>(null);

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

  const isPlayer = matchState.viewerRole === "PLAYER" && matchState.myWarlordId !== null;
  if (!isPlayer || matchState.matchStatus !== "ACTIVE") return null;

  const isPhase1 = matchState.currentPhase === "PHASE_1_ACTION";
  const isPhase2 = matchState.currentPhase === "PHASE_2_BUILD_DISBAND";

  if (isPhase1) {
    const allUnitsOrdered = myUnitCount > 0 && draftOrderCount >= myUnitCount;
    const delta = pendingBuildDelta ?? matchState.myPendingBuildDelta;
    const validSpawns =
      validSpawnProvinceIds ??
      (matchState.myWarlordId && delta > 0
        ? getValidSpawnProvinces(coreState, matchState.myWarlordId)
        : []);
    const requiredSpawnCount = delta > 0 ? Math.min(delta, validSpawns.length) : 0;
    const requiredDisbandCount = delta < 0 ? Math.abs(delta) : 0;

    return (
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-amber-700/50 bg-slate-950/88 px-3 py-2 text-xs shadow-2xl backdrop-blur-md">
        {matchState.myOrdersLocked ? (
          <button
            type="button"
            aria-pressed={true}
            disabled={pendingLockAction !== null}
            onClick={(ev) => {
              ev.currentTarget.blur();
              triggerLockAction("unlock");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/80 bg-emerald-950/90 px-4 py-1.5 font-bold text-emerald-200 transition hover:bg-emerald-900/90 disabled:opacity-60 max-sm:min-h-11"
          >
            <span>
              {pendingLockAction === "unlock"
                ? "Đang mở khóa..."
                : "🔒 Đã khóa • Mở khóa lệnh"}
            </span>
            {showKeybindBadges && (
              <kbd
                aria-hidden="true"
                className="rounded border border-emerald-500/50 bg-emerald-900/70 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-100 max-sm:hidden [@media(pointer:coarse)]:hidden"
              >
                {formatKeyCodeLabel(keybinds.LOCK_ORDERS)}
              </kbd>
            )}
          </button>
        ) : (
          <button
            type="button"
            aria-pressed={false}
            disabled={pendingLockAction !== null}
            onClick={(ev) => {
              ev.currentTarget.blur();
              triggerLockAction("lock");
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60 max-sm:min-h-11"
          >
            <span>
              {pendingLockAction === "lock"
                ? "Đang khóa..."
                : `Khóa lệnh vòng ${matchState.currentRound}`}
            </span>
            {showKeybindBadges && (
              <kbd
                aria-hidden="true"
                className="rounded border border-slate-950/25 bg-slate-950/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-950 max-sm:hidden [@media(pointer:coarse)]:hidden"
              >
                {formatKeyCodeLabel(keybinds.LOCK_ORDERS)}
              </kbd>
            )}
          </button>
        )}

        <button
          type="button"
          disabled={matchState.myOrdersLocked || myUnitCount === 0}
          onClick={(ev) => {
            ev.currentTarget.blur();
            onSelectNextUnorderedUnit?.();
          }}
          title="Chọn quân chưa có lệnh kế tiếp (Tab)"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-mono text-[11px] font-semibold transition disabled:opacity-60 max-sm:min-h-11 ${
            allUnitsOrdered
              ? "border-emerald-500/60 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/50"
              : "border-amber-500/60 bg-amber-950/45 text-amber-200 hover:bg-amber-900/50"
          }`}
        >
          <span>
            Lệnh: {draftOrderCount}/{myUnitCount}
          </span>
          {showKeybindBadges && (
            <kbd
              aria-hidden="true"
              className="rounded border border-current/35 bg-slate-950/40 px-1 py-0.5 font-mono text-[9px] font-semibold opacity-90 max-sm:hidden [@media(pointer:coarse)]:hidden"
            >
              Tab
            </kbd>
          )}
        </button>

        {!matchState.myOrdersLocked && draftOrderCount < myUnitCount && onDefendIdleUnits && (
          <button
            type="button"
            onClick={(ev) => {
              ev.currentTarget.blur();
              onDefendIdleUnits();
            }}
            title="Gán nhanh lệnh Tự thủ (1 Thủ) cho toàn bộ quân chưa có lệnh"
            className="inline-flex items-center gap-1 rounded-xl border border-sky-500/60 bg-sky-950/55 px-2.5 py-1.5 font-semibold text-sky-200 transition hover:bg-sky-900/60 max-sm:min-h-11"
          >
            <span>🛡 Tự thủ quân rảnh</span>
          </button>
        )}

        {requiredSpawnCount > 0 && (
          <span
            title="Click Thành trống có vòng xanh để đặt quân mới — quân mới đứng giữ thành vòng này"
            className="rounded-xl border border-emerald-500/60 bg-emerald-950/50 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-emerald-200"
          >
            + Sinh: {buildSelection.length}/{requiredSpawnCount}
          </span>
        )}

        {requiredDisbandCount > 0 && (
          <button
            type="button"
            disabled={matchState.myOrdersLocked}
            aria-pressed={disbandMode}
            onClick={onToggleDisbandMode}
            title="Bật để click chọn quân cần giải tán trước khi phân xử"
            className={`rounded-xl border px-2.5 py-1.5 font-mono text-[11px] font-semibold transition disabled:opacity-60 max-sm:min-h-11 ${
              disbandMode
                ? "border-rose-400 bg-rose-500/30 text-rose-100 ring-1 ring-rose-400/70"
                : "border-rose-500/60 bg-rose-950/50 text-rose-200 hover:bg-rose-900/50"
            }`}
          >
            − Giải tán: {buildSelection.length}/{requiredDisbandCount}
          </button>
        )}

        {isHost && matchState.config.phase1Duration === "UNLIMITED" && (
          <button
            type="button"
            onClick={(ev) => {
              ev.currentTarget.blur();
              onForceAdvance();
            }}
            className="rounded-xl border border-sky-500/50 bg-sky-950/50 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-900/60 max-sm:min-h-11"
          >
            Ép qua vòng
          </button>
        )}

        <div className="hidden h-5 w-px bg-slate-700/80 sm:block" />

        <div
          className="hidden items-center gap-1.5 text-[11px] text-amber-200 sm:flex"
          title="Túi Bảo vật của bạn"
        >
          <span className="font-mono text-slate-400">
            Túi {matchState.myRelicBag.length}/{matchState.config.relicBagCapacity}
          </span>
          {matchState.myRelicBag.map((relic, idx) => (
            <span
              key={`${relic}-${idx}`}
              className="rounded-md border border-amber-600/50 bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200"
            >
              {getRelicLabel(relic)}
            </span>
          ))}
        </div>
      </div>
    );
  }

  if (isPhase2) {
    const delta = matchState.myPendingBuildDelta;
    if (delta === 0) {
      return (
        <div className="pointer-events-auto rounded-2xl border border-emerald-700/50 bg-slate-950/88 px-4 py-2 text-xs text-emerald-200 shadow-2xl backdrop-blur-md">
          Quân số đã cân bằng • Đang chờ các sứ quân khác...
        </div>
      );
    }

    const validSpawns =
      matchState.myWarlordId && delta > 0
        ? getValidSpawnProvinces(coreState, matchState.myWarlordId)
        : [];
    const requiredBuildCount =
      delta > 0 ? Math.min(delta, validSpawns.length) : Math.abs(delta);
    const stuckCity = delta > 0 && validSpawns.length === 0;

    if (stuckCity) {
      return (
        <div className="pointer-events-auto rounded-2xl border border-amber-600/50 bg-slate-950/88 px-4 py-2 text-xs text-amber-200 shadow-2xl backdrop-blur-md">
          Kẹt thành: không còn Thành thị hợp lệ trống để sinh +{delta} quân.
        </div>
      );
    }

    if (buildSubmitted) {
      return (
        <div
          role="status"
          className="pointer-events-auto rounded-2xl border border-emerald-500/70 bg-emerald-950/90 px-4 py-2 text-xs font-semibold text-emerald-200 shadow-2xl backdrop-blur-md"
        >
          ✓ Đã xác nhận {delta > 0 ? "sinh quân" : "giải tán"} • Chờ sứ quân khác...
        </div>
      );
    }

    return (
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-3 rounded-2xl border border-emerald-600/60 bg-slate-950/90 px-4 py-2 text-xs shadow-2xl backdrop-blur-md">
        <span className="text-slate-200">
          {delta > 0 ? "Chọn Thành thị trống" : "Chọn quân giải tán"}:{" "}
          <strong className="font-mono text-emerald-300">
            {buildSelection.length}/{requiredBuildCount}
          </strong>
        </span>
        <button
          type="button"
          disabled={buildSelection.length !== requiredBuildCount}
          onClick={(ev) => {
            ev.currentTarget.blur();
            onSubmitBuild();
          }}
          className="rounded-xl bg-emerald-500 px-4 py-1.5 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 max-sm:min-h-11"
        >
          Xác nhận {delta > 0 ? "sinh quân" : "giải tán"}
        </button>
      </div>
    );
  }

  return null;
}
