import type {
  OrderValidationResult,
  RelicPathValidationInput,
  RelicPluginHooks,
  RelicPostResolveInput,
  RelicPostResolveResult,
  RelicStrengthInput,
} from "../contracts/index.js";

export const RELIC_SYSTEM_MODULE = "relic-system" as const;

/**
 * Classic mode plugin (no relics allowed, no relic strength bonus, no drops).
 */
export const NoOpRelicPlugin: RelicPluginHooks = {
  name: "no-op",

  validatePath(input: RelicPathValidationInput): OrderValidationResult {
    if (input.relic !== null) {
      return {
        valid: false,
        unitProvinceId: input.unitProvinceId,
        targetProvinceId: input.targetProvinceId,
        reasonCode: "INVALID_RELIC_PAIR",
      };
    }

    return {
      valid: true,
      unitProvinceId: input.unitProvinceId,
      targetProvinceId: input.targetProvinceId,
      reasonCode: "OK",
    };
  },

  computeStrength(_input: RelicStrengthInput): number {
    return 0;
  },

  postResolve(input: RelicPostResolveInput): RelicPostResolveResult {
    return {
      relicBags: input.previousState.relicBags,
      cities: input.nextCities,
      dynamicRelicDrops: input.previousState.dynamicRelicDrops,
      claimedCityRelics: [],
      pickedDynamicDrops: [],
      spawnedDynamicDrops: [],
    };
  },
};
