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
   * True when the defender has an active DEFEND order (SELF_DEFEND, or SUPPORT/REINFORCE reverting to self-defend).
   * IDLE, ATTACK (bounced/flanked), and CROSSBOW units have 0 self-defense in GDD v8.0.
   */
  readonly isSelfDefending?: boolean;
  /**
   * True when the defender is allowed to receive valid Support/Reinforce bonuses
   * (active DEFEND posture, or stationary CROSSBOW unit).
   */
  readonly hasActiveDefendPosture: boolean;
  readonly isDefenderCut: boolean;
  readonly validSupports: readonly Order[];
  readonly hooks: RelicPluginHooks;
}

/**
 * Computes deterministic defense strength per GDD v8.0 section 4.3:
 * - Starts at 0 base defense (capital intrinsic adds +1 when owned by original faction).
 * - Only active DEFEND posture grants +1 self-defense (+1 more with CO_LOA_SEAL on self-defend or cut support).
 * - IDLE and flanked/bounced ATTACK units have 0 self-defense (+1 capital if applicable) and NO supports.
 * - Stationary CROSSBOW units have 0 self-defense (+1 capital if applicable) but may still receive valid supports.
 */
export function computeDefenseStrength(input: DefenseStrengthInput): number {
  const {
    state,
    province,
    cityState,
    defenderWarlordId,
    defenderOrder,
    isSelfDefending,
    hasActiveDefendPosture,
    isDefenderCut,
    validSupports,
    hooks,
  } = input;

  let defense = 0;

  if (isCapitalIntrinsicActive(state, province, cityState, defenderWarlordId)) {
    defense += 1;
  }

  const effectiveSelfDefending =
    isSelfDefending ?? (hasActiveDefendPosture && defenderOrder.actionType === "DEFEND");

  if (effectiveSelfDefending) {
    defense += 1;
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
  }

  if (!hasActiveDefendPosture) {
    return defense;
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
