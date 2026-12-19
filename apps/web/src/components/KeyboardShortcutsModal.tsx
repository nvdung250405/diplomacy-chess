import { useEffect } from "react";

export interface KeyboardShortcutsModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

interface ShortcutRow {
  readonly keys: readonly string[];
  readonly description: string;
}

interface ShortcutGroup {
  readonly title: string;
  readonly rows: readonly ShortcutRow[];
}

const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: "Bản đồ",
    rows: [
      { keys: ["W", "A", "S", "D"], description: "Di chuyển khung nhìn bản đồ" },
      { keys: ["+", "−"], description: "Phóng to / Thu nhỏ bản đồ" },
      { keys: ["0", "F"], description: "Vừa khung (đặt lại góc nhìn)" },
      { keys: ["L"], description: "Bật / tắt chú giải màu bản đồ" },
      { keys: ["Shift + Click"], description: "Chèn [Tên Tỉnh] vào khung chat đang mở" },
    ],
  },
  {
    title: "Chọn quân & Ra lệnh",
    rows: [
      { keys: ["Tab", "Shift + Tab"], description: "Chuyển quân (ưu tiên quân chưa có lệnh)" },
      { keys: ["1", "Q"], description: "Chọn hành động Tiến công" },
      { keys: ["2", "E"], description: "Chọn hành động Phòng thủ" },
      { keys: ["3", "4", "5"], description: "Bật / tắt Ngựa Sắt, Nỏ Thần, Ấn Cổ Loa" },
      { keys: ["← ↑ ↓ →", "[ / ]"], description: "Xoay vòng mục tiêu hợp lệ" },
      { keys: ["Enter"], description: "Chốt lệnh vào mục tiêu đang nhắm" },
      { keys: ["Del", "Backspace"], description: "Xóa lệnh nháp của quân đang chọn" },
      { keys: ["Double-click"], description: "Gán nhanh Tự thủ cho quân ta" },
      { keys: ["Right-click"], description: "Xóa lệnh quân ta / hủy chọn quân" },
    ],
  },
  {
    title: "Vòng đấu & Giao diện",
    rows: [
      { keys: ["Space", "Ctrl + Enter"], description: "Khóa / Mở khóa lệnh vòng hiện tại" },
      { keys: ["O"], description: "Mở / đóng bảng Chiến thuật & Sứ quân" },
      { keys: ["V"], description: "Bật / tắt lớp kết quả vòng trước" },
      { keys: ["H"], description: "Bật / tắt Replay các vòng trước" },
      { keys: ["Enter"], description: "Mở Chat Tổng (khi không chọn quân)" },
      { keys: ["?"], description: "Mở / đóng bảng phím tắt này" },
      { keys: ["Esc"], description: "Đóng bảng nổi / hủy chọn quân theo thứ tự" },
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
