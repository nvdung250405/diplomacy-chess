import { WARLORD_MAP, type PlayerScopedMatchState, type WarlordId } from "@diplomacy-chess/game-core";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { draftKeyForTarget, useChatStore } from "./chat-store.js";
import type { ChatMessageView } from "../lobby-network/types.js";
import {
  formatPrivateChannelTitle,
  getPrivateChannelAccentColor,
  getWarlordShortBadge,
} from "./helpers.js";
import type { ReportMessageInfo } from "./PublicChatOverlay.js";

function PrivateMessagesList({
  messages,
  myWarlordId,
  onReportMessage,
}: {
  readonly messages: readonly ChatMessageView[];
  readonly myWarlordId: WarlordId | null;
  readonly onReportMessage?: (info: ReportMessageInfo) => void;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  return (
    <div ref={listRef} className="flex-1 space-y-1.5 overflow-y-auto px-2.5 py-2 text-[11px]">
      {messages.length === 0 ? (
        <p className="py-4 text-center text-[10px] text-slate-400">
          Bắt đầu mật đàm bí mật. Shift+Click tỉnh trên bản đồ để chèn địa danh.
        </p>
      ) : (
        messages.map((msg) => {
          const isMine = msg.senderWarlordId === myWarlordId;
          const senderColor = msg.senderWarlordId
            ? WARLORD_MAP[msg.senderWarlordId].color
            : "#cbd5e1";
          return (
            <div
              key={msg.messageId}
              className={`group flex flex-col ${isMine ? "items-end" : "items-start"}`}
            >
              {!isMine && (
                <span className="mb-0.5 text-[9px] font-semibold" style={{ color: senderColor }}>
                  {msg.senderDisplayName}
                </span>
              )}
              <div className="flex items-start gap-1">
                <div
                  className={`max-w-[195px] rounded-xl px-2.5 py-1 leading-snug break-words ${
                    isMine ? "bg-amber-500/20 text-amber-100" : "bg-slate-800 text-slate-100"
                  }`}
                >
                  {msg.content}
                </div>
                {!isMine && onReportMessage && (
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
                    className="mt-1 text-[10px] text-slate-400 opacity-0 transition group-hover:opacity-100 hover:text-rose-400"
                    title="Báo cáo tin nhắn"
                    aria-label="Báo cáo tin nhắn"
                  >
                    ⚑
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

export interface ChatHeadsDockProps {
  readonly matchState: PlayerScopedMatchState;
  readonly onReportMessage?: (info: ReportMessageInfo) => void;
}

export function ChatHeadsDock({ matchState, onReportMessage }: ChatHeadsDockProps) {
  const {
    channels,
    messagesByChannel,
    unreadByChannel,
    openPrivateChannelIds,
    draftsByKey,
    openPrivateChannel,
    closePrivateChannel,
    createPrivateChannel,
    setDraftText,
    setFocusedTarget,
    sendMessageForTarget,
  } = useChatStore(
    useShallow((s) => ({
      channels: s.channels,
      messagesByChannel: s.messagesByChannel,
      unreadByChannel: s.unreadByChannel,
      openPrivateChannelIds: s.openPrivateChannelIds,
      draftsByKey: s.draftsByKey,
      openPrivateChannel: s.openPrivateChannel,
      closePrivateChannel: s.closePrivateChannel,
      createPrivateChannel: s.createPrivateChannel,
      setDraftText: s.setDraftText,
      setFocusedTarget: s.setFocusedTarget,
      sendMessageForTarget: s.sendMessageForTarget,
    })),
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedPeers, setSelectedPeers] = useState<WarlordId[]>([]);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 639px)").matches
      : false,
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(max-width: 639px)");
    const onChange = (ev: MediaQueryListEvent): void => setIsMobile(ev.matches);
    setIsMobile(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  if (
    matchState.viewerRole !== "PLAYER" ||
    matchState.myWarlordId === null ||
    matchState.config.privateChatMode === "OFF"
  ) {
    return null;
  }

  const maxPeers = matchState.config.privateChatMode === "ONE_ON_ONE_ONLY" ? 1 : 2;
  const alivePeers = matchState.factions.filter(
    (f) => f.status === "ALIVE" && f.warlordId !== matchState.myWarlordId,
  );
  const privateChannels = channels.filter((c) => c.channelType === "PRIVATE");

  const togglePeer = (warlordId: WarlordId): void => {
    setSelectedPeers((prev) => {
      if (prev.includes(warlordId)) {
        return prev.filter((id) => id !== warlordId);
      }
      if (prev.length >= maxPeers) {
        return [...prev.slice(prev.length - maxPeers + 1), warlordId];
      }
      return [...prev, warlordId];
    });
  };

  const handleCreateChannel = (): void => {
    if (selectedPeers.length === 0) return;
    createPrivateChannel(selectedPeers);
    setSelectedPeers([]);
    setCreateOpen(false);
  };

  const handleSend = (ev: FormEvent, channelId: string): void => {
    ev.preventDefault();
    sendMessageForTarget({ type: "PRIVATE", channelId });
  };

  const visibleOpenChannelIds = isMobile
    ? openPrivateChannelIds.slice(-1)
    : openPrivateChannelIds;

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-30 flex items-end gap-3 max-sm:right-2.5 max-sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))]">
      {/* Up to 2 open private chat windows side-by-side (latest 1 on mobile) */}
      <div className="flex items-end gap-2">
        {visibleOpenChannelIds.map((channelId) => {
          const channel = privateChannels.find((c) => c.channelId === channelId);
          if (!channel) return null;
          const title = formatPrivateChannelTitle(
            channel.memberWarlordIds,
            matchState.myWarlordId,
            matchState.factions,
          );
          const accent = getPrivateChannelAccentColor(
            channel.memberWarlordIds,
            matchState.myWarlordId,
          );
          const messages = messagesByChannel[channelId] ?? [];
          const target = { type: "PRIVATE" as const, channelId };
          const draft = draftsByKey[draftKeyForTarget(target)] ?? {
            text: "",
            mentionedIds: [],
          };

          return (
            <div
              key={channelId}
              className="pointer-events-auto flex h-72 w-64 flex-col overflow-hidden rounded-2xl border bg-slate-950/95 shadow-2xl backdrop-blur-md max-sm:fixed max-sm:inset-x-3 max-sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-sm:z-40 max-sm:w-auto"
              style={{ borderColor: accent }}
              onClick={() => setFocusedTarget(target)}
            >
              <div
                className="flex items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 text-[11px]"
                style={{ backgroundColor: "rgba(15, 23, 42, 0.9)" }}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: accent }}
                  />
                  <span className="truncate font-bold text-slate-100">{title}</span>
                </div>
                <button
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    closePrivateChannel(channelId);
                  }}
                  className="rounded px-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  title="Đóng khung chat"
                  aria-label="Đóng khung chat"
                >
                  ✕
                </button>
              </div>

              <PrivateMessagesList
                messages={messages}
                myWarlordId={matchState.myWarlordId}
                onReportMessage={onReportMessage}
              />

              <form
                onSubmit={(ev) => handleSend(ev, channelId)}
                className="flex items-center gap-1.5 border-t border-slate-800 p-2"
              >
                <input
                  type="text"
                  value={draft.text}
                  maxLength={500}
                  onFocus={() => setFocusedTarget(target)}
                  onChange={(e) => setDraftText(target, e.target.value)}
                  placeholder="Gửi mật đàm..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-base text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80 sm:text-[11px]"
                />
                <button
                  type="submit"
                  disabled={draft.text.trim().length === 0}
                  className="rounded-lg bg-amber-500 px-2 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
                >
                  Gửi
                </button>
              </form>
            </div>
          );
        })}
      </div>

      {/* Chat Heads vertical bubbles + create button */}
      <div className="pointer-events-auto relative flex flex-col items-end gap-2">
        {createOpen && (
          <div className="mb-1 w-60 rounded-xl border border-amber-500/60 bg-slate-950/95 p-3 text-xs shadow-2xl">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-bold text-amber-200">
                Mật đàm mới ({maxPeers === 1 ? "1-1" : "1-1 hoặc 3 nước"})
              </span>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-slate-400 hover:text-white"
                aria-label="Đóng bảng tạo mật đàm"
              >
                ✕
              </button>
            </div>
            {alivePeers.length === 0 ? (
              <p className="text-[11px] text-slate-400">Không còn sứ quân nào khác.</p>
            ) : (
              <div className="mb-2.5 max-h-40 space-y-1 overflow-y-auto">
                {alivePeers.map((peer) => {
                  const wl = WARLORD_MAP[peer.warlordId];
                  const selected = selectedPeers.includes(peer.warlordId);
                  return (
                    <button
                      key={peer.warlordId}
                      type="button"
                      onClick={() => togglePeer(peer.warlordId)}
                      className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[11px] transition ${
                        selected
                          ? "border-amber-400 bg-amber-500/20 text-amber-100"
                          : "border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: wl.color }}
                      />
                      <span className="flex-1 truncate">{peer.displayName}</span>
                      {selected && <span className="text-amber-300">✓</span>}
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              disabled={selectedPeers.length === 0}
              onClick={handleCreateChannel}
              className="w-full rounded-lg bg-amber-500 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            >
              Mở kênh ({selectedPeers.length}/{maxPeers})
            </button>
          </div>
        )}

        {privateChannels.map((ch) => {
          const accent = getPrivateChannelAccentColor(ch.memberWarlordIds, matchState.myWarlordId);
          const others = ch.memberWarlordIds.filter((id) => id !== matchState.myWarlordId);
          const label =
            others.length === 1 && others[0]
              ? getWarlordShortBadge(others[0])
              : `${ch.memberWarlordIds.length}N`;
          const title = formatPrivateChannelTitle(
            ch.memberWarlordIds,
            matchState.myWarlordId,
            matchState.factions,
          );
          const unread = unreadByChannel[ch.channelId] ?? 0;
          const isOpen = openPrivateChannelIds.includes(ch.channelId);

          return (
            <button
              key={ch.channelId}
              type="button"
              onClick={(ev) => {
                ev.currentTarget.blur();
                if (isOpen) closePrivateChannel(ch.channelId);
                else openPrivateChannel(ch.channelId);
              }}
              title={title}
              className={`relative flex h-11 w-11 items-center justify-center rounded-full border-2 bg-slate-900 text-[11px] font-bold text-slate-100 shadow-lg transition hover:scale-105 ${
                isOpen ? "ring-2 ring-amber-300/60" : ""
              }`}
              style={{ borderColor: accent }}
            >
              {label}
              {unread > 0 && !isOpen && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={(ev) => {
            ev.currentTarget.blur();
            setCreateOpen((prev) => !prev);
          }}
          className="flex h-10 items-center gap-1 rounded-full border border-amber-500/60 bg-slate-900/95 px-3 text-[11px] font-bold text-amber-200 shadow-lg hover:bg-slate-800"
        >
          <span>+</span>
          <span>Mật đàm</span>
        </button>
      </div>
    </div>
  );
}
