import type { PlayerScopedMatchState } from "@diplomacy-chess/game-core";
import { useEffect, useState } from "react";
import {
  LEGEND_ITEMS,
  buildDiamondPoints,
  buildStarPoints,
} from "../modules/board-renderer/index.js";
import { getRelicLabel } from "../modules/tactical-controls/helpers.js";
import {
  DEFAULT_KEYBINDS,
  KEYBIND_ACTION_LIST,
  formatKeyCodeLabel,
  isForbiddenKeyCode,
  type KeybindAction,
  type KeybindMap,
} from "../modules/tactical-controls/keybinds.js";
import { buildReplaySummaryStats } from "../modules/tactical-controls/replay-helpers.js";
import { SHORTCUT_GROUPS } from "./KeyboardShortcutsModal.js";
import { RULES_TABS, type RulesTabId } from "./RulesModal.js";

export type MatchSettingsTab = "DISPLAY" | "REPLAY" | "HELP" | "MATCH";
export type MatchSettingsHelpSubTab = "RULES" | "SHORTCUTS";

export interface MatchSettingsModalProps {
  readonly open: boolean;
  readonly activeTab: MatchSettingsTab;
  readonly helpSubTab: MatchSettingsHelpSubTab;
  readonly matchState: PlayerScopedMatchState;
  readonly showProvinceLabels: boolean;
  readonly showLastRoundOverlay: boolean;
  readonly showKeybindBadges?: boolean;
  readonly keybinds?: Readonly<KeybindMap>;
  readonly onChangeTab: (tab: MatchSettingsTab) => void;
  readonly onChangeHelpSubTab: (sub: MatchSettingsHelpSubTab) => void;
  readonly onToggleProvinceLabels: () => void;
  readonly onToggleLastRoundOverlay: (show: boolean) => void;
  readonly onToggleKeybindBadges?: () => void;
  readonly onRebindKey?: (action: KeybindAction, newCode: string) => void;
  readonly onResetKeybinds?: () => void;
  readonly onOpenReplayBar: () => void;
  readonly onVoteDraw: (accept: boolean) => void;
  readonly onSurrender: () => void;
  readonly onClose: () => void;
}

const MODAL_TABS: readonly { readonly id: MatchSettingsTab; readonly label: string }[] = [
  { id: "DISPLAY", label: "Hiển thị" },
  { id: "REPLAY", label: "Replay" },
  { id: "HELP", label: "Luật & Phím" },
  { id: "MATCH", label: "Trận đấu" },
];

