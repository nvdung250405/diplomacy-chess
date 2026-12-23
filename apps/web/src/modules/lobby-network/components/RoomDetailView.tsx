import {
  MAP_SIZE_SPECS,
  PRESET_DEFINITIONS,
  type ArmyMode,
  type MapSize,
  type MatchConfig,
  type MatchConfigPatch,
  type Phase1Duration,
  type PresetId,
  type RelicMode,
  type SpawnMode,
  type WinCondition,
} from "@diplomacy-chess/game-core";
import { useEffect, useId, useRef, useState } from "react";
import { RulesModal } from "../../../components/RulesModal.js";
import { MapBoardSvg } from "../../board-renderer/index.js";
import { useAuthStore } from "../stores/auth-store.js";
import { useLobbyStore } from "../stores/lobby-store.js";

export interface RoomDetailViewProps {
  readonly onLeftRoom: () => void;
  readonly onResumeMatch?: (matchId: string) => void;
}

export const SEED_DEBOUNCE_MS = 400;

/**
 * Validates raw seed input text and returns the numeric seed to commit
 * only when it is a positive integer different from the current room seed.
 */
export function resolveSeedUpdate(raw: string, currentSeed: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value === currentSeed) {
    return null;
  }
  return value;
}

const PRESET_SHORT_LABELS: Readonly<Record<PresetId, string>> = {
  STANDARD: "Chuẩn",
  BLITZ: "Đánh nhanh",
  GRAND_12: "Đại chiến 12",
  CLASSIC: "Cổ điển",
};

const PRESET_IDS: readonly PresetId[] = ["STANDARD", "BLITZ", "GRAND_12", "CLASSIC"];

function findMatchingPreset(config: MatchConfig): PresetId | null {
  const keys = Object.keys(PRESET_DEFINITIONS.STANDARD.config) as (keyof MatchConfig)[];
  for (const pid of PRESET_IDS) {
    const presetCfg = PRESET_DEFINITIONS[pid].config;
    if (keys.every((k) => config[k] === presetCfg[k])) {
      return pid;
    }
  }
  return null;
}

