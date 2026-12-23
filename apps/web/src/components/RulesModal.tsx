import { useEffect, useState } from "react";

export interface RulesModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export type RulesTabId = "TARGET" | "PHASES" | "COMBAT" | "RELICS" | "DIPLOMACY";

export interface RulesTab {
  readonly id: RulesTabId;
  readonly label: string;
  readonly items: readonly { readonly icon: string; readonly title: string; readonly detail: string }[];
}

export const RULES_TABS: readonly RulesTab[] = [
  {
    id: "TARGET",
    label: "Mục tiêu",
    items: [
      {
        icon: "■",
        title: "Chiếm đủ mốc Thành",
        detail: "Thành gồm ô ■ (Thành thị) và ★ (Thủ đô). Đạt mốc thắng của phòng là vô địch.",
      },
      {
        icon: "★",
        title: "Sống sót cuối cùng",
        detail: "Hạ hết sứ quân đối thủ (hoặc giữ lợi thế cao nhất khi hết giới hạn vòng).",
      },
      {
        icon: "⚖",
        title: "Bế tắc & Hòa",
        detail: "8 vòng không đổi chủ Thành: mở Hòa 2/3. Đủ 12 vòng: tự động Hòa.",
      },
    ],
  },
  {
    id: "PHASES",
    label: "Nhịp vòng",
    items: [
      {
        icon: "1",
        title: "Pha 1 gộp (Lập lệnh + Sinh/Giải tán)",
        detail:
          "Ra lệnh đồng thời cho mọi quân (không ra lệnh = 0 Công / 0 Thủ) và chọn ô sinh hoặc quân giải tán ngay trong cùng một vòng. Hết giờ hoặc đủ khóa lệnh sẽ tự bù ô thiếu và phân xử.",
      },
      {
        icon: "+",
        title: "Sinh quân giữ thành",
        detail:
          "Quân mới sinh tại Thành trống hợp lệ tự nhận lệnh Tự thủ (1 Thủ) để đứng giữ thành 1 vòng ngay lúc phân xử.",
      },
      {
        icon: "★",
        title: "Tinh binh (ELITE_CAP)",
        detail:
          "Giới hạn 3–5 quân tùy cấu hình, hồi sinh tối đa 1 quân/vòng tại Thành trống và không phải giải tán. Thành vẫn là mốc thắng.",
      },
    ],
  },
  {
    id: "COMBAT",
    label: "Giao tranh",
    items: [
      {
        icon: "⚔",
        title: "Tách Công / Thủ theo lệnh",
        detail:
          "Quân không ra lệnh (IDLE) có 0 Công / 0 Thủ. Tiến công (+1 Công, 0 Thủ tại ô xuất phát — hở sườn nếu bị đánh úp). Phòng thủ (+1 Thủ, +2 với Ấn Cổ Loa, 0 Công).",
      },
      {
        icon: "🛡",
        title: "Công vs Thủ",
        detail:
          "Công > Thủ tiêu diệt quân đứng thủ và chiếm ô. Công ≤ Thủ bật về (không phản sát).",
      },
      {
        icon: "💥",
        title: "Công = Công & nhiều phe cùng đánh",
        detail:
          "Hòa Công (đối đầu cạnh, ô trống hoặc ô có quân) triệt tiêu quân tiên phong (#1) dạng Cận chiến/Đột kích của tất cả các phe đồng hạng (quân đứng thủ vẫn sống). Có phe Công lớn nhất thì triệt tiêu tiên phong các phe Công thua; Nỏ Thần đứng xa đổi Bảo vật không mất quân.",
      },
      {
        icon: "★",
        title: "Thủ đô (+1 thủ)",
        detail: "Nội tại Thủ đô còn thuộc chủ gốc được cộng sẵn +1 sức phòng thủ.",
      },
      {
        icon: "⚡",
        title: "Cắt hỗ trợ",
        detail: "Quân đang hỗ trợ bị địch đánh trúng sẽ bị cắt lệnh hỗ trợ.",
      },
      {
        icon: "#1",
        title: "Ưu tiên cùng phe (#1, #2)",
        detail: "Nhiều quân cùng phe đánh 1 ô sẽ ưu tiên quân có thứ tự #1 tiến vào trước.",
      },
    ],
  },
  {
    id: "RELICS",
    label: "Bảo vật",
    items: [
      {
        icon: "M",
        title: "Ngựa Sắt",
        detail: "Nhảy đúng 2 ô đất liền (ô đệm phải trống hoặc có quân ta).",
      },
      {
        icon: "N",
        title: "Nỏ Thần",
        detail: "Bắn xa 2 ô qua sông/cầu (chỉ Tiến công, quân đứng yên tại chỗ).",
      },
      {
        icon: "A",
        title: "Ấn Cổ Loa",
        detail: "Cộng +1 thủ (chỉ dùng cho Phòng thủ / Hỗ trợ thủ).",
      },
      {
        icon: "?",
        title: "Điểm rơi Bảo vật",
        detail: "Chiếm Thành có bảo vật hoặc đi vào ô hình thoi ? để nhặt.",
      },
    ],
  },
  {
    id: "DIPLOMACY",
    label: "Ngoại giao",
    items: [
      {
        icon: "💬",
        title: "Chat Tổng (Enter)",
        detail: "Nhắn toàn bản đồ. Phím Shift + Click tỉnh để chèn [Tên Tỉnh].",
      },
      {
        icon: "🔒",
        title: "Mật đàm (1-1 / 3 nước)",
        detail: "Mở kênh riêng qua nút Mật đàm góc dưới-phải để bàn mưu bí mật.",
      },
      {
        icon: "👁",
        title: "Khán giả & Replay",
        detail: "Người bị loại chuyển sang kênh Khán giả. Xem lại toàn bộ trận ở Full Replay.",
      },
    ],
  },
];

export function RulesModal({ open, onClose }: RulesModalProps) {
  const [activeTab, setActiveTab] = useState<RulesTabId>("TARGET");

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

  const currentTab = RULES_TABS.find((t) => t.id === activeTab) ?? RULES_TABS[0]!;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-modal-title"
        className="w-full max-w-xl rounded-2xl border border-amber-600/50 bg-slate-900/95 p-5 text-xs text-slate-100 shadow-2xl"
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 id="rules-modal-title" className="text-base font-bold text-amber-200">
              Luật chơi (tóm tắt)
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Nhấn <kbd className="font-mono text-amber-200">Esc</kbd> để đóng.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng luật chơi"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        {/* 5 Tabs */}
        <div
          role="tablist"
          aria-label="Các mục luật chơi"
          className="mb-4 flex flex-wrap gap-1.5"
        >
          {RULES_TABS.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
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

        {/* Tab content */}
        <ul role="tabpanel" className="space-y-2.5">
          {currentTab.items.map((item) => (
            <li
              key={item.title}
              className="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-600/40 bg-amber-500/15 font-mono text-xs font-bold text-amber-300">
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
    </div>
  );
}
