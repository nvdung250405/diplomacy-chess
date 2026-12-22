import type {
  ActionType,
  FinishReason,
  MatchStatus,
  OrderInput,
  PhaseType,
  PlayerStatus,
  RelicMode,
  RelicType,
} from "@diplomacy-chess/game-core";

export const ALL_RELICS: readonly RelicType[] = [
  "IRON_HORSE",
  "MAGIC_CROSSBOW",
  "CO_LOA_SEAL",
];

/**
 * Resolves a keyboard shortcut token favoring physical `ev.code` so Vietnamese IMEs
 * (Telex/VNI, e.g. `oo` -> `ô`) never swallow hotkeys like `KeyO`.
 * Falls back to `ev.key` when `ev.code` is empty.
 */
export function resolveShortcutCode(ev: Pick<KeyboardEvent, "code" | "key">): string {
  return ev.code && ev.code.trim().length > 0 ? ev.code : ev.key;
}

export function getRelicLabel(relic: RelicType): string {
  switch (relic) {
    case "IRON_HORSE":
      return "Ngựa Sắt";
    case "MAGIC_CROSSBOW":
      return "Nỏ Thần";
    case "CO_LOA_SEAL":
      return "Ấn Cổ Loa";
  }
}

export function getActionLabel(action: ActionType): string {
  return action === "ATTACK" ? "Tiến công" : "Phòng thủ";
}

export function getPlayerStatusLabel(status: PlayerStatus): string {
  switch (status) {
    case "ALIVE":
      return "Đang chiến đấu";
    case "ELIMINATED":
      return "Bị loại";
    case "SURRENDERED":
      return "Đầu hàng";
  }
}

export function getMatchStatusLabel(status: MatchStatus): string {
  switch (status) {
    case "ACTIVE":
      return "Đang diễn ra";
    case "FINISHED":
      return "Đã kết thúc";
    case "ABORTED":
      return "Đã hủy";
  }
}

export function getPhaseLabel(phase: PhaseType, status: "ACTIVE" | "FINISHED" | "ABORTED"): string {
  if (status === "FINISHED") return "Đã kết thúc";
  if (status === "ABORTED") return "Đã hủy";
  switch (phase) {
    case "PHASE_1_ACTION":
      return "Pha 1 (Lập lệnh)";
    case "PHASE_2_RESOLVE":
      return "Pha 2 (Phân xử)";
    case "PHASE_2_BUILD_DISBAND":
      return "Pha 2 (Sinh/Giải tán)";
  }
}

export function getFinishReasonLabel(reason: FinishReason): string {
  switch (reason) {
    case "WIN_THRESHOLD":
      return "Đạt mốc Thành thị chiến thắng";
    case "LAST_SURVIVOR":
      return "Sứ quân cuối cùng trụ vững";
    case "ROUND_LIMIT":
      return "Hết giới hạn số vòng";
    case "VOTE_DRAW":
      return "Biểu quyết Hòa (Vote Draw)";
    case "STALEMATE_AUTO_DRAW":
      return "Tự động Hòa chống bế tắc (12 vòng)";
  }
}

