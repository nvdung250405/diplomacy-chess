import type { RoundResolution } from "@diplomacy-chess/game-core";
import { describe, expect, it } from "vitest";
import { buildReplaySummaryStats, getReplayRoundNumbers } from "./replay-helpers.js";

describe("replay-helpers", () => {
  it("counts destroyed units, city changes, and revealed vs hidden relics", () => {
    const resolution: RoundResolution = {
      roundNumber: 3,
      orders: [],
      outcomes: [],
      destroyedUnits: [
        { provinceId: "p1", warlordId: "DINH_BO_LINH" },
        { provinceId: "p2", warlordId: "PHAM_BACH_HO" },
      ],
      cityOwnershipChanges: [
        {
          provinceId: "p5",
          previousOwner: null,
          newOwner: "DINH_BO_LINH",
        },
      ],
      claimedCityRelics: [
        {
          provinceId: "p5",
          warlordId: "DINH_BO_LINH",
          relic: "IRON_HORSE",
        },
        {
          provinceId: "p8",
          warlordId: "PHAM_BACH_HO",
          relic: null,
        },
      ],
      pickedDynamicDrops: [
        {
          provinceId: "p9",
          warlordId: "DO_CANH_THAC",
          relic: null,
        },
      ],
      spawnedDynamicDrops: [{ provinceId: "p12", spawnedRound: 3 }],
      eliminatedWarlords: [],
      stalemateCounterAfter: 0,
    };

    expect(buildReplaySummaryStats(resolution)).toEqual({
      roundNumber: 3,
      destroyedCount: 2,
      cityChangesCount: 1,
      revealedRelicsCount: 1,
      hiddenRelicsCount: 2,
      spawnedDropsCount: 1,
    });
  });

  it("returns sorted ascending round numbers", () => {
    const roundNums = getReplayRoundNumbers([
      { roundNumber: 4, destroyedCount: 0, ownershipChangeCount: 0, stalemateCounterAfter: 2 },
      { roundNumber: 1, destroyedCount: 1, ownershipChangeCount: 1, stalemateCounterAfter: 0 },
      { roundNumber: 2, destroyedCount: 0, ownershipChangeCount: 1, stalemateCounterAfter: 0 },
    ]);
    expect(roundNums).toEqual([1, 2, 4]);
  });
});
