import {
  compareAscii,
  isAfkAutoSurrenderEffective,
  type CityOwnershipChange,
  type CoreGameState,
  type MatchConfig,
  type WarlordId,
} from "../contracts/index.js";

export interface AfkEvaluation {
  readonly excludedFromDenominator: boolean;
  readonly shouldAutoSurrender: boolean;
}

/**
 * Resets the stalemate counter to 0 ONLY when a live warlord actually gains
 * control of at least one city (newOwner !== null).
 * Cities becoming neutral due to AFK auto-surrender (newOwner === null)
 * do NOT reset the counter (GDD v7.6 Case 40).
 */
export function updateStalemateCounter(
  currentCounter: number,
  cityOwnershipChanges: readonly CityOwnershipChange[],
): number {
  const hasRealCapture = cityOwnershipChanges.some((ch) => ch.newOwner !== null);
  return hasRealCapture ? 0 : currentCounter + 1;
}

/**
 * Returns the minimum YES votes required to pass a Vote Draw proposal:
 * - Normal: 100% of active (non-AFK-excluded) warlords
 * - Stalemate warning (>= 8 rounds without real capture, if antiStalemateEnabled): ceil(2/3 * active)
 */
export function getVoteDrawThreshold(
  activeNonAfkCount: number,
  stalemateCounter: number,
  antiStalemateEnabled: boolean,
): number {
  if (activeNonAfkCount <= 0) return 0;
  if (antiStalemateEnabled && stalemateCounter >= 8) {
    return Math.ceil((2 * activeNonAfkCount) / 3);
  }
  return activeNonAfkCount;
}

/**
 * Evaluates AFK exclusion and auto-surrender status for a player.
 * Per GDD v7.6 section 9, UNLIMITED phase 1 duration always disables auto-surrender.
 */
export function evaluateAfkStatus(
  consecutiveAfkRounds: number,
  config: MatchConfig,
): AfkEvaluation {
  if (!config.antiAfkEnabled) {
    return {
      excludedFromDenominator: false,
      shouldAutoSurrender: false,
    };
  }

  return {
    excludedFromDenominator: consecutiveAfkRounds >= config.afkExcludeDenominatorRounds,
    shouldAutoSurrender:
      isAfkAutoSurrenderEffective(config) &&
      consecutiveAfkRounds >= config.afkAutoSurrenderRounds,
  };
}

/**
 * Applies AFK auto-surrender (GDD v7.6 section 9 & Case 40):
 * - Deletes all units of `warlordId`
 * - Turns all cities owned by `warlordId` into neutral (`ownerWarlordId = null`)
 * - Marks `warlordId` as eliminated
 * - Explicitly does NOT reset `stalemateCounter`
 */
export function applyAfkSurrender(state: CoreGameState, warlordId: WarlordId): CoreGameState {
  const nextUnits = state.units.filter((u) => u.warlordId !== warlordId);
  const nextCities = state.cities.map((c) =>
    c.ownerWarlordId === warlordId ? { ...c, ownerWarlordId: null } : { ...c },
  );
  const eliminated = new Set<WarlordId>(state.eliminatedWarlords);
  eliminated.add(warlordId);

  return {
    ...state,
    units: nextUnits,
    cities: nextCities,
    eliminatedWarlords: [...eliminated].sort(compareAscii),
    stalemateCounter: state.stalemateCounter,
  };
}
