import {
  MAP_SIZE_SPECS,
  compareAscii,
  type CoreGameState,
  type FinishReason,
  type MatchConfig,
  type WarlordId,
} from "../contracts/index.js";
import { getVoteDrawThreshold } from "./stalemate-and-afk.js";

/**
 * Returns the city-count threshold required for standard victory,
 * or `null` when winCondition is ELIMINATION.
 */
export function getWinThreshold(config: MatchConfig): number | null {
  const spec = MAP_SIZE_SPECS[config.mapSize];
  switch (config.winCondition) {
    case "MAJORITY_50_PLUS_1":
      return spec.winMajority;
    case "SIXTY_PERCENT":
      return spec.winSixtyPercent;
    case "CUSTOM":
      return config.customWinThreshold;
    case "ELIMINATION":
      return null;
  }
}

export interface EvaluateMatchEndInput {
  readonly state: CoreGameState;
  readonly aliveWarlords: readonly WarlordId[];
  readonly activeNonAfkCount?: number;
  readonly voteDrawYesCount?: number;
}

export interface MatchEndEvaluation {
  readonly finished: boolean;
  readonly reason: FinishReason | null;
  readonly winnerWarlordIds: readonly WarlordId[];
}

function getCityCounts(
  state: CoreGameState,
  warlords: readonly WarlordId[],
): Map<WarlordId, number> {
  const counts = new Map<WarlordId, number>(warlords.map((wl) => [wl, 0]));
  for (const city of state.cities) {
    if (city.ownerWarlordId !== null && counts.has(city.ownerWarlordId)) {
      counts.set(city.ownerWarlordId, (counts.get(city.ownerWarlordId) ?? 0) + 1);
    }
  }
  return counts;
}

function pickTopWarlords(
  warlords: readonly WarlordId[],
  counts: ReadonlyMap<WarlordId, number>,
): WarlordId[] {
  let maxCities = -1;
  let winners: WarlordId[] = [];
  for (const wl of warlords) {
    const c = counts.get(wl) ?? 0;
    if (c > maxCities) {
      maxCities = c;
      winners = [wl];
    } else if (c === maxCities) {
      winners.push(wl);
    }
  }
  return winners.sort(compareAscii);
}

/**
 * Evaluates match end conditions in exact GDD v7.6 section 7 priority order:
 * 1. Standard Victory (threshold reached — highest among qualifiers, co-win on tie; OR last survivor)
 * 2. Round Limit reached (highest city count, co-win on tie)
 * 3. Vote Draw passed (100% of active non-AFK warlords; or ceil(2/3) when stalemate >= 8)
 * 4. Automatic Stalemate Draw (12 consecutive rounds without real city capture)
 */
export function evaluateMatchEnd(input: EvaluateMatchEndInput): MatchEndEvaluation {
  const { state, aliveWarlords, activeNonAfkCount, voteDrawYesCount = 0 } = input;
  const { config } = state;
  const live = [...new Set(aliveWarlords)]
    .filter((wl) => !state.eliminatedWarlords.includes(wl))
    .sort(compareAscii);

  if (live.length === 0) {
    return {
      finished: true,
      reason: "STALEMATE_AUTO_DRAW",
      winnerWarlordIds: [],
    };
  }

  const cityCounts = getCityCounts(state, live);
  const threshold = getWinThreshold(config);

  // 1a. Win threshold reached
  if (threshold !== null) {
    const qualifiers = live.filter((wl) => (cityCounts.get(wl) ?? 0) >= threshold);
    if (qualifiers.length > 0) {
      return {
        finished: true,
        reason: "WIN_THRESHOLD",
        winnerWarlordIds: pickTopWarlords(qualifiers, cityCounts),
      };
    }
  }

  // 1b. Last survivor standing
  if (live.length === 1 && live[0] !== undefined) {
    return {
      finished: true,
      reason: "LAST_SURVIVOR",
      winnerWarlordIds: [live[0]],
    };
  }

  // 2. Round limit reached
  if (config.roundLimit !== null && state.roundNumber >= config.roundLimit) {
    return {
      finished: true,
      reason: "ROUND_LIMIT",
      winnerWarlordIds: pickTopWarlords(live, cityCounts),
    };
  }

  // 3. Vote Draw threshold reached
  const effectiveActive = activeNonAfkCount ?? live.length;
  if (effectiveActive > 0 && voteDrawYesCount > 0) {
    const required = getVoteDrawThreshold(
      effectiveActive,
      state.stalemateCounter,
      config.antiStalemateEnabled,
    );
    if (required > 0 && voteDrawYesCount >= required) {
      return {
        finished: true,
        reason: "VOTE_DRAW",
        winnerWarlordIds: live,
      };
    }
  }

  // 4. Stalemate auto-draw at 12 rounds
  if (config.antiStalemateEnabled && state.stalemateCounter >= 12) {
    return {
      finished: true,
      reason: "STALEMATE_AUTO_DRAW",
      winnerWarlordIds: live,
    };
  }

  return {
    finished: false,
    reason: null,
    winnerWarlordIds: [],
  };
}
