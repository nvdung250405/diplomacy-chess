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
    <div className="pointer-events-auto flex flex-col items-center gap-1.5 rounded-2xl border border-amber-500/60 bg-slate-950/92 px-3.5 py-2 text-xs shadow-2xl backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <div className="mr-1 font-semibold text-amber-200">
          Quân: <span className="text-white">{provinceName}</span>
        </div>

        {/* Action buttons */}
        <div className="flex rounded-lg bg-slate-900 p-0.5">
          <button
            type="button"
            aria-pressed={selectedAction === "ATTACK"}
            onClick={() => onSelectAction("ATTACK")}
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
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
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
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
          {options.map((opt, idx) => {
            const active = selectedRelic === opt.relic;
            return (
              <button
                key={opt.relic}
                type="button"
                disabled={opt.disabled}
                aria-pressed={active}
                title={opt.reason ?? `Còn ${opt.remainingCount}/${opt.ownedCount} (phím ${idx + 3})`}
                onClick={() => onSelectRelic(active ? null : opt.relic)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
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
          className="ml-0.5 flex min-h-7 min-w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white"
          title="Hủy chọn quân (Esc)"
        >
          ✕
        </button>
      </div>

      {/* Compact keyboard shortcut hints */}
      <div className="hidden flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-[10px] text-slate-400 sm:flex">
        <span><kbd className="font-mono text-amber-200">1</kbd> Công</span>
        <span><kbd className="font-mono text-amber-200">2</kbd> Thủ</span>
        <span><kbd className="font-mono text-amber-200">3–5</kbd> Bảo vật</span>
        <span><kbd className="font-mono text-amber-200">Tab</kbd> xoay mục tiêu</span>
        <span><kbd className="font-mono text-amber-200">Enter</kbd> chốt</span>
        <span><kbd className="font-mono text-amber-200">Del</kbd> xóa</span>
        <span><kbd className="font-mono text-amber-200">Esc</kbd> hủy</span>
      </div>
    </div>
  );
}
