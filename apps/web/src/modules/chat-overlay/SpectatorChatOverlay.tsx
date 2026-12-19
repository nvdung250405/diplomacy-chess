import { WARLORD_MAP, type PlayerScopedMatchState } from "@diplomacy-chess/game-core";
import { useEffect, useRef, type FormEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { draftKeyForTarget, useChatStore } from "./chat-store.js";
import type { ReportMessageInfo } from "./PublicChatOverlay.js";

export interface SpectatorChatOverlayProps {
  readonly matchState: PlayerScopedMatchState;
  readonly onReportMessage?: (info: ReportMessageInfo) => void;
}

export function SpectatorChatOverlay({ matchState, onReportMessage }: SpectatorChatOverlayProps) {
  const {
    specChannel,
    spectatorExpanded,
    setSpectatorExpanded,
    setDraftText,
    setFocusedTarget,
    sendMessageForTarget,
  } = useChatStore(
    useShallow((s) => ({
      specChannel: s.channels.find((c) => c.channelType === "SPECTATOR"),
      spectatorExpanded: s.spectatorExpanded,
      setSpectatorExpanded: s.setSpectatorExpanded,
      setDraftText: s.setDraftText,
      setFocusedTarget: s.setFocusedTarget,
      sendMessageForTarget: s.sendMessageForTarget,
    })),
  );
  const specChannelId = specChannel?.channelId;
  const messages = useChatStore((s) =>
    specChannelId ? s.messagesByChannel[specChannelId] : undefined,
  );
  const unread = useChatStore((s) =>
    specChannelId ? (s.unreadByChannel[specChannelId] ?? 0) : 0,
  );
  const target = { type: "SPECTATOR" as const };
  const draft = useChatStore(
    (s) => s.draftsByKey[draftKeyForTarget(target)],
  ) ?? {
    text: "",
    mentionedIds: [],
  };

  const listRef = useRef<HTMLDivElement | null>(null);
  const safeMessages = messages ?? [];

  useEffect(() => {
    if (spectatorExpanded && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [spectatorExpanded, safeMessages.length]);

  if (matchState.viewerRole !== "SPECTATOR" || !specChannel) return null;

  const handleSubmit = (ev: FormEvent): void => {
    ev.preventDefault();
    sendMessageForTarget(target);
  };

  return (
    <div className="fixed right-4 bottom-4 z-30 flex flex-col items-end lg:right-[calc(25%+1rem)]">
      {spectatorExpanded && (
        <div className="mb-2 flex h-72 w-72 flex-col overflow-hidden rounded-2xl border border-sky-500/60 bg-slate-950/95 shadow-2xl backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-[11px]">
            <div>
              <div className="font-bold text-sky-200">Chat Khán giả</div>
              {!matchState.config.spectatorChatWithAlive && (
                <div className="text-[9px] text-slate-400">
                  Tách biệt với người đang chơi
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSpectatorExpanded(false)}
              className="rounded px-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Đóng khung chat khán giả"
            >
              ✕
            </button>
          </div>

          <div ref={listRef} className="flex-1 space-y-1.5 overflow-y-auto px-2.5 py-2 text-[11px]">
            {safeMessages.length === 0 ? (
              <p className="py-6 text-center text-[10px] text-slate-400">
                Chưa có tin nhắn khán giả nào.
              </p>
            ) : (
              safeMessages.map((msg) => {
                const color = msg.senderWarlordId
                  ? WARLORD_MAP[msg.senderWarlordId].color
                  : "#7dd3fc";
                return (
                  <div key={msg.messageId} className="group flex items-start justify-between gap-1">
                    <div className="min-w-0 break-words">
                      <span className="mr-1 font-semibold" style={{ color }}>
                        {msg.senderDisplayName}:
                      </span>
                      <span className="text-slate-100">{msg.content}</span>
                    </div>
                    {onReportMessage && msg.senderWarlordId !== matchState.myWarlordId && (
                      <button
                        type="button"
                        onClick={() =>
                          onReportMessage({
                            messageId: msg.messageId,
                            channelId: msg.channelId,
                            targetWarlordId: msg.senderWarlordId,
                            roundNumber: msg.round,
                            senderDisplayName: msg.senderDisplayName,
                          })
                        }
                        className="shrink-0 text-[10px] text-slate-400 opacity-0 transition group-hover:opacity-100 hover:text-rose-400"
                        title="Báo cáo tin nhắn"
                        aria-label="Báo cáo tin nhắn"
                      >
                        ⚑
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-1.5 border-t border-slate-800 p-2"
          >
            <input
              type="text"
              value={draft.text}
              maxLength={500}
              onFocus={() => setFocusedTarget(target)}
              onChange={(e) => setDraftText(target, e.target.value)}
              placeholder="Bình luận khán giả..."
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
            />
            <button
              type="submit"
              disabled={draft.text.trim().length === 0}
              className="rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
            >
              Gửi
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setSpectatorExpanded(!spectatorExpanded)}
        className="relative flex h-10 items-center gap-1.5 rounded-full border border-sky-500/60 bg-slate-900/95 px-3.5 text-[11px] font-bold text-sky-200 shadow-lg hover:bg-slate-800"
      >
        <span>Chat Khán giả</span>
        {!spectatorExpanded && unread > 0 && (
          <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[9px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
    </div>
  );
}
