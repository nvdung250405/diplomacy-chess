import type { ChatChannelSummary, WarlordId } from "@diplomacy-chess/game-core";
import { create } from "zustand";
import { gameSocket } from "../lobby-network/socket-client.js";
import type { ChatMessageView } from "../lobby-network/types.js";
import {
  MAX_OPEN_CHAT_HEADS,
  insertProvinceMention,
  loadTftChatPosition,
  openChatHeadIds,
  saveTftChatPosition,
  type ChatDraftState,
  type OverlayPosition,
} from "./helpers.js";

export type FocusedChatTarget =
  | { readonly type: "PUBLIC" }
  | { readonly type: "SPECTATOR" }
  | { readonly type: "PRIVATE"; readonly channelId: string };

const EMPTY_DRAFT: ChatDraftState = { text: "", mentionedIds: [] };
export const MAX_MESSAGES_PER_CHANNEL = 200;

export function draftKeyForTarget(target: FocusedChatTarget): string {
  if (target.type === "PRIVATE") return `PRIVATE:${target.channelId}`;
  return target.type;
}

interface ChatStoreState {
  matchId: string | null;
  channels: ChatChannelSummary[];
  messagesByChannel: Record<string, ChatMessageView[]>;
  unreadByChannel: Record<string, number>;
  historyLoadedChannelIds: string[];
  openPrivateChannelIds: string[];
  focusedTarget: FocusedChatTarget | null;
  draftsByKey: Record<string, ChatDraftState>;
  tftPosition: OverlayPosition;
  publicExpanded: boolean;
  spectatorExpanded: boolean;

  setMatchContext: (matchId: string | null, channels: readonly ChatChannelSummary[]) => void;
  reset: () => void;
  setPublicExpanded: (expanded: boolean) => void;
  setSpectatorExpanded: (expanded: boolean) => void;
  setTftPosition: (pos: OverlayPosition) => void;
  setFocusedTarget: (target: FocusedChatTarget | null) => void;
  setDraftText: (target: FocusedChatTarget, text: string) => void;
  openPrivateChannel: (channelId: string) => void;
  closePrivateChannel: (channelId: string) => void;
  createPrivateChannel: (memberWarlordIds: readonly WarlordId[]) => void;
  sendMessageForTarget: (target: FocusedChatTarget) => void;
  handleProvinceShiftClick: (provinceId: string, provinceName: string) => void;
  ensureChannelHistory: (channelId: string) => void;
  bindSocketEvents: () => () => void;
}

function capMessages(messages: ChatMessageView[]): ChatMessageView[] {
  if (messages.length <= MAX_MESSAGES_PER_CHANNEL) return messages;
  return messages.slice(messages.length - MAX_MESSAGES_PER_CHANNEL);
}

function appendUniqueMessage(
  existing: readonly ChatMessageView[] | undefined,
  incoming: ChatMessageView,
): ChatMessageView[] {
  const list = existing ? [...existing] : [];
  if (list.some((m) => m.messageId === incoming.messageId)) {
    return list;
  }
  list.push(incoming);
  return capMessages(list);
}

