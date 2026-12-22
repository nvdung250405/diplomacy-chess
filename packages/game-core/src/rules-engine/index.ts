import type { RelicPluginHooks } from "../contracts/index.js";

export const RULES_ENGINE_MODULE = "rules-engine" as const;

export function createRulesContext(hooks: RelicPluginHooks): {
  module: typeof RULES_ENGINE_MODULE;
  relicPluginName: string;
} {
  return {
    module: RULES_ENGINE_MODULE,
    relicPluginName: hooks.name,
  };
}

export { validatePath, getValidTargets } from "./validate-path.js";
export { computeDefenseStrength, isCapitalIntrinsicActive } from "./compute-strength.js";
export {
  resolveOrders,
  type ResolveOrdersInput,
  type ResolveOrdersOutput,
} from "./adjudicator.js";
export {
  getPendingBuildDelta,
  getValidSpawnProvinces,
  validateBuildDisband,
  validatePartialBuildSelection,
  computeAutoBuildProvinces,
  computeAutoDisbandProvinces,
  applyBuildDisband,
  applyPreAdjudicationBuilds,
  type BuildDisbandValidationResult,
  type PreAdjudicationBuildsResult,
} from "./build-disband.js";