export function MatchSettingsModal({
  open,
  activeTab,
  helpSubTab,
  matchState,
  showProvinceLabels,
  showLastRoundOverlay,
  showKeybindBadges = true,
  keybinds = DEFAULT_KEYBINDS,
  onChangeTab,
  onChangeHelpSubTab,
  onToggleProvinceLabels,
  onToggleLastRoundOverlay,
  onToggleKeybindBadges,
  onRebindKey,
  onResetKeybinds,
  onOpenReplayBar,
  onVoteDraw,
  onSurrender,
  onClose,
}: MatchSettingsModalProps) {
  const [rulesTab, setRulesTab] = useState<RulesTabId>("TARGET");
  const [confirmSurrender, setConfirmSurrender] = useState(false);
  const [recordingAction, setRecordingAction] = useState<KeybindAction | null>(null);
  const [rebindError, setRebindError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmSurrender(false);
      setRecordingAction(null);
      setRebindError(null);
    }
  }, [open, activeTab]);

  useEffect(() => {
    if (helpSubTab !== "SHORTCUTS") {
      setRecordingAction(null);
      setRebindError(null);
    }
  }, [helpSubTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (recordingAction !== null) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.key === "Escape" || ev.code === "Escape") {
          setRecordingAction(null);
          setRebindError(null);
          return;
        }
        const code = ev.code && ev.code.trim().length > 0 ? ev.code : ev.key;
        if (isForbiddenKeyCode(code)) {
          setRebindError("Không thể gán phím hệ thống (Esc, Enter, Tab, Shift, Ctrl, Alt...).");
          return;
        }
        onRebindKey?.(recordingAction, code);
        setRecordingAction(null);
        setRebindError(null);
        return;
      }
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, recordingAction, onRebindKey, onClose]);

  if (!open) return null;

  const isPlayer = matchState.viewerRole === "PLAYER" && matchState.myWarlordId !== null;
  const isActive = matchState.matchStatus === "ACTIVE";
  const lastRes = matchState.lastRoundResolution;
  const lastStats = lastRes ? buildReplaySummaryStats(lastRes) : null;
  const lastRelicEvents = lastRes
    ? [...lastRes.claimedCityRelics, ...lastRes.pickedDynamicDrops]
    : [];
  const activeRulesTab = RULES_TABS.find((t) => t.id === rulesTab) ?? RULES_TABS[0]!;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="match-settings-title"
        className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-amber-600/50 bg-slate-900/95 p-5 text-xs text-slate-100 shadow-2xl"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 id="match-settings-title" className="text-base font-bold text-amber-200">
              ⚙ Cài đặt & Tiện ích trận đấu
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Nhấn <kbd className="font-mono text-amber-200">M</kbd> hoặc{" "}
              <kbd className="font-mono text-amber-200">Esc</kbd> để đóng.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt trận đấu"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        {/* 4 Main Tabs */}
        <div
          role="tablist"
          aria-label="Nhóm cài đặt trận đấu"
          className="mb-4 flex flex-wrap gap-1.5"
        >
          {MODAL_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onChangeTab(tab.id)}
                className={`rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition ${
                  selected
                    ? "border-amber-400 bg-amber-500/20 text-amber-200"
                    : "border-slate-700 bg-slate-950/70 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {activeTab === "DISPLAY" && (
            <div role="tabpanel" className="space-y-4">
              {/* Switches */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/75 px-3.5 py-2.5">
                  <div>
                    <div className="font-semibold text-amber-100">
                      Tên tỉnh trên bản đồ{" "}
                      <kbd className="ml-1 rounded border border-slate-600 bg-slate-800 px-1 font-mono text-[9px] text-amber-200">
                        N
                      </kbd>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Tắt để bản đồ thoáng hơn (vẫn xem tên khi rê chuột).
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showProvinceLabels}
                    aria-label="Bật tắt tên tỉnh trên bản đồ"
                    onClick={onToggleProvinceLabels}
                    className={`relative h-6 w-11 shrink-0 rounded-full border transition ${
                      showProvinceLabels
                        ? "border-amber-400 bg-amber-500"
                        : "border-slate-600 bg-slate-800"
                    }`}
                  >
                    <span
                      className={`block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform ${
                        showProvinceLabels ? "translate-x-5" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/75 px-3.5 py-2.5">
                  <div>
                    <div className="font-semibold text-amber-100">
                      Lớp kết quả vòng trước{" "}
                      <kbd className="ml-1 rounded border border-slate-600 bg-slate-800 px-1 font-mono text-[9px] text-amber-200">
                        V
                      </kbd>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {lastRes
                        ? `Hiển thị mũi tên phân xử vòng ${lastRes.roundNumber}.`
                        : "Chưa có vòng nào được phân xử."}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    disabled={!lastRes}
                    aria-checked={Boolean(lastRes && showLastRoundOverlay)}
                    aria-label="Bật tắt lớp kết quả vòng trước"
                    onClick={() => onToggleLastRoundOverlay(!showLastRoundOverlay)}
                    className={`relative h-6 w-11 shrink-0 rounded-full border transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      lastRes && showLastRoundOverlay
                        ? "border-amber-400 bg-amber-500"
                        : "border-slate-600 bg-slate-800"
                    }`}
                  >
                    <span
                      className={`block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform ${
                        lastRes && showLastRoundOverlay ? "translate-x-5" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>

                {onToggleKeybindBadges && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/75 px-3.5 py-2.5">
                    <div>
                      <div className="font-semibold text-amber-100">
                        Hiển thị phím tắt trên nút
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Hiện các nhãn phím như 1–5, Space, Tab trên thanh điều khiển đáy màn hình.
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={showKeybindBadges}
                      aria-label="Hiển thị phím tắt trên nút"
                      onClick={onToggleKeybindBadges}
                      className={`relative h-6 w-11 shrink-0 rounded-full border transition ${
                        showKeybindBadges
                          ? "border-amber-400 bg-amber-500"
                          : "border-slate-600 bg-slate-800"
                      }`}
                    >
                      <span
                        className={`block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform ${
                          showKeybindBadges ? "translate-x-5" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>
                )}
              </div>

              {/* Legend */}
              <div className="grid gap-3 sm:grid-cols-2">
                <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                  <h3 className="mb-2 font-bold text-amber-200">Chú giải màu mũi tên</h3>
                  <ul className="space-y-1.5">
                    {LEGEND_ITEMS.map((item) => (
                      <li key={item.label} className="flex items-center gap-2 text-[11px]">
                        <svg width="26" height="8" className="shrink-0">
                          <line
                            x1="0"
                            y1="4"
                            x2="24"
                            y2="4"
                            stroke={item.color}
                            strokeWidth="2.6"
                            strokeDasharray={item.dashed ? "5 3" : undefined}
                          />
                        </svg>
                        <span className="text-slate-300">{item.label}</span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                  <h3 className="mb-2 font-bold text-amber-200">4 hình khối bản đồ</h3>
                  <div className="space-y-2 text-[11px] text-slate-300">
                    <div className="flex items-center gap-2">
                      <svg width="18" height="18" viewBox="0 0 16 16" className="shrink-0">
                        <rect
                          x="2.5"
                          y="2.5"
                          width="11"
                          height="11"
                          rx="2"
                          fill="#f8fafc"
                          stroke="#475569"
                          strokeWidth="1.2"
                        />
                        <rect
                          x="4.9"
                          y="4.9"
                          width="6.2"
                          height="6.2"
                          rx="0.8"
                          fill="none"
                          stroke="#475569"
                          strokeOpacity="0.55"
                          strokeWidth="0.9"
                        />
                      </svg>
                      <span>Vuông = Thành thị</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <svg width="18" height="18" viewBox="0 0 16 16" className="shrink-0">
                        <polygon
                          points={buildStarPoints(8, 8, 6.8, 3.25)}
                          fill="#f8fafc"
                          stroke="#3b2f21"
                          strokeWidth="1.1"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span>Sao = Thủ đô (+1 thủ)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <svg width="18" height="18" viewBox="0 0 16 16" className="shrink-0">
                        <circle
                          cx="8"
                          cy="8"
                          r="5.6"
                          fill="#ef4444"
                          stroke="#7f1d1d"
                          strokeWidth="1.4"
                        />
                        <circle
                          cx="8"
                          cy="8"
                          r="4.1"
                          fill="none"
                          stroke="#ffffff"
                          strokeOpacity="0.35"
                          strokeWidth="0.8"
                        />
                      </svg>
                      <span>Tròn = Quân cờ</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <svg width="18" height="18" viewBox="0 0 16 16" className="shrink-0">
                        <polygon
                          points={buildDiamondPoints(8, 8, 6.4)}
                          fill="#f59e0b"
                          stroke="#78350f"
                          strokeWidth="1.2"
                          strokeLinejoin="round"
                        />
                        <text
                          x="8"
                          y="10.8"
                          textAnchor="middle"
                          fontSize="8"
                          fontWeight="800"
                          fill="#1e1b18"
                        >
                          ?
                        </text>
                      </svg>
                      <span>Thoi ? = Điểm rơi Bảo vật</span>
                    </div>
                  </div>
                  <div className="mt-2.5 border-t border-slate-800 pt-2 text-[10px] text-slate-400">
                    • Ô trống (chấm) • Quân/Thành (vòng) • Chấm xanh (đã có lệnh)
                  </div>
                </section>
              </div>
            </div>
          )}

          {activeTab === "REPLAY" && (
            <div role="tabpanel" className="space-y-3">
              {lastRes && lastStats ? (
                <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="font-bold text-amber-200">
                      Tóm tắt vòng gần nhất (Vòng {lastStats.roundNumber})
                    </h3>
                    <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      Mới nhất
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-center">
                      <div className="font-mono text-lg font-extrabold text-rose-300">
                        {lastStats.destroyedCount}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">Tiêu diệt</div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-center">
                      <div className="font-mono text-lg font-extrabold text-amber-300">
                        {lastStats.cityChangesCount}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">Đổi chủ Thành</div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-center">
                      <div className="font-mono text-lg font-extrabold text-emerald-300">
                        {lastStats.revealedRelicsCount}
                        {lastStats.hiddenRelicsCount > 0 ? `+${lastStats.hiddenRelicsCount}?` : ""}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">Bảo vật</div>
                    </div>
                  </div>
                  {lastRelicEvents.length > 0 && (
                    <div className="mt-3 text-[11px] text-amber-200/90">
                      Sự kiện Bảo vật:{" "}
                      {lastRelicEvents.map((e) => (e.relic ? getRelicLabel(e.relic) : "?")).join(", ")}
                    </div>
                  )}
                </section>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 text-center text-slate-400">
                  Chưa có vòng đấu nào được phân xử để xem Replay.
                </div>
              )}

              <button
                type="button"
                disabled={!lastRes}
                onClick={() => {
                  onClose();
                  onOpenReplayBar();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 font-bold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>Mở thanh duyệt Replay các vòng trước</span>
                <kbd className="rounded bg-slate-950/20 px-1.5 py-0.5 font-mono text-[10px]">H</kbd>
              </button>
            </div>
          )}

          {activeTab === "HELP" && (
            <div role="tabpanel" className="space-y-3">
              {/* Sub-tab switch */}
              <div className="flex gap-1.5 border-b border-slate-800 pb-2.5">
                <button
                  type="button"
                  aria-pressed={helpSubTab === "RULES"}
                  onClick={() => onChangeHelpSubTab("RULES")}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    helpSubTab === "RULES"
                      ? "border-amber-400 bg-amber-500/20 text-amber-200"
                      : "border-slate-700 bg-slate-950/70 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  Luật chơi (R)
                </button>
                <button
                  type="button"
                  aria-pressed={helpSubTab === "SHORTCUTS"}
                  onClick={() => onChangeHelpSubTab("SHORTCUTS")}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    helpSubTab === "SHORTCUTS"
                      ? "border-amber-400 bg-amber-500/20 text-amber-200"
                      : "border-slate-700 bg-slate-950/70 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  Bảng phím tắt (?)
                </button>
              </div>

              {helpSubTab === "RULES" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {RULES_TABS.map((tab) => {
                      const selected = tab.id === rulesTab;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setRulesTab(tab.id)}
                          className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                            selected
                              ? "border-amber-500/70 bg-amber-500/15 text-amber-200"
                              : "border-slate-800 bg-slate-950 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                  <ul className="space-y-2">
                    {activeRulesTab.items.map((item) => (
                      <li
                        key={item.title}
                        className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-amber-600/40 bg-amber-500/15 font-mono text-[11px] font-bold text-amber-300">
                          {item.icon}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-amber-100">{item.title}</div>
                          <div className="mt-0.5 text-[11px] leading-relaxed text-slate-300">
                            {item.detail}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="space-y-3">
                  {onRebindKey && (
                    <section className="rounded-xl border border-amber-700/40 bg-slate-950/80 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs font-bold text-amber-200">
                            Tùy chỉnh phím chiến thuật
                          </h3>
                          <p className="text-[10px] text-slate-400">
                            Bấm vào ô phím rồi nhấn phím mới (Esc để hủy). Trùng phím sẽ tự hoán đổi.
                          </p>
                        </div>
                        {onResetKeybinds && (
                          <button
                            type="button"
                            onClick={() => {
                              setRecordingAction(null);
                              setRebindError(null);
                              onResetKeybinds();
                            }}
                            className="shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-800"
                          >
                            Khôi phục mặc định
                          </button>
                        )}
                      </div>
                      {rebindError && (
                        <div className="mb-2 rounded-lg border border-rose-500/50 bg-rose-950/50 px-2.5 py-1 text-[10px] text-rose-200">
                          {rebindError}
                        </div>
                      )}
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {KEYBIND_ACTION_LIST.map(({ action, label }) => {
                          const isRecording = recordingAction === action;
                          return (
                            <div
                              key={action}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5"
                            >
                              <span className="truncate text-[11px] text-slate-200">{label}</span>
                              <button
                                type="button"
                                aria-pressed={isRecording}
                                onClick={() => {
                                  setRebindError(null);
                                  setRecordingAction(isRecording ? null : action);
                                }}
                                className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold transition ${
                                  isRecording
                                    ? "border-amber-400 bg-amber-500 text-slate-950"
                                    : "border-slate-600 bg-slate-800 text-amber-100 hover:border-amber-500/60 hover:bg-slate-700"
                                }`}
                              >
                                {isRecording ? "Nhấn phím..." : formatKeyCodeLabel(keybinds[action])}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  <h3 className="text-xs font-bold text-amber-100">Bảng phím tắt điều khiển</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {SHORTCUT_GROUPS.map((group) => (
                      <section
                        key={group.title}
                        className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 last:sm:col-span-2"
                      >
                        <h4 className="mb-2 font-bold text-amber-300">{group.title}</h4>
                        <ul className="space-y-1.5">
                          {group.rows.map((row) => (
                            <li
                              key={`${group.title}-${row.description}`}
                              className="flex items-center justify-between gap-3 text-[11px]"
                            >
                              <span className="text-slate-300">{row.description}</span>
                              <span className="flex shrink-0 items-center gap-1">
                                {row.keys.map((k) => (
                                  <kbd
                                    key={k}
                                    className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-100"
                                  >
                                    {k}
                                  </kbd>
                                ))}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "MATCH" && (
            <div role="tabpanel" className="space-y-3">
              {isPlayer && isActive ? (
                <>
                  {/* Vote Draw */}
                  <section className="rounded-xl border border-slate-800 bg-slate-950/75 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-bold text-amber-100">Biểu quyết Hòa</h3>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          Hiện có{" "}
                          <strong className="text-amber-300">
                            {matchState.drawVoteStatus.yesVotes}/
                            {matchState.drawVoteStatus.requiredVotes}
                          </strong>{" "}
                          phiếu. Mốc bế tắc <strong>8/12</strong> hạ ngưỡng Hòa xuống 2/3; đủ{" "}
                          <strong>12/12</strong> tự động Hòa.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onVoteDraw(matchState.drawVoteStatus.myVote !== true)}
                        className={`rounded-xl border px-3.5 py-2 font-semibold transition ${
                          matchState.drawVoteStatus.myVote === true
                            ? "border-emerald-500/70 bg-emerald-950/60 text-emerald-200 hover:bg-emerald-900/60"
                            : "border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700"
                        }`}
                      >
                        {matchState.drawVoteStatus.myVote === true
                          ? "Rút phiếu Hòa"
                          : "Đề xuất Hòa"}{" "}
                        ({matchState.drawVoteStatus.yesVotes}/
                        {matchState.drawVoteStatus.requiredVotes})
                      </button>
                    </div>
                  </section>

                  {/* Surrender */}
                  <section className="rounded-xl border border-rose-900/50 bg-rose-950/20 p-4">
                    <h3 className="font-bold text-rose-200">Đầu hàng</h3>
                    <p className="mt-0.5 mb-3 text-[11px] text-rose-100/80">
                      Quân của bạn sẽ bị xóa, Thành chuyển về vô chủ và bạn chuyển sang Khán giả.
                    </p>
                    {!confirmSurrender ? (
                      <button
                        type="button"
                        onClick={() => setConfirmSurrender(true)}
                        className="rounded-xl border border-rose-700/70 bg-rose-950/50 px-4 py-2 font-semibold text-rose-200 hover:bg-rose-900/50"
                      >
                        Đầu hàng
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-500/70 bg-rose-950/70 p-2.5">
                        <span className="flex-1 text-[11px] text-rose-100">
                          Chắc chắn đầu hàng?
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmSurrender(false)}
                          className="rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmSurrender(false);
                            onClose();
                            onSurrender();
                          }}
                          className="rounded-lg bg-rose-600 px-3.5 py-1.5 font-bold text-white hover:bg-rose-500"
                        >
                          Xác nhận
                        </button>
                      </div>
                    )}
                  </section>
                </>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 text-center text-slate-400">
                  {isActive
                    ? "Bạn đang ở chế độ Khán giả nên không thể biểu quyết Hòa hoặc Đầu hàng."
                    : "Trận đấu đã kết thúc."}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
