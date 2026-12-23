import { describe, expect, it } from "vitest";
import {
  MAP_SIZE_SPECS,
  MapSizeSpecSchema,
  MatchConfigPatchSchema,
  MatchConfigSchema,
  OrderInputSchema,
  OrderSchema,
  PRESET_DEFINITIONS,
  PlayerScopedMatchStateSchema,
  RoundResolutionSchema,
  WARLORDS,
  WarlordIdSchema,
  resolveMatchConfig,
} from "./index.js";

describe("contracts", () => {
  it("defines all 12 WarlordIds matching WARLORDS metadata", () => {
    expect(WarlordIdSchema.options).toHaveLength(12);
    expect(WARLORDS).toHaveLength(12);
    const specIds = WARLORDS.map((w) => w.id);
    expect(new Set(specIds).size).toBe(12);
    for (const id of specIds) {
      expect(WarlordIdSchema.parse(id)).toBe(id);
    }
  });

  it("defines all 3 MapSizeSpecs with valid OpenAPI fields and grid config", () => {
    expect(MAP_SIZE_SPECS[5].totalProvinces).toBe(55);
    expect(MAP_SIZE_SPECS[5].totalSC).toBe(24);
    expect(MAP_SIZE_SPECS[5].winMajority).toBe(13);

    expect(MAP_SIZE_SPECS[7].totalProvinces).toBe(75);
    expect(MAP_SIZE_SPECS[7].totalSC).toBe(32);
    expect(MAP_SIZE_SPECS[7].winMajority).toBe(17);

    expect(MAP_SIZE_SPECS[12].totalProvinces).toBe(125);
    expect(MAP_SIZE_SPECS[12].totalSC).toBe(52);
    expect(MAP_SIZE_SPECS[12].winMajority).toBe(27);

    for (const size of [5, 7, 12] as const) {
      const { cols, rows, cellSize, rivers, ...apiSpec } = MAP_SIZE_SPECS[size];
      expect(cols).toBeGreaterThan(0);
      expect(rows).toBeGreaterThan(0);
      expect(cellSize).toBeGreaterThan(0);
      expect(rivers).toBeGreaterThan(0);
      expect(MapSizeSpecSchema.parse(apiSpec)).toEqual(apiSpec);
    }
  });

  it("defines 4 GDD v7.6 presets with valid resolved MatchConfigs", () => {
    const std = PRESET_DEFINITIONS.STANDARD.config;
    expect(std.mapSize).toBe(7);
    expect(std.phase1Duration).toBe("3M");
    expect(std.phase2Duration).toBe("30S");
    expect(std.spawnMode).toBe("HOME_CITIES_ONLY");
    expect(std.armyMode).toBe("ELITE_CAP");
    expect(std.eliteUnitCap).toBe(4);
    expect(std.relicMode).toBe("FULL");
    expect(std.dynamicRelicCadence).toBe("EVERY_2_ROUNDS");
    expect(std.anonymous).toBe(true);
    expect(std.winCondition).toBe("MAJORITY_50_PLUS_1");

    const blitz = PRESET_DEFINITIONS.BLITZ.config;
    expect(blitz.mapSize).toBe(5);
    expect(blitz.phase1Duration).toBe("90S");
    expect(blitz.phase2Duration).toBe("20S");
    expect(blitz.spawnMode).toBe("ALL_EMPTY_CITIES");
    expect(blitz.armyMode).toBe("ELITE_CAP");
    expect(blitz.eliteUnitCap).toBe(4);

    const grand = PRESET_DEFINITIONS.GRAND_12.config;
    expect(grand.mapSize).toBe(12);
    expect(grand.dynamicRelicCadence).toBe("EVERY_ROUND");
    expect(grand.armyMode).toBe("ELITE_CAP");
    expect(grand.eliteUnitCap).toBe(4);

    const classic = PRESET_DEFINITIONS.CLASSIC.config;
    expect(classic.armyMode).toBe("CLASSIC_CITY_LINKED");
    expect(classic.relicMode).toBe("OFF");
    expect(classic.dynamicRelicCadence).toBe("OFF");
    expect(classic.capitalIntrinsicDefense).toBe(false);

    for (const id of ["STANDARD", "BLITZ", "GRAND_12", "CLASSIC"] as const) {
      expect(MatchConfigSchema.parse(PRESET_DEFINITIONS[id].config)).toEqual(
        PRESET_DEFINITIONS[id].config,
      );
    }
  });

  it("enforces MatchConfig cross-field invariants", () => {
    // Reject customWinThreshold < 4
    expect(() =>
      resolveMatchConfig("STANDARD", {
        winCondition: "CUSTOM",
        customWinThreshold: 3,
      }),
    ).toThrow();

    // Reject customWinThreshold > totalSC (24 on Map 5)
    expect(() =>
      resolveMatchConfig("BLITZ", {
        mapSize: 5,
        winCondition: "CUSTOM",
        customWinThreshold: 25,
      }),
    ).toThrow();

    // Accept boundary values on Map 5 (4 and 24)
    expect(
      resolveMatchConfig("BLITZ", {
        mapSize: 5,
        winCondition: "CUSTOM",
        customWinThreshold: 4,
      }).customWinThreshold,
    ).toBe(4);
    expect(
      resolveMatchConfig("BLITZ", {
        mapSize: 5,
        winCondition: "CUSTOM",
        customWinThreshold: 24,
      }).customWinThreshold,
    ).toBe(24);

    // Reject customWinThreshold === null when winCondition === "CUSTOM"
    expect(() =>
      resolveMatchConfig("STANDARD", {
        winCondition: "CUSTOM",
        customWinThreshold: null,
      }),
    ).toThrow();

    // Accept null when winCondition !== "CUSTOM"
    expect(
      resolveMatchConfig("STANDARD", {
        winCondition: "ELIMINATION",
        customWinThreshold: null,
      }).customWinThreshold,
    ).toBeNull();

    // Reject afkAutoSurrenderRounds < afkExcludeDenominatorRounds
    expect(() =>
      resolveMatchConfig("STANDARD", {
        afkExcludeDenominatorRounds: 4,
        afkAutoSurrenderRounds: 3,
      }),
    ).toThrow();
  });

  it("supports strict partial updates via MatchConfigPatchSchema", () => {
    expect(MatchConfigPatchSchema.parse({ anonymous: false })).toEqual({ anonymous: false });
    expect(
      MatchConfigPatchSchema.parse({ armyMode: "ELITE_CAP", eliteUnitCap: 5 }),
    ).toEqual({ armyMode: "ELITE_CAP", eliteUnitCap: 5 });
    expect(() => MatchConfigPatchSchema.parse({ eliteUnitCap: 6 })).toThrow();
    expect(() => MatchConfigPatchSchema.parse({ unknownField: true })).toThrow();
  });

  it("defaults armyMode and eliteUnitCap when parsing legacy MatchConfig", () => {
    const { armyMode: _armyMode, eliteUnitCap: _eliteUnitCap, ...legacyConfig } =
      PRESET_DEFINITIONS.STANDARD.config;
    const parsed = MatchConfigSchema.parse(legacyConfig);
    expect(parsed.armyMode).toBe("CLASSIC_CITY_LINKED");
    expect(parsed.eliteUnitCap).toBe(4);
  });

  it("defaults myPendingBuildProvinces to [] when parsing legacy PlayerScopedMatchState", () => {
    const legacyState = {
      matchId: "00000000-0000-4000-8000-000000000001",
      roomCode: "ABC123",
      matchStatus: "ACTIVE" as const,
      currentRound: 1,
      currentPhase: "PHASE_1_ACTION" as const,
      phaseEndsAt: null,
      serverTime: "2026-01-01T00:00:00.000Z",
      config: PRESET_DEFINITIONS.STANDARD.config,
      mapMeta: {
        mapSize: 7 as const,
        mapSeed: 42,
        generatorVersion: "2.5.0",
      },
      viewerRole: "PLAYER" as const,
      myWarlordId: "DINH_BO_LINH" as const,
      myRelicBag: [],
      myOrders: [],
      myOrdersLocked: false,
      myPendingBuildDelta: 0,
      lockProgress: { lockedCount: 0, activeCount: 7 },
      drawVoteStatus: {
        activeProposal: false,
        yesVotes: 0,
        requiredVotes: 7,
        myVote: null,
      },
      stalemateCounter: 0,
      units: [],
      cities: [],
      dynamicRelicDrops: [],
      factions: [],
      chatChannels: [],
      lastRoundResolution: null,
    };

    const parsed = PlayerScopedMatchStateSchema.parse(legacyState);
    expect(parsed.myPendingBuildProvinces).toEqual([]);
  });

  it("forbids warlordId in OrderInputSchema to prevent BOPLA", () => {
    const validInput = {
      unitProvinceId: "p01",
      actionType: "ATTACK" as const,
      targetProvinceId: "p02",
      relic: null,
      orderIndex: 0,
    };
    expect(OrderInputSchema.parse(validInput)).toEqual(validInput);

    // Must reject when client tries to spoof warlordId
    expect(() =>
      OrderInputSchema.parse({
        ...validInput,
        warlordId: "DINH_BO_LINH",
      }),
    ).toThrow();

    // Full OrderSchema still requires warlordId
    expect(
      OrderSchema.parse({
        ...validInput,
        warlordId: "DINH_BO_LINH",
      }).warlordId,
    ).toBe("DINH_BO_LINH");
  });

  it("accepts null relic values in RoundResolutionSchema for Fog of Information", () => {
    const resolution = {
      roundNumber: 1,
      orders: [],
      outcomes: [],
      destroyedUnits: [],
      cityOwnershipChanges: [
        {
          provinceId: "p10",
          previousOwner: null,
          newOwner: "DINH_BO_LINH",
        },
      ],
      claimedCityRelics: [
        {
          provinceId: "p10",
          warlordId: "DINH_BO_LINH",
          relic: null,
        },
      ],
      pickedDynamicDrops: [
        {
          provinceId: "p20",
          warlordId: "PHAM_BACH_HO",
          relic: null,
        },
      ],
      spawnedDynamicDrops: [{ provinceId: "p30", spawnedRound: 1 }],
      eliminatedWarlords: [],
      stalemateCounterAfter: 0,
    };

    const parsed = RoundResolutionSchema.parse(resolution);
    expect(parsed.claimedCityRelics[0]?.relic).toBeNull();
    expect(parsed.pickedDynamicDrops[0]?.relic).toBeNull();
  });
});
