import {
  PRESET_DEFINITIONS,
  type MapSize,
  type PresetId,
} from "@diplomacy-chess/game-core";
import { useEffect, useState, type FormEvent } from "react";
import { RulesModal } from "../../../components/RulesModal.js";
import { useAuthStore } from "../stores/auth-store.js";
import { useLobbyStore } from "../stores/lobby-store.js";
import { MatchHistoryPanel } from "./MatchHistoryPanel.js";

const PRESET_IDS: readonly PresetId[] = ["STANDARD", "BLITZ", "GRAND_12", "CLASSIC"];

export interface LobbyViewProps {
  readonly onOpenUpgradeModal: () => void;
  readonly onEnterRoom: (roomCode: string) => void;
  readonly onResumeMatch?: (matchId: string) => void;
  readonly onOpenReplay?: (matchId: string) => void;
}

export function LobbyView({
  onOpenUpgradeModal,
  onEnterRoom,
  onResumeMatch,
  onOpenReplay,
}: LobbyViewProps) {
  const { user, logout } = useAuthStore();
  const {
    presets,
    rooms,
    nextPageToken,
    filterMapSize,
    loading,
    loadPresets,
    loadRooms,
    createQuickPresetRoom,
    joinRoom,
  } = useLobbyStore();

  const [joinCode, setJoinCode] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    void loadPresets();
    void loadRooms({ reset: true });
  }, [loadPresets, loadRooms]);

  const handleJoinByCode = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) return;
    const joined = await joinRoom(cleaned);
    if (joined) {
      onEnterRoom(joined.roomCode);
    }
  };

  const handleCreatePreset = async (presetId: PresetId): Promise<void> => {
    const created = await createQuickPresetRoom(presetId);
    if (created) {
      onEnterRoom(created.roomCode);
    }
  };

  const handleJoinListedRoom = async (roomCode: string): Promise<void> => {
    const joined = await joinRoom(roomCode);
    if (joined) {
      onEnterRoom(joined.roomCode);
    }
  };

  const presetList =
    presets.length > 0 ? presets : PRESET_IDS.map((id) => PRESET_DEFINITIONS[id]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-amber-900/40 bg-slate-900/90 px-6 py-3">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div>
            <div className="text-[10px] font-semibold tracking-[0.2em] text-amber-400 uppercase">
              Đại Việt Cổ Đồ
            </div>
            <h1 className="text-lg font-bold text-amber-50">Sảnh chờ Loạn 12 Sứ Quân</h1>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 font-medium text-amber-200 hover:bg-slate-700"
            >
              Luật chơi
            </button>
            <span className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-slate-200">
              {user?.username} {user?.isGuest ? "(Guest)" : ""}
            </span>
            {user?.isGuest && (
              <button
                type="button"
                onClick={onOpenUpgradeModal}
                className="rounded-lg border border-amber-500/60 bg-amber-500/15 px-3 py-1.5 font-medium text-amber-200 hover:bg-amber-500/25"
              >
                Nâng cấp tài khoản
              </button>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800"
            >
              Đăng xuất
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-6 p-6 lg:grid-cols-12">
        {/* Left: Public rooms & quick join */}
        <section className="lg:col-span-7">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-amber-100">Phòng công khai đang mở</h2>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {([null, 5, 7, 12] as (MapSize | null)[]).map((size) => (
                  <button
                    key={String(size)}
                    type="button"
                    aria-pressed={filterMapSize === size}
                    onClick={() => void loadRooms({ reset: true, mapSize: size })}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      filterMapSize === size
                        ? "bg-amber-500 text-slate-950"
                        : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {size === null ? "Tất cả" : `${size} sứ quân`}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Làm mới danh sách phòng"
                  title="Làm mới danh sách phòng"
                  onClick={() => void loadRooms({ reset: true })}
                  className="ml-1 flex min-h-8 min-w-8 items-center justify-center rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 max-lg:min-h-10 max-lg:min-w-10"
                >
                  ↻
                </button>
              </div>
            </div>

            <form onSubmit={handleJoinByCode} className="mb-4 flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Nhập mã phòng (VD: AB12CD)"
                maxLength={12}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-amber-100 uppercase placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
              />
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-amber-200 border border-amber-600/40 hover:bg-slate-700 disabled:opacity-50"
              >
                Vào phòng
              </button>
            </form>

            {rooms.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
                {loading ? "Đang tải danh sách phòng..." : "Chưa có phòng công khai nào. Hãy tạo phòng mới ở bên phải."}
              </div>
            ) : (
              <div className="space-y-2">
                {rooms.map((room) => (
                  <div
                    key={room.roomCode}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-amber-300">
                          {room.roomCode}
                        </span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                          Map {room.mapSize}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        Chủ phòng: {room.hostUsername} • {room.memberCount}/{room.maxPlayers} người
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleJoinListedRoom(room.roomCode)}
                      className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      Tham gia
                    </button>
                  </div>
                ))}
              </div>
            )}

            {nextPageToken && (
              <div className="mt-4 text-center">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadRooms({ reset: false })}
                  className="rounded-lg border border-slate-700 px-4 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                >
                  Tải thêm
                </button>
              </div>
            )}
          </div>

          {onResumeMatch && onOpenReplay && (
            <MatchHistoryPanel
              onResumeMatch={onResumeMatch}
              onOpenReplay={onOpenReplay}
            />
          )}
        </section>

        {/* Right: Create room with 4 Presets */}
        <section className="lg:col-span-5">
          <div className="rounded-2xl border border-amber-800/40 bg-slate-900/70 p-5">
            <h2 className="mb-1 text-base font-bold text-amber-100">Tạo phòng mới theo Preset</h2>
            <p className="mb-4 text-xs text-slate-400">
              Chọn nhanh 1 bộ luật (tùy chỉnh thêm được trong phòng).
            </p>
            <div className="space-y-3">
              {presetList.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={loading}
                  onClick={() => void handleCreatePreset(preset.id)}
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 p-4 text-left transition hover:border-amber-500/70 hover:bg-slate-800/80 disabled:opacity-50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-200">{preset.name}</span>
                    <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                      {preset.id}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {preset.description}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </section>
      </main>

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </div>
  );
}
