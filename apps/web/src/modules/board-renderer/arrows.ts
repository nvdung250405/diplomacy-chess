import type { ActionType, RelicType, WarlordId } from "@diplomacy-chess/game-core";

export interface ArrowVisualInput {
  readonly actionType: ActionType;
  readonly relic: RelicType | null;
  readonly warlordId?: WarlordId;
  readonly warlordColor?: string;
  readonly isPrimary: boolean;
  readonly isTrainToOwnUnit: boolean;
  readonly isResolution: boolean;
  readonly resolutionFailed?: boolean;
}

export interface ArrowVisual {
  readonly stroke: string;
  readonly markerId: string;
  readonly isDashed: boolean;
  readonly strokeWidth: number;
}

export const ARROW_COLORS = {
  PRIMARY_ATTACK: "#ef4444",
  SUPPORT_ATTACK: "#f97316",
  TRAIN_OWN: "#10b981",
  DEFEND: "#38bdf8",
  RELIC_GOLD: "#fbbf24",
  CROSSBOW_PURPLE: "#c084fc",
} as const;

/**
 * Pure helper classifying arrow stroke, arrowhead marker, dash pattern, and width
 * for both draft orders and round resolution overlays.
 */
export function classifyArrowVisual(input: ArrowVisualInput): ArrowVisual {
  if (input.isResolution) {
    if (input.relic === "MAGIC_CROSSBOW") {
      return {
        stroke: ARROW_COLORS.CROSSBOW_PURPLE,
        markerId: "arrowPurple",
        isDashed: Boolean(input.resolutionFailed),
        strokeWidth: input.resolutionFailed ? 2.2 : 3.2,
      };
    }
    if (input.actionType === "DEFEND") {
      return {
        stroke: ARROW_COLORS.DEFEND,
        markerId: "arrowBlue",
        isDashed: Boolean(input.resolutionFailed),
        strokeWidth: input.resolutionFailed ? 2.1 : 2.8,
      };
    }
    return {
      stroke: input.warlordColor ?? ARROW_COLORS.PRIMARY_ATTACK,
      markerId: input.warlordId ? `arrow-wl-${input.warlordId}` : "arrowRed",
      isDashed: Boolean(input.resolutionFailed),
      strokeWidth: input.resolutionFailed ? 2.2 : 3.2,
    };
  }

  if (input.relic === "MAGIC_CROSSBOW") {
    return {
      stroke: ARROW_COLORS.CROSSBOW_PURPLE,
      markerId: "arrowPurple",
      isDashed: false,
      strokeWidth: 3.2,
    };
  }

  if (input.relic === "CO_LOA_SEAL" || input.relic === "IRON_HORSE") {
    return {
      stroke: ARROW_COLORS.RELIC_GOLD,
      markerId: "arrowGold",
      isDashed: !input.isPrimary,
      strokeWidth: input.isPrimary ? 3.2 : 2.4,
    };
  }

  if (input.actionType === "DEFEND") {
    return {
      stroke: ARROW_COLORS.DEFEND,
      markerId: "arrowBlue",
      isDashed: !input.isPrimary,
      strokeWidth: input.isPrimary ? 2.8 : 2.2,
    };
  }

  if (input.isTrainToOwnUnit) {
    return {
      stroke: ARROW_COLORS.TRAIN_OWN,
      markerId: "arrowGreen",
      isDashed: !input.isPrimary,
      strokeWidth: input.isPrimary ? 2.8 : 2.2,
    };
  }

  if (input.isPrimary) {
    return {
      stroke: ARROW_COLORS.PRIMARY_ATTACK,
      markerId: "arrowRed",
      isDashed: false,
      strokeWidth: 3.4,
    };
  }

  return {
    stroke: ARROW_COLORS.SUPPORT_ATTACK,
    markerId: "arrowOrange",
    isDashed: true,
    strokeWidth: 2.4,
  };
}
