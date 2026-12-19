import {
  MAP_SIZE_SPECS,
  PRESET_DEFINITIONS,
  type MapSize,
  type MatchConfigPatch,
  type Phase1Duration,
  type Phase2Duration,
  type PresetId,
  type RelicMode,
  type SpawnMode,
  type WinCondition,
} from "@diplomacy-chess/game-core";
import { useState } from "react";
import { MapBoardSvg } from "../../board-renderer/index.js";
import { useAuthStore } from "../stores/auth-store.js";
import { useLobbyStore } from "../stores/lobby-store.js";

export interface RoomDetailViewProps {
  readonly onLeftRoom: () => void;
}

export function RoomDetailView({ onLeftRoom }: RoomDetailViewProps) {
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

  const [copied, setCopied] = useState(false);

  if (!currentRoom) return null;

  const isHost = user?.id === currentRoom.hostUserId;
  const spec = MAP_SIZE_SPECS[currentRoom.config.mapSize];
  const canStart = isHost && currentRoom.members.length >= 2 && currentRoom.status === "OPEN";

  const handleCopyCode = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(currentRoom.roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts
    }
  };

  const patchConfig = (config: MatchConfigPatch): void => {
    void updateRoomConfig({ config });
  };

  const handleRandomSeed = (): void => {
    const nextSeed = Math.floor(100 + Math.random() * 899999);
    void updateRoomConfig({ seed: nextSeed });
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
              className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              {copied ? "Đã copy" : "Copy"}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleLeave()}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Rời phòng
            </button>
            {isHost && (
              <button
                type="button"
                disabled={!canStart || loading}
                onClick={() => void startMatch()}
                className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
              >
                Bắt đầu trận ({currentRoom.members.length}/{currentRoom.config.mapSize})
              </button>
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
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-amber-100">Cấu hình trận đấu</h2>
              {!isHost && (
                <span className="text-[11px] text-slate-400">Chỉ chủ phòng chỉnh sửa</span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="col-span-2 block">
                <span className="mb-1 block text-slate-400">Áp nhanh Preset</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(["STANDARD", "BLITZ", "GRAND_12", "CLASSIC"] as PresetId[]).map((pid) => (
                    <button
                      key={pid}
                      type="button"
                      disabled={!isHost}
                      onClick={() => void updateRoomConfig({ preset: pid })}
                      className="rounded-md border border-slate-700 bg-slate-950 py-1.5 text-[10px] font-semibold text-amber-200 hover:border-amber-500 disabled:opacity-50"
                      title={PRESET_DEFINITIONS[pid].description}
                    >
                      {pid}
                    </button>
                  ))}
                </div>
              </label>

              <label className="block">
                <span className="mb-1 block text-slate-400">Cỡ bản đồ</span>
                <select
                  disabled={!isHost}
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
                <span className="mb-1 block text-slate-400">Seed bản đồ</span>
                <div className="flex gap-1">
                  <input
                    type="number"
                    disabled={!isHost}
                    min={1}
                    value={currentRoom.mapSeed}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isInteger(v) && v >= 1) {
                        void updateRoomConfig({ seed: v });
                      }
                    }}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-slate-100 disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={!isHost}
                    onClick={handleRandomSeed}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2 hover:bg-slate-700 disabled:opacity-50"
                    title="Random Seed"
                  >
                    🎲
                  </button>
                </div>
              </label>

              <label className="block">
                <span className="mb-1 block text-slate-400">Pha 1 (Hành động)</span>
                <select
                  disabled={!isHost}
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
                  <option value="UNLIMITED">Tự do (UNLIMITED)</option>
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-slate-400">Pha 2 (Sinh/Giải tán)</span>
                <select
                  disabled={!isHost}
                  value={currentRoom.config.phase2Duration}
                  onChange={(e) =>
                    patchConfig({ phase2Duration: e.target.value as Phase2Duration })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                >
                  <option value="20S">20 giây</option>
                  <option value="30S">30 giây</option>
                  <option value="45S">45 giây</option>
                  <option value="60S">60 giây</option>
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-slate-400">Điều kiện thắng</span>
                <select
                  disabled={!isHost}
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
                  <option value="MAJORITY_50_PLUS_1">Quá bán ({spec.winMajority})</option>
                  <option value="SIXTY_PERCENT">60% ({spec.winSixtyPercent})</option>
                  <option value="CUSTOM">Tùy chỉnh</option>
                  <option value="ELIMINATION">Loại hết</option>
                </select>
              </label>

              {currentRoom.config.winCondition === "CUSTOM" && (
                <label className="block">
                  <span className="mb-1 block text-slate-400">
                    Mốc thắng (4..{spec.totalSC})
                  </span>
                  <input
                    type="number"
                    disabled={!isHost}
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
                <span className="mb-1 block text-slate-400">Chế độ Bảo vật</span>
                <select
                  disabled={!isHost}
                  value={currentRoom.config.relicMode}
                  onChange={(e) =>
                    patchConfig({ relicMode: e.target.value as RelicMode })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                >
                  <option value="FULL">Đầy đủ (Thành thị + ?)</option>
                  <option value="CITY_ONLY">Chỉ Thành thị</option>
                  <option value="OFF">Tắt (Cổ điển)</option>
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-slate-400">Sinh quân</span>
                <select
                  disabled={!isHost}
                  value={currentRoom.config.spawnMode}
                  onChange={(e) =>
                    patchConfig({ spawnMode: e.target.value as SpawnMode })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50"
                >
                  <option value="HOME_CITIES_ONLY">3 Thành thị quê nhà</option>
                  <option value="ALL_EMPTY_CITIES">Mọi Thành thị trống</option>
                </select>
              </label>

              <label className="col-span-2 flex items-center gap-2 pt-1 text-slate-300">
                <input
                  type="checkbox"
                  disabled={!isHost}
                  checked={currentRoom.config.anonymous}
                  onChange={(e) => patchConfig({ anonymous: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
                <span>Chế độ Ẩn danh (chỉ lộ tên thật sau khi trận kết thúc)</span>
              </label>
            </div>
          </div>
        </div>

        {/* Right: Map preview */}
        <div className="flex flex-col lg:col-span-7">
          <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
            <span>Xem trước bản đồ (Engine v2.5.0 • Seed {currentRoom.mapSeed})</span>
            {previewLoading && <span className="text-amber-300">Đang sinh bản đồ...</span>}
          </div>
          <div className="h-[540px] flex-1">
            {previewSnapshot ? (
              <MapBoardSvg mapSnapshot={previewSnapshot} mode="preview" />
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
    </div>
  );
}
