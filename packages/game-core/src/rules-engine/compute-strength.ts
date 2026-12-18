import type {
  CityOwnershipState,
  CoreGameState,
  MapProvince,
  Order,
  RelicPluginHooks,
  WarlordId,
} from "../contracts/index.js";

export function isCapitalIntrinsicActive(
  state: CoreGameState,
  province: MapProvince | undefined,
  cityState: CityOwnershipState | undefined,
  unitWarlordId: WarlordId | null,
): boolean {
  if (!state.config.capitalIntrinsicDefense) return false;
  if (!province || province.sc !== "capital" || province.homeFaction === null) return false;
  if (!cityState || cityState.ownerWarlordId !== province.homeFaction) return false;
  if (unitWarlordId !== null && unitWarlordId !== province.homeFaction) return false;
  return true;
}

export interface DefenseStrengthInput {
  readonly state: CoreGameState;
  readonly province: MapProvince | undefined;
  readonly cityState: CityOwnershipState | undefined;
  readonly defenderWarlordId: WarlordId;
  readonly defenderOrder: Order;
  /**
   * True when the defender either had a valid DEFEND order (including cut support reverting to self-defend)
   * or is the original owner entering an empty uncaptured capital this round (Case 32).
   */
  readonly hasActiveDefendPosture: boolean;
  readonly isDefenderCut: boolean;
  readonly validSupports: readonly Order[];
  readonly hooks: RelicPluginHooks;
}

/**
 * Computes deterministic defense strength per GDD v7.6 section 4.3:
 * - Standing unit with DEFEND posture: 1 + non-cut supports + support relic bonus + capital(+1) + self relic bonus
 * - Bounced unit (ATTACK order that stayed): 1 + capital(+1), NO supports, NO CO_LOA_SEAL
 */
export function computeDefenseStrength(input: DefenseStrengthInput): number {
  const {
    state,
    province,
    cityState,
    defenderWarlordId,
    defenderOrder,
    hasActiveDefendPosture,
    isDefenderCut,
    validSupports,
    hooks,
  } = input;

  let defense = 1;

  if (isCapitalIntrinsicActive(state, province, cityState, defenderWarlordId)) {
    defense += 1;
  }

  if (!hasActiveDefendPosture) {
    return defense;
  }

  // Own relic defense bonus (e.g. CO_LOA_SEAL on self-defend, or cut support reverting to self-defend - Case 27)
  if (
    defenderOrder.actionType === "DEFEND" &&
    (defenderOrder.targetProvinceId === defenderOrder.unitProvinceId || isDefenderCut)
  ) {
    defense += hooks.computeStrength({
      state,
      order: defenderOrder,
      role: "DEFEND_SELF",
      targetProvinceId: defenderOrder.unitProvinceId,
      isCut: isDefenderCut,
    });
  }

  // Non-cut supports from other units targeting this province (attached to the unit standing here from round start)
  for (const support of validSupports) {
    defense += 1;
    defense += hooks.computeStrength({
      state,
      order: support,
      role: "DEFEND_SUPPORT",
      targetProvinceId: support.targetProvinceId,
      isCut: false,
    });
  }

  return defense;
}
