import {
  WARLORD_MAP,
  type FactionPublicSummary,
  type WarlordId,
} from "@diplomacy-chess/game-core";

export const TFT_CHAT_POS_STORAGE_KEY = "daiviet_tft_chat_pos";
export const MAX_OPEN_CHAT_HEADS = 2;

export interface OverlayPosition {
  readonly x: number;
  readonly y: number;
}

export interface ChatDraftState {
  readonly text: string;
  readonly mentionedIds: readonly string[];
}

/**
 * Maintains at most `maxOpen` open Messenger-style Chat Head panels simultaneously.
 * Clicking an already-open channel keeps its position without duplicating.
 * Opening a new channel beyond `maxOpen` evicts the oldest open panel (FIFO).
 */
export function openChatHeadIds(
  currentOpenIds: readonly string[],
  targetChannelId: string,
  maxOpen: number = MAX_OPEN_CHAT_HEADS,
): string[] {
  if (maxOpen <= 0) return [];
  if (currentOpenIds.includes(targetChannelId)) {
    return [...currentOpenIds];
  }
  const next = [...currentOpenIds, targetChannelId];
  if (next.length > maxOpen) {
    return next.slice(next.length - maxOpen);
  }
  return next;
}

/**
 * Inserts `[Tên Tỉnh]` cleanly into a chat draft and tracks unique `provinceId` mentions.
 */
export function insertProvinceMention(
  draft: ChatDraftState,
  provinceId: string,
  provinceName: string,
): ChatDraftState {
  const token = `[${provinceName}]`;
  const needsLeadingSpace = draft.text.length > 0 && !/\s$/.test(draft.text);
  const text = `${draft.text}${needsLeadingSpace ? " " : ""}${token} `;
  const mentionedIds = draft.mentionedIds.includes(provinceId)
    ? [...draft.mentionedIds]
    : [...draft.mentionedIds, provinceId];
  return { text, mentionedIds };
}

export const TFT_CHAT_DEFAULT_POS: OverlayPosition = { x: 16, y: 64 };
export const TFT_CHAT_MIN_Y = 60;

/**
 * Clamps a draggable overlay box inside the visible viewport bounds.
 */
export function clampOverlayPosition(
  pos: OverlayPosition,
  viewportW: number,
  viewportH: number,
  boxW: number,
  boxH: number,
  margin = 8,
  minY = margin,
): OverlayPosition {
  const maxX = Math.max(margin, viewportW - boxW - margin);
  const maxY = Math.max(minY, viewportH - boxH - margin);
  return {
    x: Math.round(Math.min(Math.max(margin, pos.x), maxX)),
    y: Math.round(Math.min(Math.max(minY, pos.y), maxY)),
  };
}

export function loadTftChatPosition(
  fallback: OverlayPosition = TFT_CHAT_DEFAULT_POS,
): OverlayPosition {
  try {
    if (typeof window === "undefined" || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(TFT_CHAT_POS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (
      typeof parsed.x === "number" &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === "number" &&
      Number.isFinite(parsed.y)
    ) {
      return {
        x: parsed.x,
        y: parsed.y < TFT_CHAT_MIN_Y ? TFT_CHAT_DEFAULT_POS.y : parsed.y,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveTftChatPosition(pos: OverlayPosition): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(TFT_CHAT_POS_STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // Ignore storage quota or privacy-mode failures
  }
}

export function formatPrivateChannelTitle(
  memberWarlordIds: readonly WarlordId[],
  myWarlordId: WarlordId | null,
  factions: readonly FactionPublicSummary[],
): string {
  const factionById = new Map(factions.map((f) => [f.warlordId, f]));
  const others = myWarlordId
    ? memberWarlordIds.filter((id) => id !== myWarlordId)
    : [...memberWarlordIds];
  if (others.length === 0) return "Mật đàm";
  return others
    .map((id) => factionById.get(id)?.displayName ?? WARLORD_MAP[id].name)
    .join(" · ");
}

export function getPrivateChannelAccentColor(
  memberWarlordIds: readonly WarlordId[],
  myWarlordId: WarlordId | null,
): string {
  const primary =
    (myWarlordId ? memberWarlordIds.find((id) => id !== myWarlordId) : memberWarlordIds[0]) ??
    memberWarlordIds[0];
  return primary ? WARLORD_MAP[primary].color : "#f59e0b";
}

export function getWarlordShortBadge(warlordId: WarlordId): string {
  const name = WARLORD_MAP[warlordId].name;
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return name.slice(0, 2).toUpperCase();
  const last = parts[parts.length - 1] ?? "";
  const prev = parts[parts.length - 2] ?? "";
  return `${prev[0] ?? ""}${last[0] ?? ""}`.toUpperCase();
}