export function formatCountdown(
  phaseEndsAtIso: string | null,
  clockOffsetMs: number,
  localNowMs: number,
): string {
  if (!phaseEndsAtIso) return "Tự do";
  const endMs = Date.parse(phaseEndsAtIso);
  if (!Number.isFinite(endMs)) return "Tự do";
  const remainingSec = Math.max(0, Math.ceil((endMs - (localNowMs + clockOffsetMs)) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Returns remaining seconds before phase deadline, or null if unlimited/invalid.
 */
export function getRemainingSeconds(
  phaseEndsAtIso: string | null,
  clockOffsetMs: number,
  localNowMs: number,
): number | null {
  if (!phaseEndsAtIso) return null;
  const endMs = Date.parse(phaseEndsAtIso);
  if (!Number.isFinite(endMs)) return null;
  return Math.max(0, Math.ceil((endMs - (localNowMs + clockOffsetMs)) / 1000));
}

/**
 * Selects the next friendly unit when pressing Tab / Shift+Tab.
 * Prioritizes units that do not have a draft order yet, then wraps through all units.
 */
export function pickNextUnitByTab(
  myUnitProvinceIds: readonly string[],
  orderedProvinceIds: ReadonlySet<string>,
  currentProvinceId: string | null,
  direction: 1 | -1 = 1,
): string | null {
  if (myUnitProvinceIds.length === 0) return null;
  const unordered = myUnitProvinceIds.filter((id) => !orderedProvinceIds.has(id));
  const ordered = myUnitProvinceIds.filter((id) => orderedProvinceIds.has(id));
  const pool = [...unordered, ...ordered];
  if (pool.length === 0) return null;
  if (currentProvinceId === null) {
    return direction === 1 ? (pool[0] ?? null) : (pool[pool.length - 1] ?? null);
  }
  const idx = pool.indexOf(currentProvinceId);
  if (idx === -1) {
    return direction === 1 ? (pool[0] ?? null) : (pool[pool.length - 1] ?? null);
  }
  const nextIdx = (idx + direction + pool.length) % pool.length;
  return pool[nextIdx] ?? null;
}

export interface ProvinceCoord {
  readonly cx: number;
  readonly cy: number;
}

/**
 * Sorts valid target province IDs clockwise starting from 12 o'clock (top in screen/SVG coords).
 * If `originId` is present in `targets` (self-defend), places it first.
 */
export function sortTargetsClockwise(
  originId: string,
  targets: readonly string[],
  provinceById: Readonly<Record<string, ProvinceCoord | undefined>>,
): string[] {
  const origin = provinceById[originId];
  if (!origin) return [...targets];
  const hasOrigin = targets.includes(originId);
  const others = targets.filter((id) => id !== originId);
  others.sort((a, b) => {
    const pa = provinceById[a];
    const pb = provinceById[b];
    if (!pa && !pb) return a < b ? -1 : a > b ? 1 : 0;
    if (!pa) return 1;
    if (!pb) return -1;
    const angleA =
      (Math.atan2(pa.cy - origin.cy, pa.cx - origin.cx) + Math.PI / 2 + Math.PI * 2) %
      (Math.PI * 2);
    const angleB =
      (Math.atan2(pb.cy - origin.cy, pb.cx - origin.cx) + Math.PI / 2 + Math.PI * 2) %
      (Math.PI * 2);
    if (Math.abs(angleA - angleB) > 1e-6) return angleA - angleB;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return hasOrigin ? [originId, ...others] : others;
}

export interface RelicOptionAvailability {
  readonly relic: RelicType;
  readonly ownedCount: number;
  readonly remainingCount: number;
  readonly disabled: boolean;
  readonly reason: string | null;
}

/**
 * Pure helper enforcing GDD v7.6 section 6.1 2x3 action-relic matrix
 * and remaining bag quota across current draft orders.
 */
export function getRelicAvailability(
  relicBag: readonly RelicType[],
  draftOrders: readonly OrderInput[],
  selectedAction: ActionType,
  relicMode: RelicMode,
  editingUnitProvinceId: string | null = null,
): RelicOptionAvailability[] {
  const ownedMap = new Map<RelicType, number>();
  for (const r of relicBag) {
    ownedMap.set(r, (ownedMap.get(r) ?? 0) + 1);
  }

  const usedMap = new Map<RelicType, number>();
  for (const order of draftOrders) {
    if (order.relic === null) continue;
    // Allow re-using the relic currently assigned to the unit being edited
    if (editingUnitProvinceId && order.unitProvinceId === editingUnitProvinceId) continue;
    usedMap.set(order.relic, (usedMap.get(order.relic) ?? 0) + 1);
  }

  return ALL_RELICS.map((relic) => {
    const ownedCount = ownedMap.get(relic) ?? 0;
    const usedCount = usedMap.get(relic) ?? 0;
    const remainingCount = Math.max(0, ownedCount - usedCount);

    if (relicMode === "OFF") {
      return {
        relic,
        ownedCount,
        remainingCount: 0,
        disabled: true,
        reason: "Chế độ Cổ điển tắt Bảo vật",
      };
    }

    if (selectedAction === "ATTACK" && relic === "CO_LOA_SEAL") {
      return {
        relic,
        ownedCount,
        remainingCount,
        disabled: true,
        reason: "Ấn Cổ Loa chỉ dùng cho Phòng thủ",
      };
    }

    if (selectedAction === "DEFEND" && relic === "MAGIC_CROSSBOW") {
      return {
        relic,
        ownedCount,
        remainingCount,
        disabled: true,
        reason: "Nỏ Thần chỉ dùng cho Tiến công",
      };
    }

    if (ownedCount === 0) {
      return {
        relic,
        ownedCount: 0,
        remainingCount: 0,
        disabled: true,
        reason: "Chưa sở hữu",
      };
    }

    if (remainingCount === 0) {
      return {
        relic,
        ownedCount,
        remainingCount: 0,
        disabled: true,
        reason: "Đã gắn hết lên quân khác",
      };
    }

    return {
      relic,
      ownedCount,
      remainingCount,
      disabled: false,
      reason: null,
    };
  });
}
