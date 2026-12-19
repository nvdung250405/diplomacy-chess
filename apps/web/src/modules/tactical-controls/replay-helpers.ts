import type { RoundResolution } from "@diplomacy-chess/game-core";
import type { RoundSummaryItem } from "../lobby-network/types.js";

export interface ReplaySummaryStats {
  readonly roundNumber: number;
  readonly destroyedCount: number;
  readonly cityChangesCount: number;
  readonly revealedRelicsCount: number;
  readonly hiddenRelicsCount: number;
  readonly spawnedDropsCount: number;
}

/**
 * Summarizes a RoundResolution, distinguishing revealed relics from Fog-hidden relics (`relic === null`).
 */
export function buildReplaySummaryStats(resolution: RoundResolution): ReplaySummaryStats {
  const relicEvents = [...resolution.claimedCityRelics, ...resolution.pickedDynamicDrops];
  let revealedRelicsCount = 0;
  let hiddenRelicsCount = 0;
  for (const ev of relicEvents) {
    if (ev.relic === null) {
      hiddenRelicsCount += 1;
    } else {
      revealedRelicsCount += 1;
    }
  }

  return {
    roundNumber: resolution.roundNumber,
    destroyedCount: resolution.destroyedUnits.length,
    cityChangesCount: resolution.cityOwnershipChanges.length,
    revealedRelicsCount,
    hiddenRelicsCount,
    spawnedDropsCount: resolution.spawnedDynamicDrops.length,
  };
}

/**
 * Returns sorted ascending round numbers available for Replay.
 */
export function getReplayRoundNumbers(summaries: readonly RoundSummaryItem[]): number[] {
  return [...summaries]
    .map((item) => item.roundNumber)
    .sort((a, b) => a - b);
}
