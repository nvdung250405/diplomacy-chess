import { describe, expect, it } from "vitest";
import {
  resolveMatchConfig,
  type CityOwnershipState,
  type CoreGameState,
  type WarlordId,
} from "../contracts/index.js";
import {
  evaluateAfkStatus,
  evaluateMatchEnd,
  getVoteDrawThreshold,
  getWinThreshold,
} from "./index.js";

const A: WarlordId = "DINH_BO_LINH";
const B: WarlordId = "PHAM_BACH_HO";
const C: WarlordId = "DO_CANH_THAC";

function makeCities(counts: Partial<Record<WarlordId, number>>): CityOwnershipState[] {
  const result: CityOwnershipState[] = [];
  let idx = 0;
  for (const [wl, count] of Object.entries(counts) as [WarlordId, number][]) {
    for (let i = 0; i < count; i++) {
      result.push({
        provinceId: `c${idx++}`,
        ownerWarlordId: wl,
        relicClaimed: true,
        revealedRelic: null,
      });
    }
  }
  return result;
}

function makeState(
  configPatch: Parameters<typeof resolveMatchConfig>[1],
  cities: CityOwnershipState[],
  overrides?: Partial<CoreGameState>,
): CoreGameState {
  return {
    roundNumber: overrides?.roundNumber ?? 1,
    config: resolveMatchConfig("STANDARD", configPatch),
    map: { provinces: [], edges: [] },
    units: [],
    cities,
    dynamicRelicDrops: [],
    relicBags: {},
    eliminatedWarlords: overrides?.eliminatedWarlords ?? [],
    stalemateCounter: overrides?.stalemateCounter ?? 0,
  };
}

describe("match-lifecycle", () => {
  it("computes win thresholds for all presets and modes", () => {
    expect(getWinThreshold(resolveMatchConfig("BLITZ"))).toBe(13);
    expect(getWinThreshold(resolveMatchConfig("STANDARD"))).toBe(17);
    expect(getWinThreshold(resolveMatchConfig("GRAND_12"))).toBe(27);
    expect(
      getWinThreshold(resolveMatchConfig("STANDARD", { winCondition: "SIXTY_PERCENT" })),
    ).toBe(20);
    expect(
      getWinThreshold(
        resolveMatchConfig("STANDARD", { winCondition: "CUSTOM", customWinThreshold: 6 }),
      ),
    ).toBe(6);
    expect(
      getWinThreshold(resolveMatchConfig("STANDARD", { winCondition: "ELIMINATION" })),
    ).toBeNull();
  });

  it("picks highest city count among simultaneous custom threshold qualifiers and co-wins on tie", () => {
    const stateLead = makeState(
      { winCondition: "CUSTOM", customWinThreshold: 5 },
      makeCities({ [A]: 6, [B]: 5, [C]: 2 }),
    );
    expect(
      evaluateMatchEnd({ state: stateLead, aliveWarlords: [A, B, C] }),
    ).toEqual({
      finished: true,
      reason: "WIN_THRESHOLD",
      winnerWarlordIds: [A],
    });

    const stateTie = makeState(
      { winCondition: "CUSTOM", customWinThreshold: 5 },
      makeCities({ [A]: 6, [B]: 6, [C]: 2 }),
    );
    expect(
      evaluateMatchEnd({ state: stateTie, aliveWarlords: [A, B, C] }),
    ).toEqual({
      finished: true,
      reason: "WIN_THRESHOLD",
      winnerWarlordIds: [A, B],
    });
  });

  it("handles round limit, Vote Draw lowering at stalemate 8, and auto-draw at stalemate 12", () => {
    const limitState = makeState(
      { roundLimit: 20 },
      makeCities({ [A]: 5, [B]: 5, [C]: 3 }),
      { roundNumber: 20 },
    );
    expect(evaluateMatchEnd({ state: limitState, aliveWarlords: [A, B, C] })).toEqual({
      finished: true,
      reason: "ROUND_LIMIT",
      winnerWarlordIds: [A, B],
    });

    // Normal Vote Draw needs 100% (3/3)
    expect(getVoteDrawThreshold(3, 7, true)).toBe(3);
    // At stalemate 8 -> ceil(2/3 * 3) = 2
    expect(getVoteDrawThreshold(3, 8, true)).toBe(2);
    // Disabled anti-stalemate keeps 3
    expect(getVoteDrawThreshold(3, 12, false)).toBe(3);

    const voteState = makeState({}, makeCities({ [A]: 3, [B]: 3, [C]: 3 }), {
      stalemateCounter: 8,
    });
    expect(
      evaluateMatchEnd({
        state: voteState,
        aliveWarlords: [A, B, C],
        activeNonAfkCount: 3,
        voteDrawYesCount: 2,
      }),
    ).toEqual({
      finished: true,
      reason: "VOTE_DRAW",
      winnerWarlordIds: [A, C, B],
    });

    const autoDrawState = makeState({}, makeCities({ [A]: 3, [B]: 3 }), {
      stalemateCounter: 12,
    });
    expect(evaluateMatchEnd({ state: autoDrawState, aliveWarlords: [A, B] })).toEqual({
      finished: true,
      reason: "STALEMATE_AUTO_DRAW",
      winnerWarlordIds: [A, B],
    });
  });

  it("evaluates AFK exclusion/surrender and disables auto-surrender when phase1Duration = UNLIMITED", () => {
    const std = resolveMatchConfig("STANDARD");
    expect(evaluateAfkStatus(1, std)).toEqual({
      excludedFromDenominator: false,
      shouldAutoSurrender: false,
    });
    expect(evaluateAfkStatus(2, std)).toEqual({
      excludedFromDenominator: true,
      shouldAutoSurrender: false,
    });
    expect(evaluateAfkStatus(4, std)).toEqual({
      excludedFromDenominator: true,
      shouldAutoSurrender: true,
    });

    const unlimited = resolveMatchConfig("STANDARD", { phase1Duration: "UNLIMITED" });
    expect(evaluateAfkStatus(10, unlimited)).toEqual({
      excludedFromDenominator: true,
      shouldAutoSurrender: false,
    });
  });

  it("finishes as STALEMATE_AUTO_DRAW with empty winners when no alive warlords remain", () => {
    const state = makeState({}, [], {
      eliminatedWarlords: [A, B],
      stalemateCounter: 0,
    });
    expect(evaluateMatchEnd({ state, aliveWarlords: [A, B] })).toEqual({
      finished: true,
      reason: "STALEMATE_AUTO_DRAW",
      winnerWarlordIds: [],
    });
    expect(evaluateMatchEnd({ state, aliveWarlords: [] })).toEqual({
      finished: true,
      reason: "STALEMATE_AUTO_DRAW",
      winnerWarlordIds: [],
    });
  });
});
