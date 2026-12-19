import {
  compareAscii,
  type ActionType,
  type CoreGameState,
  type OrderValidationResult,
  type RelicPathValidationInput,
  type RelicPluginHooks,
  type RelicType,
  type WarlordId,
} from "../contracts/index.js";
import { buildMapGraphIndex } from "../map-engine/index.js";

function fail(
  input: Pick<RelicPathValidationInput, "unitProvinceId" | "targetProvinceId">,
  reasonCode: OrderValidationResult["reasonCode"],
): OrderValidationResult {
  return {
    valid: false,
    unitProvinceId: input.unitProvinceId,
    targetProvinceId: input.targetProvinceId,
    reasonCode,
  };
}

function ok(
  input: Pick<RelicPathValidationInput, "unitProvinceId" | "targetProvinceId">,
): OrderValidationResult {
  return {
    valid: true,
    unitProvinceId: input.unitProvinceId,
    targetProvinceId: input.targetProvinceId,
    reasonCode: "OK",
  };
}

/**
 * Shared path & order validator used identically by Frontend (movement dots)
 * and Backend (anti-cheat adjudicator).
 * Depends ONLY on `RelicPluginHooks` from `contracts` (never imports `relic-system`).
 */
export function validatePath(
  input: RelicPathValidationInput,
  hooks: RelicPluginHooks,
): OrderValidationResult {
  const { state, warlordId, unitProvinceId, actionType, targetProvinceId, relic } = input;

  if (state.eliminatedWarlords.includes(warlordId)) {
    return fail(input, "NOT_OWNER");
  }

  const unitByProvince = new Map<string, WarlordId>(
    state.units.map((u) => [u.provinceId, u.warlordId]),
  );

  const originOwner = unitByProvince.get(unitProvinceId);
  if (originOwner === undefined) {
    return fail(input, "NO_UNIT_AT_ORIGIN");
  }
  if (originOwner !== warlordId) {
    return fail(input, "NOT_OWNER");
  }

  if (relic !== null) {
    return hooks.validatePath(input);
  }

  const graph = buildMapGraphIndex(state.map);
  if (!graph.provinceById.has(targetProvinceId)) {
    return fail(input, "OUT_OF_RANGE");
  }

  if (actionType === "ATTACK") {
    const isAdjacentLand = graph.landAdj.get(unitProvinceId)?.has(targetProvinceId) ?? false;
    return isAdjacentLand ? ok(input) : fail(input, "OUT_OF_RANGE");
  }

  // DEFEND without relic: self-defend OR adjacent land province with a unit
  if (targetProvinceId === unitProvinceId) {
    return ok(input);
  }

  const isAdjacentLand = graph.landAdj.get(unitProvinceId)?.has(targetProvinceId) ?? false;
  if (isAdjacentLand && unitByProvince.has(targetProvinceId)) {
    return ok(input);
  }

  return fail(input, "OUT_OF_RANGE");
}

/**
 * Returns all valid target province IDs for a given unit/action/relic combination.
 * Used directly by Frontend SVG board to render legal movement dots.
 */
export function getValidTargets(
  state: CoreGameState,
  warlordId: WarlordId,
  unitProvinceId: string,
  actionType: ActionType,
  relic: RelicType | null,
  hooks: RelicPluginHooks,
): string[] {
  if (state.eliminatedWarlords.includes(warlordId)) {
    return [];
  }

  const unitByProvince = new Map<string, WarlordId>(
    state.units.map((u) => [u.provinceId, u.warlordId]),
  );
  if (unitByProvince.get(unitProvinceId) !== warlordId) {
    return [];
  }

  const graph = buildMapGraphIndex(state.map);
  const targets: string[] = [];

  if (relic === null) {
    const adjacentLand = graph.landAdj.get(unitProvinceId);
    if (actionType === "ATTACK") {
      if (adjacentLand) {
        for (const tid of adjacentLand) {
          if (graph.provinceById.has(tid)) {
            targets.push(tid);
          }
        }
      }
    } else {
      if (graph.provinceById.has(unitProvinceId)) {
        targets.push(unitProvinceId);
      }
      if (adjacentLand) {
        for (const tid of adjacentLand) {
          if (tid !== unitProvinceId && graph.provinceById.has(tid) && unitByProvince.has(tid)) {
            targets.push(tid);
          }
        }
      }
    }
    return targets.sort(compareAscii);
  }

  if (hooks.getValidTargets) {
    return [
      ...hooks.getValidTargets({
        state,
        warlordId,
        unitProvinceId,
        actionType,
        relic,
      }),
    ].sort(compareAscii);
  }

  for (const province of state.map.provinces) {
    const res = hooks.validatePath({
      state,
      warlordId,
      unitProvinceId,
      actionType,
      targetProvinceId: province.id,
      relic,
    });
    if (res.valid) {
      targets.push(province.id);
    }
  }
  return targets.sort(compareAscii);
}