function copyTextFallback(text: string): boolean {
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function RoomDetailView({ onLeftRoom, onResumeMatch }: RoomDetailViewProps) {
  const { user } = useAuthStore();
  const {
    currentRoom,
    previewSnapshot,
    previewLoading,
    previewError,
    loading,
    updateRoomConfig,
    loadPreview,
    leaveRoom,
    startMatch,
  } = useLobbyStore();

  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const [rulesOpen, setRulesOpen] = useState(false);
  const armyModeSelectId = useId();
  const eliteCapSelectId = useId();
  const [seedInput, setSeedInput] = useState(() => (currentRoom ? String(currentRoom.mapSeed) : ""));
  const seedTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const currentSeed = currentRoom?.mapSeed ?? null;
  const currentRoomCode = currentRoom?.roomCode ?? null;

  // Keep dynamic document.title synced with current room code
  useEffect(() => {
    if (!currentRoomCode) return;
    document.title = `Phòng ${currentRoomCode} — Đại Việt Cổ Đồ`;
  }, [currentRoomCode]);

  // Keep local seed input synced when room seed updates from server/random button
  useEffect(() => {
    if (currentSeed === null) return;
    if (seedTimerRef.current !== null) {
      window.clearTimeout(seedTimerRef.current);
      seedTimerRef.current = null;
    }
    setSeedInput(String(currentSeed));
  }, [currentSeed]);

  // Clear pending timers on unmount
  useEffect(() => {
    return () => {
      if (seedTimerRef.current !== null) {
        window.clearTimeout(seedTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!currentRoom) return null;

  const isHost = user?.id === currentRoom.hostUserId;
  const canEditConfig = isHost && currentRoom.status === "OPEN";
  const spec = MAP_SIZE_SPECS[currentRoom.config.mapSize];
  const canStart = canEditConfig && currentRoom.members.length >= 2;

  const clearSeedTimer = (): void => {
    if (seedTimerRef.current !== null) {
      window.clearTimeout(seedTimerRef.current);
      seedTimerRef.current = null;
    }
  };

  const commitSeed = async (raw: string): Promise<void> => {
    clearSeedTimer();
    const nextSeed = resolveSeedUpdate(raw, currentRoom.mapSeed);
    if (nextSeed !== null) {
      const ok = await updateRoomConfig({ seed: nextSeed });
      if (!ok) {
        setSeedInput(String(currentRoom.mapSeed));
      }
    }
  };

  const scheduleSeedCommit = (raw: string): void => {
    clearSeedTimer();
    if (resolveSeedUpdate(raw, currentRoom.mapSeed) === null) return;
    seedTimerRef.current = window.setTimeout(() => {
      seedTimerRef.current = null;
      void commitSeed(raw);
    }, SEED_DEBOUNCE_MS);
  };

  const showCopyFeedback = (status: "copied" | "error"): void => {
    setCopyStatus(status);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyStatus("idle");
      copyTimerRef.current = null;
    }, 1800);
  };

  const handleCopyCode = async (): Promise<void> => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(currentRoom.roomCode);
        showCopyFeedback("copied");
        return;
      }
    } catch {
      // Fallback below for non-HTTPS contexts
    }
    showCopyFeedback(copyTextFallback(currentRoom.roomCode) ? "copied" : "error");
  };

  const patchConfig = (config: MatchConfigPatch): void => {
    void updateRoomConfig({ config });
  };

  const handleRandomSeed = async (): Promise<void> => {
    clearSeedTimer();
    const previousSeed = currentRoom.mapSeed;
    const nextSeed = Math.floor(100 + Math.random() * 899999);
    setSeedInput(String(nextSeed));
    const ok = await updateRoomConfig({ seed: nextSeed });
    if (!ok) {
      setSeedInput(String(previousSeed));
    }
  };

  const handleLeave = async (): Promise<void> => {
    await leaveRoom();
    onLeftRoom();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-amber-900/40 bg-slate-900/90 px-6 py-3">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400">Mã phòng:</span>
            <span className="rounded-lg border border-amber-600/50 bg-amber-950/40 px-3 py-1 font-mono text-base font-bold tracking-widest text-amber-300">
              {currentRoom.roomCode}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className={`rounded-md border px-2.5 py-1 text-xs transition ${
                copyStatus === "error"
                  ? "border-rose-500/60 bg-rose-950/50 text-rose-200"
                  : copyStatus === "copied"
                    ? "border-emerald-500/60 bg-emerald-950/50 text-emerald-200"
                    : "border-slate-700 text-slate-200 hover:bg-slate-800"
              }`}
            >
              {copyStatus === "copied"
                ? "Đã sao chép"
                : copyStatus === "error"
                  ? "Không thể tự sao chép"
                  : "Sao chép"}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-slate-700"
            >
              Luật chơi
            </button>
            <button
              type="button"
              onClick={() => void handleLeave()}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Rời phòng
            </button>
            {currentRoom.status === "IN_GAME" && currentRoom.matchId && onResumeMatch ? (
              <button
                type="button"
                onClick={() => onResumeMatch(currentRoom.matchId!)}
                className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Vào lại trận
              </button>
            ) : (
              isHost && (
                <button
                  type="button"
                  disabled={!canStart || loading}
                  onClick={() => void startMatch()}
                  className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
                >
                  Bắt đầu trận ({currentRoom.members.length}/{currentRoom.config.mapSize})
                </button>
              )
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-5 p-5 lg:grid-cols-12">
        {/* Left: Members & Config */}
        <div className="space-y-4 lg:col-span-5">
          {currentRoom.warningLowPlayers && (
            <div className="rounded-xl border border-amber-500/50 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-200">
              ⚠ Số người hiện tại ({currentRoom.members.length}) ít hơn mức khuyến nghị (
              {spec.recommendedPlayersMin}–{spec.recommendedPlayersMax}) cho bản đồ cỡ{" "}
              {currentRoom.config.mapSize}. Slot trống sẽ thành Thành thị vô chủ.
            </div>
          )}

          {/* Members */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
            <h2 className="mb-3 text-sm font-bold text-amber-100">
              Thành viên ({currentRoom.members.length}/{currentRoom.config.mapSize})
            </h2>
            <div className="space-y-2">
              {currentRoom.members.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-100">{m.username}</span>
                    {m.isGuest && (
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                        Guest
                      </span>
                    )}
                  </div>
                  {m.isHost && (
                    <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                      Chủ phòng
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* MatchConfig form */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-amber-100">Cấu hình trận đấu</h2>
              {currentRoom.status !== "OPEN" ? (
                <span className="text-[11px] text-amber-300">
                  Trận đấu đã bắt đầu — không thể chỉnh cấu hình
                </span>
              ) : (
                !isHost && (
                  <span className="text-[11px] text-slate-400">Chỉ chủ phòng chỉnh sửa</span>
                )
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2" role="group" aria-label="Áp nhanh Preset">
                <span className="mb-1 block text-slate-400">Áp nhanh Preset</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {PRESET_IDS.map((pid) => {
                    const isActive = findMatchingPreset(currentRoom.config) === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        data-preset={pid}
                        aria-pressed={isActive}
                        disabled={!canEditConfig}
                        onClick={(ev) => {
                          ev.currentTarget.blur();
                          void updateRoomConfig({ preset: pid });
                        }}
                        className={`rounded-md border px-1 py-1.5 text-[10px] font-semibold transition disabled:opacity-50 ${
                          isActive
                            ? "border-amber-400 bg-amber-500/20 text-amber-100"
                            : "border-slate-700 bg-slate-950 text-amber-200 hover:border-slate-500 hover:bg-slate-900"
                        }`}
                        title={PRESET_DEFINITIONS[pid].description}
                      >
                        {PRESET_SHORT_LABELS[pid]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block">
                <span className="mb-1 block text-slate-400">Cỡ bản đồ</span>
                <select
                  disabled={!canEditConfig}
                  value={currentRoom.config.mapSize}
                  onChange={(e) =>
                    patchConfig({ mapSize: Number(e.target.value) as MapSize })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                >
                  <option value={5}>Nhỏ (5 · 55 tỉnh)</option>
                  <option value={7}>Vừa (7 · 75 tỉnh)</option>
                  <option value={12}>Đầy đủ (12 · 125 tỉnh)</option>
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-slate-400">Mã bản đồ</span>
                <div className="flex gap-1">
                  <input
                    type="number"
                    disabled={!canEditConfig}
                    min={1}
                    value={seedInput}
                    onChange={(e) => {
                      const nextRaw = e.target.value;
                      setSeedInput(nextRaw);
                      scheduleSeedCommit(nextRaw);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void commitSeed(seedInput);
                      }
                    }}
                    onBlur={() => {
                      void commitSeed(seedInput);
                      if (resolveSeedUpdate(seedInput, currentRoom.mapSeed) === null) {
                        setSeedInput(String(currentRoom.mapSeed));
                      }
                    }}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-slate-100 disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={!canEditConfig}
                    onClick={() => void handleRandomSeed()}
                    aria-label="Tạo ngẫu nhiên mã bản đồ"
                    className="flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 max-lg:min-h-10 max-lg:min-w-10"
                    title="Tạo ngẫu nhiên mã bản đồ"
                  >
                    🎲
                  </button>
                </div>
              </label>

              <label className="block">
                <span className="mb-1 block text-slate-400">Pha 1 (Lập lệnh)</span>
                <select
                  disabled={!canEditConfig}
                  value={currentRoom.config.phase1Duration}
                  onChange={(e) =>
                    patchConfig({ phase1Duration: e.target.value as Phase1Duration })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                >
                  <option value="90S">90 giây</option>
                  <option value="3M">3 phút</option>
                  <option value="5M">5 phút</option>
                  <option value="10M">10 phút</option>
                  <option value="15M">15 phút</option>
                  <option value="UNLIMITED">Không giới hạn</option>
                </select>
              </label>

              <div className="block">
                <label htmlFor={armyModeSelectId} className="mb-1 block text-slate-400">
                  Chế độ quân số
                </label>
                <select
                  id={armyModeSelectId}
                  disabled={!canEditConfig}
                  value={currentRoom.config.armyMode}
                  onChange={(e) =>
                    patchConfig({ armyMode: e.target.value as ArmyMode })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                >
                  <option value="CLASSIC_CITY_LINKED">Theo số Thành (Chuẩn)</option>
                  <option value="ELITE_CAP">Tinh binh (Giới hạn quân)</option>
                </select>
              </div>

              {currentRoom.config.armyMode === "ELITE_CAP" && (
                <div className="col-span-2 block">
                  <label htmlFor={eliteCapSelectId} className="mb-1 block text-slate-400">
                    Giới hạn quân
                  </label>
                  <select
                    id={eliteCapSelectId}
                    disabled={!canEditConfig}
                    value={currentRoom.config.eliteUnitCap}
                    onChange={(e) =>
                      patchConfig({
                        eliteUnitCap: Number(e.target.value) as 3 | 4 | 5,
                      })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                  >
                    <option value={3}>3 quân</option>
                    <option value={4}>4 quân</option>
                    <option value={5}>5 quân</option>
                  </select>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Hồi sinh tối đa 1 quân/vòng tại Thành trống (đứng giữ thành 1 vòng). Thành vẫn là
                    mốc thắng.
                  </p>
                </div>
              )}

              <div
                className={
                  currentRoom.config.winCondition === "CUSTOM" ? "block" : "col-span-2 block"
                }
              >
                <label className="block">
                  <span className="mb-1 block text-slate-400">Điều kiện thắng</span>
                  <select
                    disabled={!canEditConfig}
                    value={currentRoom.config.winCondition}
                    onChange={(e) => {
                      const next = e.target.value as WinCondition;
                      patchConfig({
                        winCondition: next,
                        customWinThreshold: next === "CUSTOM" ? spec.winMajority : null,
                      });
                    }}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                  >
                    <option value="MAJORITY_50_PLUS_1">
                      Chiếm {spec.winMajority}/{spec.totalSC} Thành (Quá bán)
                    </option>
                    <option value="SIXTY_PERCENT">
                      Chiếm {spec.winSixtyPercent}/{spec.totalSC} Thành (60%)
                    </option>
                    <option value="CUSTOM">Tùy chỉnh số Thành</option>
                    <option value="ELIMINATION">Loại hết đối thủ</option>
                  </select>
                </label>
                <p className="mt-1 text-[10px] text-slate-400">
                  Thành = ô có ■ (Thành thị) hoặc ★ (Thủ đô).
                </p>
              </div>

              {currentRoom.config.winCondition === "CUSTOM" && (
                <label className="block">
                  <span className="mb-1 block text-slate-400">
                    Mốc thắng (4–{spec.totalSC} Thành)
                  </span>
                  <input
                    type="number"
                    disabled={!canEditConfig}
                    min={4}
                    max={spec.totalSC}
                    value={currentRoom.config.customWinThreshold ?? spec.winMajority}
                    onChange={(e) =>
                      patchConfig({ customWinThreshold: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-slate-100 disabled:opacity-50"
                  />
                </label>
              )}

              <label className="block">
                <span className="mb-1 block text-slate-400">Bảo vật</span>
                <select
                  disabled={!canEditConfig}
                  value={currentRoom.config.relicMode}
                  onChange={(e) =>
                    patchConfig({ relicMode: e.target.value as RelicMode })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                >
                  <option value="FULL">Đầy đủ (Thành + ?)</option>
                  <option value="CITY_ONLY">Chỉ Thành thị</option>
                  <option value="OFF">Tắt (Cổ điển)</option>
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-slate-400">Sinh quân</span>
                <select
                  disabled={!canEditConfig}
                  value={currentRoom.config.spawnMode}
                  onChange={(e) =>
                    patchConfig({ spawnMode: e.target.value as SpawnMode })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                >
                  <option value="HOME_CITIES_ONLY">3 Thành quê nhà</option>
                  <option value="ALL_EMPTY_CITIES">Mọi Thành trống</option>
                </select>
              </label>

              <label className="col-span-2 flex items-center gap-2 pt-1 text-slate-300">
                <input
                  type="checkbox"
                  disabled={!canEditConfig}
                  checked={currentRoom.config.anonymous}
                  onChange={(e) => patchConfig({ anonymous: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
                <span>Chế độ Ẩn danh (lộ tên sau trận)</span>
              </label>
            </div>
          </div>
        </div>

        {/* Right: Map preview */}
        <div className="flex flex-col lg:col-span-7">
          <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
            <span>Xem trước bản đồ • Mã bản đồ #{currentRoom.mapSeed}</span>
            {previewLoading && <span className="text-amber-300">Đang sinh bản đồ mới...</span>}
          </div>
          <div className="relative h-[540px] flex-1">
            {previewSnapshot ? (
              <>
                <MapBoardSvg mapSnapshot={previewSnapshot} mode="preview" />
                {previewLoading && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-slate-950/45 backdrop-blur-[1px]"
                  >
                    <div className="rounded-xl border border-amber-500/50 bg-slate-900/90 px-4 py-2 text-xs font-semibold text-amber-200 shadow-xl">
                      Đang sinh bản đồ mới...
                    </div>
                  </div>
                )}
              </>
            ) : !previewLoading && previewError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 rounded-xl border border-rose-500/40 bg-slate-900/70 px-6 text-center text-sm text-rose-200">
                <p>Không thể tải bản xem trước bản đồ.</p>
                <p className="max-w-md text-xs text-slate-400">{previewError}</p>
                <button
                  type="button"
                  onClick={() => void loadPreview(currentRoom.config.mapSize, currentRoom.mapSeed)}
                  className="rounded-lg border border-amber-500/60 bg-amber-500/20 px-4 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
                >
                  Thử lại
                </button>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center rounded-xl border border-slate-800 bg-slate-900/60 text-sm text-slate-400">
                Đang tải bản xem trước...
              </div>
            )}
          </div>
        </div>
      </main>

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </div>
  );
}
