import { useEffect } from "react";

export interface KeyboardShortcutsModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export interface ShortcutRow {
  readonly keys: readonly string[];
  readonly description: string;
}

export interface ShortcutGroup {
  readonly title: string;
  readonly rows: readonly ShortcutRow[];
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: "Bản đồ",
    rows: [
      { keys: ["W A S D", "← ↑ ↓ →"], description: "Di chuyển khung nhìn" },
      { keys: ["+", "−"], description: "Phóng to / Thu nhỏ" },
      { keys: ["0", "F"], description: "Vừa khung bản đồ" },
      { keys: ["N"], description: "Bật / tắt tên tỉnh" },
      { keys: ["L"], description: "Mở Hiển thị / Chú giải màu" },
      { keys: ["Shift + Click"], description: "Chèn [Tên Tỉnh] vào chat" },
    ],
  },
  {
    title: "Chọn quân & Ra lệnh",
    rows: [
      { keys: ["Tab", "Shift + Tab"], description: "Chọn quân / xoay mục tiêu" },
      { keys: ["1", "Q"], description: "Tiến công" },
      { keys: ["2", "E"], description: "Phòng thủ" },
      { keys: ["3", "4", "5"], description: "Bật / tắt Bảo vật" },
      { keys: ["Enter"], description: "Chốt lệnh vào mục tiêu" },
      { keys: ["Del", "Backspace"], description: "Xóa lệnh quân đang chọn" },
      { keys: ["Double-click"], description: "Gán nhanh Tự thủ" },
      { keys: ["Right-click"], description: "Xóa lệnh / hủy chọn" },
    ],
  },
  {
    title: "Vòng đấu & Giao diện",
    rows: [
      { keys: ["Space", "Ctrl + Enter"], description: "Khóa / Mở khóa lệnh" },
      { keys: ["O"], description: "Ẩn / hiện Tactical Rail" },
      { keys: ["M"], description: "Mở / đóng Cài đặt trận đấu (⚙)" },
      { keys: ["V"], description: "Bật / tắt kết quả vòng trước" },
      { keys: ["H"], description: "Bật / tắt thanh Replay" },
      { keys: ["R"], description: "Mở Cài đặt → Luật chơi" },
      { keys: ["Enter"], description: "Mở Chat Tổng (khi rảnh)" },
      { keys: ["?"], description: "Mở Cài đặt → Phím tắt" },
      { keys: ["Esc"], description: "Đóng hộp thoại / hủy chọn" },
    ],
  },
];

export function KeyboardShortcutsModal({ open, onClose }: KeyboardShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="keyboard-shortcuts-title"
        className="w-full max-w-2xl rounded-2xl border border-amber-600/50 bg-slate-900/95 p-5 text-xs text-slate-100 shadow-2xl"
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 id="keyboard-shortcuts-title" className="text-base font-bold text-amber-200">
              Bảng phím tắt điều khiển
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Phím tắt tự vô hiệu khi đang gõ trong ô nhập hoặc khi hộp thoại khác đang mở.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng phím tắt"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        <div className="grid max-h-[65vh] gap-4 overflow-y-auto pr-1 sm:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => (
            <section
              key={group.title}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 last:sm:col-span-2"
            >
              <h3 className="mb-2 font-bold text-amber-300">{group.title}</h3>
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
    </div>
  );
}
