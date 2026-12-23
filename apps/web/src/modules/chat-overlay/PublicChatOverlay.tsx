import { WARLORD_MAP, type PlayerScopedMatchState, type WarlordId } from "@diplomacy-chess/game-core";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { draftKeyForTarget, useChatStore } from "./chat-store.js";
import { TFT_CHAT_MIN_Y, clampOverlayPosition } from "./helpers.js";

export interface ReportMessageInfo {
  readonly messageId: string;
  readonly channelId: string;
  readonly targetWarlordId: WarlordId | null;
  readonly roundNumber: number;
  readonly senderDisplayName: string;
}

export interface PublicChatOverlayProps {
  readonly matchState: PlayerScopedMatchState;
  readonly onReportMessage?: (info: ReportMessageInfo) => void;
  readonly suppressGlobalEnter?: boolean;
}

const BOX_WIDTH = 300;
const BOX_HEIGHT = 250;

export function PublicChatOverlay({
  matchState,
  onReportMessage,
  suppressGlobalEnter = false,
}: PublicChatOverlayProps) {
  const {
    publicChannel,
    tftPosition,
    publicExpanded,
    setPublicExpanded,
    setTftPosition,
    setDraftText,
    setFocusedTarget,
    sendMessageForTarget,
  } = useChatStore(
    useShallow((s) => ({
      publicChannel: s.channels.find((c) => c.channelType === "PUBLIC"),
      tftPosition: s.tftPosition,
      publicExpanded: s.publicExpanded,
      setPublicExpanded: s.setPublicExpanded,
      setTftPosition: s.setTftPosition,
      setDraftText: s.setDraftText,
      setFocusedTarget: s.setFocusedTarget,
      sendMessageForTarget: s.sendMessageForTarget,
    })),
  );
  const publicChannelId = publicChannel?.channelId;
  const messages = useChatStore((s) =>
    publicChannelId ? s.messagesByChannel[publicChannelId] : undefined,
  );
  const unread = useChatStore((s) =>
    publicChannelId ? (s.unreadByChannel[publicChannelId] ?? 0) : 0,
  );
  const draft = useChatStore(
    (s) => s.draftsByKey[draftKeyForTarget({ type: "PUBLIC" })],
  ) ?? {
    text: "",
    mentionedIds: [],
  };

  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 639px)").matches
      : false,
  );
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(max-width: 639px)");
    const onChange = (ev: MediaQueryListEvent): void => setIsMobile(ev.matches);
    setIsMobile(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  const canAccessPublic =
    matchState.config.publicChatEnabled &&
    (matchState.viewerRole === "PLAYER" || matchState.config.spectatorChatWithAlive);

  const safeMessages = messages ?? [];

  // Focus input on desktop when expanded; skip auto-focus on mobile/touch to avoid forced keyboard & zoom
  useEffect(() => {
    if (!publicExpanded) return;
    const isCoarsePointer =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches;
    if (isMobile || isCoarsePointer) return;
    inputRef.current?.focus();
  }, [publicExpanded, isMobile]);

  // Auto-scroll to bottom when expanded and new messages arrive
  useEffect(() => {
    if (publicExpanded && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [publicExpanded, safeMessages.length]);

  // Global keyboard shortcuts: Enter to open TFT chat, Esc to collapse
  useEffect(() => {
    if (!canAccessPublic) return;

    const onKeyDown = (ev: KeyboardEvent): void => {
      const target = ev.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (ev.key === "Enter" && !isEditable && !suppressGlobalEnter && !ev.defaultPrevented) {
        ev.preventDefault();
        setPublicExpanded(true);
        window.setTimeout(() => inputRef.current?.focus(), 0);
      } else if (ev.key === "Escape" && publicExpanded && !ev.defaultPrevented) {
        ev.preventDefault();
        inputRef.current?.blur();
        setPublicExpanded(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canAccessPublic, publicExpanded, suppressGlobalEnter, setPublicExpanded]);

  if (!canAccessPublic || !publicChannel) return null;

  const handleDragStart = (ev: ReactPointerEvent<HTMLDivElement>): void => {
    if (isMobile) return;
    if ((ev.target as HTMLElement).closest("button")) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    dragStateRef.current = {
      startX: ev.clientX,
      startY: ev.clientY,
      originX: tftPosition.x,
      originY: tftPosition.y,
    };
  };

  const handleDragMove = (ev: ReactPointerEvent<HTMLDivElement>): void => {
    const d = dragStateRef.current;
    if (!d) return;
    const clamped = clampOverlayPosition(
      {
        x: d.originX + (ev.clientX - d.startX),
        y: d.originY + (ev.clientY - d.startY),
      },
      window.innerWidth,
      window.innerHeight,
      BOX_WIDTH,
      publicExpanded ? BOX_HEIGHT : 44,
      8,
      TFT_CHAT_MIN_Y,
    );
    setTftPosition(clamped);
  };

  const handleDragEnd = (ev: ReactPointerEvent<HTMLDivElement>): void => {
    if (dragStateRef.current) {
      ev.currentTarget.releasePointerCapture(ev.pointerId);
      dragStateRef.current = null;
    }
  };

  const handleSubmit = (ev: FormEvent): void => {
    ev.preventDefault();
    sendMessageForTarget({ type: "PUBLIC" });
  };

  const visibleMessages = publicExpanded
    ? safeMessages.slice(-40)
    : isMobile
      ? []
      : safeMessages.slice(-4);

  return (
    <div
      className={`fixed z-30 flex flex-col select-none ${
        isMobile
          ? publicExpanded
            ? "top-14 left-3 w-[calc(100vw-1.5rem)] max-w-[340px]"
            : "top-14 left-3 w-auto"
          : ""
      }`}
      style={
        isMobile
          ? { pointerEvents: "none" }
          : {
              left: `${tftPosition.x}px`,
              top: `${tftPosition.y}px`,
              width: `${BOX_WIDTH}px`,
              pointerEvents: "none",
            }
      }
    >
      {/* Draggable header bar (compact pill when collapsed on mobile) */}
      <div
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        className={`pointer-events-auto flex items-center justify-between gap-2 border px-2.5 py-1.5 text-[11px] backdrop-blur-md transition ${
          isMobile ? "cursor-pointer" : "cursor-move"
        } ${
          publicExpanded
            ? "rounded-t-xl border-amber-500/60 bg-slate-950/90 text-amber-100"
            : isMobile
              ? "min-h-10 rounded-full border-amber-700/50 bg-slate-950/85 text-amber-100 shadow-lg"
              : "rounded-t-xl rounded-b-xl border-slate-700/70 bg-slate-950/55 text-slate-200 hover:bg-slate-950/80"
        }`}
        onClick={
          isMobile && !publicExpanded
            ? () => setPublicExpanded(true)
            : undefined
        }
      >
        <div className="flex items-center gap-1.5 font-semibold">
          <span>{isMobile && !publicExpanded ? "💬 Chat" : "Chat Tổng"}</span>
          {!publicExpanded && unread > 0 && (
            <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[9px] font-bold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </div>
        {(!isMobile || publicExpanded) && (
          <button
            type="button"
            onClick={(ev) => {
              ev.currentTarget.blur();
              setPublicExpanded(!publicExpanded);
            }}
            className="rounded px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-slate-800"
            title={publicExpanded ? "Thu gọn (Esc)" : "Mở chat (Enter)"}
          >
            {publicExpanded ? "Thu gọn" : "Enter"}
          </button>
        )}
      </div>

      {/* Messages area: pointer-events none when collapsed so map clicks pass through */}
      {visibleMessages.length > 0 && (
        <div
          ref={listRef}
          className={`flex flex-col gap-1 overflow-y-auto px-2 py-1.5 text-[11px] ${
            publicExpanded
              ? "pointer-events-auto max-h-40 border-x border-amber-500/40 bg-slate-950/80 backdrop-blur-md"
              : "pointer-events-none max-h-24 bg-slate-950/35"
          }`}
        >
          {visibleMessages.map((msg) => {
            const color = msg.senderWarlordId ? WARLORD_MAP[msg.senderWarlordId].color : "#cbd5e1";
            return (
              <div
                key={msg.messageId}
                className="group flex items-start justify-between gap-1.5 leading-snug"
              >
                <div className="min-w-0 break-words">
                  <span className="mr-1 font-semibold" style={{ color }}>
                    {msg.senderDisplayName}:
                  </span>
                  <span className="text-slate-100">{msg.content}</span>
                </div>
                {publicExpanded &&
                  onReportMessage &&
                  msg.senderWarlordId !== matchState.myWarlordId && (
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
          })}
        </div>
      )}

      {/* Input form when expanded */}
      {publicExpanded && (
        <form
          onSubmit={handleSubmit}
          className="pointer-events-auto flex items-center gap-1.5 rounded-b-xl border border-t-slate-800 border-amber-500/40 bg-slate-950/90 p-2 backdrop-blur-md"
        >
          <input
            ref={inputRef}
            type="text"
            value={draft.text}
            maxLength={500}
            onFocus={() => setFocusedTarget({ type: "PUBLIC" })}
            onChange={(e) => setDraftText({ type: "PUBLIC" }, e.target.value)}
            placeholder="Nhắn tin... (Shift+Click tỉnh để chèn)"
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-base text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80 sm:text-[11px]"
          />
          <button
            type="submit"
            disabled={draft.text.trim().length === 0}
            className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
          >
            Gửi
          </button>
        </form>
      )}
    </div>
  );
}