export const useChatStore = create<ChatStoreState>((set, get) => ({
  matchId: null,
  channels: [],
  messagesByChannel: {},
  unreadByChannel: {},
  historyLoadedChannelIds: [],
  openPrivateChannelIds: [],
  focusedTarget: null,
  draftsByKey: {},
  tftPosition: loadTftChatPosition(),
  publicExpanded: false,
  spectatorExpanded: false,

  setMatchContext: (matchId, channels) => {
    const prevMatchId = get().matchId;
    if (matchId === null) {
      get().reset();
      return;
    }

    if (prevMatchId !== matchId) {
      set({
        matchId,
        channels: [...channels],
        messagesByChannel: {},
        unreadByChannel: {},
        historyLoadedChannelIds: [],
        openPrivateChannelIds: [],
        focusedTarget: null,
        draftsByKey: {},
        publicExpanded: false,
        spectatorExpanded: false,
      });
      // Request initial history for PUBLIC or SPECTATOR root channels if present
      for (const ch of channels) {
        if (ch.channelType === "PUBLIC" || ch.channelType === "SPECTATOR") {
          get().ensureChannelHistory(ch.channelId);
        }
      }
      return;
    }

    // Same match: merge new/updated channels while preserving client state
    const allowedPrivateIds = new Set(
      channels.filter((c) => c.channelType === "PRIVATE").map((c) => c.channelId),
    );
    const filteredOpen = get().openPrivateChannelIds.filter((id) => allowedPrivateIds.has(id));
    set({
      channels: [...channels],
      openPrivateChannelIds: filteredOpen,
    });
  },

  reset: () => {
    set({
      matchId: null,
      channels: [],
      messagesByChannel: {},
      unreadByChannel: {},
      historyLoadedChannelIds: [],
      openPrivateChannelIds: [],
      focusedTarget: null,
      draftsByKey: {},
      publicExpanded: false,
      spectatorExpanded: false,
    });
  },

  setPublicExpanded: (expanded) => {
    set((state) => {
      const pubChannel = state.channels.find((c) => c.channelType === "PUBLIC");
      const nextUnread = { ...state.unreadByChannel };
      if (expanded && pubChannel) {
        nextUnread[pubChannel.channelId] = 0;
      }
      return {
        publicExpanded: expanded,
        unreadByChannel: nextUnread,
        focusedTarget: expanded
          ? { type: "PUBLIC" }
          : state.focusedTarget?.type === "PUBLIC"
            ? null
            : state.focusedTarget,
      };
    });
    if (expanded) {
      const pubChannel = get().channels.find((c) => c.channelType === "PUBLIC");
      if (pubChannel) get().ensureChannelHistory(pubChannel.channelId);
    }
  },

  setSpectatorExpanded: (expanded) => {
    set((state) => {
      const specChannel = state.channels.find((c) => c.channelType === "SPECTATOR");
      const nextUnread = { ...state.unreadByChannel };
      if (expanded && specChannel) {
        nextUnread[specChannel.channelId] = 0;
      }
      return {
        spectatorExpanded: expanded,
        unreadByChannel: nextUnread,
        focusedTarget: expanded
          ? { type: "SPECTATOR" }
          : state.focusedTarget?.type === "SPECTATOR"
            ? null
            : state.focusedTarget,
      };
    });
    if (expanded) {
      const specChannel = get().channels.find((c) => c.channelType === "SPECTATOR");
      if (specChannel) get().ensureChannelHistory(specChannel.channelId);
    }
  },

  setTftPosition: (pos) => {
    saveTftChatPosition(pos);
    set({ tftPosition: pos });
  },

  setFocusedTarget: (target) => {
    set({ focusedTarget: target });
  },

  setDraftText: (target, text) => {
    const key = draftKeyForTarget(target);
    set((state) => {
      const prev = state.draftsByKey[key] ?? EMPTY_DRAFT;
      return {
        draftsByKey: {
          ...state.draftsByKey,
          [key]: {
            text,
            mentionedIds: text.trim().length === 0 ? [] : prev.mentionedIds,
          },
        },
      };
    });
  },

  openPrivateChannel: (channelId) => {
    set((state) => ({
      openPrivateChannelIds: openChatHeadIds(
        state.openPrivateChannelIds,
        channelId,
        MAX_OPEN_CHAT_HEADS,
      ),
      unreadByChannel: {
        ...state.unreadByChannel,
        [channelId]: 0,
      },
      focusedTarget: { type: "PRIVATE", channelId },
    }));
    get().ensureChannelHistory(channelId);
  },

  closePrivateChannel: (channelId) => {
    set((state) => ({
      openPrivateChannelIds: state.openPrivateChannelIds.filter((id) => id !== channelId),
      focusedTarget:
        state.focusedTarget?.type === "PRIVATE" && state.focusedTarget.channelId === channelId
          ? null
          : state.focusedTarget,
    }));
  },

  createPrivateChannel: (memberWarlordIds) => {
    const matchId = get().matchId;
    if (!matchId || memberWarlordIds.length === 0) return;
    gameSocket.createPrivateChannel(matchId, memberWarlordIds);
  },

  sendMessageForTarget: (target) => {
    const matchId = get().matchId;
    if (!matchId) return;
    const key = draftKeyForTarget(target);
    const draft = get().draftsByKey[key] ?? EMPTY_DRAFT;
    const trimmed = draft.text.trim();
    if (!trimmed) return;

    if (target.type === "PUBLIC") {
      gameSocket.sendPublicChat(matchId, trimmed, draft.mentionedIds);
    } else if (target.type === "SPECTATOR") {
      gameSocket.sendSpectatorChat(matchId, trimmed);
    } else {
      gameSocket.sendPrivateChat(matchId, target.channelId, trimmed, draft.mentionedIds);
    }

    set((state) => ({
      draftsByKey: {
        ...state.draftsByKey,
        [key]: EMPTY_DRAFT,
      },
    }));
  },

  handleProvinceShiftClick: (provinceId, provinceName) => {
    const state = get();
    let target = state.focusedTarget;

    if (!target) {
      if (state.openPrivateChannelIds.length > 0 && state.openPrivateChannelIds[0]) {
        target = { type: "PRIVATE", channelId: state.openPrivateChannelIds[0] };
      } else if (state.channels.some((c) => c.channelType === "PUBLIC")) {
        target = { type: "PUBLIC" };
      } else if (state.channels.some((c) => c.channelType === "SPECTATOR")) {
        target = { type: "SPECTATOR" };
      }
    }

    if (!target) return;

    const key = draftKeyForTarget(target);
    const currentDraft = state.draftsByKey[key] ?? EMPTY_DRAFT;
    const updatedDraft = insertProvinceMention(currentDraft, provinceId, provinceName);

    set((prev) => ({
      focusedTarget: target,
      publicExpanded: target.type === "PUBLIC" ? true : prev.publicExpanded,
      spectatorExpanded: target.type === "SPECTATOR" ? true : prev.spectatorExpanded,
      draftsByKey: {
        ...prev.draftsByKey,
        [key]: updatedDraft,
      },
    }));
  },

  ensureChannelHistory: (channelId) => {
    const state = get();
    if (!state.matchId || state.historyLoadedChannelIds.includes(channelId)) return;
    set((prev) => ({
      historyLoadedChannelIds: [...prev.historyLoadedChannelIds, channelId],
    }));
    gameSocket.requestChatHistory(state.matchId, channelId, 100);
  },

  bindSocketEvents: () => {
    const offPublic = gameSocket.on("chat:public:message", (msg) => {
      if (msg.matchId !== get().matchId) return;
      set((state) => ({
        messagesByChannel: {
          ...state.messagesByChannel,
          [msg.channelId]: appendUniqueMessage(state.messagesByChannel[msg.channelId], msg),
        },
        unreadByChannel: {
          ...state.unreadByChannel,
          [msg.channelId]: state.publicExpanded
            ? 0
            : (state.unreadByChannel[msg.channelId] ?? 0) + 1,
        },
      }));
    });

    const offPrivateChannel = gameSocket.on("chat:private:channel", (channel) => {
      set((state) => {
        const exists = state.channels.some((c) => c.channelId === channel.channelId);
        const nextChannels = exists ? state.channels : [...state.channels, channel];
        return {
          channels: nextChannels,
          openPrivateChannelIds: openChatHeadIds(
            state.openPrivateChannelIds,
            channel.channelId,
            MAX_OPEN_CHAT_HEADS,
          ),
          focusedTarget: { type: "PRIVATE", channelId: channel.channelId },
        };
      });
      get().ensureChannelHistory(channel.channelId);
    });

    const offPrivateMsg = gameSocket.on("chat:private:message", (msg) => {
      if (msg.matchId !== get().matchId) return;
      set((state) => {
        const isOpen = state.openPrivateChannelIds.includes(msg.channelId);
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [msg.channelId]: appendUniqueMessage(state.messagesByChannel[msg.channelId], msg),
          },
          unreadByChannel: {
            ...state.unreadByChannel,
            [msg.channelId]: isOpen ? 0 : (state.unreadByChannel[msg.channelId] ?? 0) + 1,
          },
        };
      });
    });

    const offSpectator = gameSocket.on("chat:spectator:message", (msg) => {
      if (msg.matchId !== get().matchId) return;
      set((state) => ({
        messagesByChannel: {
          ...state.messagesByChannel,
          [msg.channelId]: appendUniqueMessage(state.messagesByChannel[msg.channelId], msg),
        },
        unreadByChannel: {
          ...state.unreadByChannel,
          [msg.channelId]: state.spectatorExpanded
            ? 0
            : (state.unreadByChannel[msg.channelId] ?? 0) + 1,
        },
      }));
    });

    const offHistory = gameSocket.on("chat:history:result", (payload) => {
      set((state) => {
        const merged = new Map<string, ChatMessageView>();
        for (const msg of payload.messages) {
          merged.set(msg.messageId, msg);
        }
        for (const msg of state.messagesByChannel[payload.channelId] ?? []) {
          merged.set(msg.messageId, msg);
        }
        const sorted = capMessages(
          [...merged.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
        );
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [payload.channelId]: sorted,
          },
        };
      });
    });

    return () => {
      offPublic();
      offPrivateChannel();
      offPrivateMsg();
      offSpectator();
      offHistory();
    };
  },
}));
