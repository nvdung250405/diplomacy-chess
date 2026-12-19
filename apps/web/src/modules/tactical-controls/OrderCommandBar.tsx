import type {
  ActionType,
  OrderInput,
  RelicMode,
  RelicType,
} from "@diplomacy-chess/game-core";
import { getRelicAvailability, getRelicLabel } from "./helpers.js";

export interface OrderCommandBarProps {
  readonly provinceName: string;
  readonly selectedUnitProvinceId: string;
  readonly selectedAction: ActionType;
  readonly selectedRelic: RelicType | null;
  readonly relicBag: readonly RelicType[];
  readonly relicMode: RelicMode;
  readonly draftOrders: readonly OrderInput[];
  readonly onSelectAction: (action: ActionType) => void;
  readonly onSelectRelic: (relic: RelicType | null) => void;
  readonly onCancel: () => void;
}

export function OrderCommandBar({
  provinceName,
  selectedUnitProvinceId,
  selectedAction,
  selectedRelic,
  relicBag,
  relicMode,
  draftOrders,
  onSelectAction,
  onSelectRelic,
  onCancel,
}: OrderCommandBarProps) {
  const options = getRelicAvailability(
    relicBag,
    draftOrders,
    selectedAction,
    relicMode,
    selectedUnitProvinceId,
  );

  return (
    <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-2xl border border-amber-500/60 bg-slate-900/95 px-4 py-2.5 text-xs shadow-2xl backdrop-blur">
      <div className="mr-1 font-semibold text-amber-200">
        Quân: <span className="text-white">{provinceName}</span>
      </div>

      {/* Action buttons */}
      <div className="flex rounded-lg bg-slate-950 p-0.5">
        <button
          type="button"
          aria-pressed={selectedAction === "ATTACK"}
          onClick={() => onSelectAction("ATTACK")}
          className={`rounded-md px-3 py-1.5 font-semibold transition ${
            selectedAction === "ATTACK"
              ? "bg-rose-600 text-white"
              : "text-slate-300 hover:bg-slate-800"
          }`}
        >
          ⚔ Tiến công
        </button>
        <button
          type="button"
          aria-pressed={selectedAction === "DEFEND"}
          onClick={() => onSelectAction("DEFEND")}
          className={`rounded-md px-3 py-1.5 font-semibold transition ${
            selectedAction === "DEFEND"
              ? "bg-sky-600 text-white"
              : "text-slate-300 hover:bg-slate-800"
          }`}
        >
          🛡 Phòng thủ
        </button>
      </div>

      {/* Relic bag (dim incompatible per 2x3 matrix) */}
      <div className="h-5 w-px bg-slate-700" />
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] text-slate-400">Bảo vật:</span>
        {options.map((opt) => {
          const active = selectedRelic === opt.relic;
          return (
            <button
              key={opt.relic}
              type="button"
              disabled={opt.disabled}
              aria-pressed={active}
              title={opt.reason ?? `Còn ${opt.remainingCount}/${opt.ownedCount}`}
              onClick={() => onSelectRelic(active ? null : opt.relic)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                active
                  ? "border-amber-400 bg-amber-500 text-slate-950"
                  : opt.disabled
                    ? "cursor-not-allowed border-slate-800 bg-slate-950/60 text-slate-400 opacity-50"
                    : "border-amber-600/50 bg-slate-800 text-amber-200 hover:bg-slate-700"
              }`}
            >
              {getRelicLabel(opt.relic)}
              {opt.ownedCount > 0 && (
                <span className="ml-1 opacity-80">({opt.remainingCount})</span>
              )}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onCancel}
        aria-label="Hủy chọn quân"
        className="ml-1 flex min-h-8 min-w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white max-lg:min-h-10 max-lg:min-w-10"
        title="Hủy chọn quân"
      >
        ✕
      </button>
    </div>
  );
}
