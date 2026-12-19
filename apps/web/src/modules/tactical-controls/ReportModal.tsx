import type { WarlordId } from "@diplomacy-chess/game-core";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { apiClient } from "../lobby-network/api-client.js";
import type { ModerationReportReason } from "../lobby-network/types.js";

const REPORT_REASONS: readonly { readonly value: ModerationReportReason; readonly label: string }[] = [
  { value: "HARASSMENT", label: "Quấy rối / công kích cá nhân" },
  { value: "HATE_SPEECH", label: "Ngôn từ thù ghét / xúc phạm" },
  { value: "SPAM", label: "Spam / làm phiền" },
  { value: "CHEATING_COLLUSION", label: "Gian lận / thông đồng ngoài trận" },
  { value: "OTHER", label: "Lý do khác" },
];

export interface ReportModalTarget {
  readonly targetWarlordId: WarlordId | null;
  readonly targetDisplayName: string;
  readonly channelId?: string | null;
  readonly messageId?: string | null;
  readonly roundNumber: number;
}

export interface ReportModalProps {
  readonly matchId: string;
  readonly target: ReportModalTarget | null;
  readonly onClose: () => void;
  readonly onSubmitted?: (message: string) => void;
}

export function ReportModal({ matchId, target, onClose, onSubmitted }: ReportModalProps) {
  const [reason, setReason] = useState<ModerationReportReason>("HARASSMENT");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const selectRef = useRef<HTMLSelectElement | null>(null);

  useEffect(() => {
    if (!target) return;
    selectRef.current?.focus();
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target, onClose]);

  if (!target) return null;

  const handleSubmit = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : undefined;
      await apiClient.submitModerationReport(
        matchId,
        {
          targetWarlordId: target.targetWarlordId,
          channelId: target.channelId ?? null,
          messageId: target.messageId ?? null,
          roundNumber: Math.max(1, target.roundNumber),
          reason,
          details: details.trim() || undefined,
        },
        idempotencyKey,
      );
      setDetails("");
      onSubmitted?.("Đã gửi báo cáo vi phạm để hậu kiểm.");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không gửi được báo cáo.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="w-full max-w-md rounded-2xl border border-rose-500/50 bg-slate-900 p-5 text-xs shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 id={titleId} className="text-sm font-bold text-rose-200">Báo cáo vi phạm</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại báo cáo"
            className="flex min-h-8 min-w-8 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-white max-lg:min-h-10 max-lg:min-w-10"
          >
            ✕
          </button>
        </div>

        <p className="mb-3 text-[11px] text-slate-300">
          Đối tượng: <strong className="text-amber-200">{target.targetDisplayName}</strong> • Vòng{" "}
          {target.roundNumber}
          {target.messageId ? " (kèm tin nhắn)" : ""}
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-200">
              Lý do vi phạm
            </label>
            <select
              ref={selectRef}
              value={reason}
              onChange={(e) => setReason(e.target.value as ModerationReportReason)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-rose-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
            >
              {REPORT_REASONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-200">
              Mô tả chi tiết (tùy chọn, tối đa 1000 ký tự)
            </label>
            <textarea
              value={details}
              maxLength={1000}
              rows={3}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Ghi ngắn gọn tình huống vi phạm..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-[11px] text-rose-200">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-rose-600 px-4 py-1.5 font-bold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {submitting ? "Đang gửi..." : "Gửi báo cáo"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
