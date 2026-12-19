import {
  compareAscii,
  type CityOwnershipState,
  type DynamicRelicDropPoint,
  type OrderValidationResult,
  type RelicPathValidationInput,
  type RelicPluginHooks,
  type RelicPostResolveInput,
  type RelicPostResolveResult,
  type RelicStrengthInput,
  type RelicType,
  type WarlordId,
} from "../contracts/index.js";
import { bfsGraph, buildMapGraphIndex, getCrossbowReachable } from "../map-engine/index.js";

const ALL_RELICS: readonly RelicType[] = ["IRON_HORSE", "MAGIC_CROSSBOW", "CO_LOA_SEAL"] as const;

function rollRelic(rng: () => number): RelicType {
  const idx = Math.floor(rng() * ALL_RELICS.length);
  const clamped = Math.max(0, Math.min(ALL_RELICS.length - 1, idx));
  return ALL_RELICS[clamped] ?? "IRON_HORSE";
}

function invalidResult(
  input: RelicPathValidationInput,
  reasonCode: OrderValidationResult["reasonCode"],
): OrderValidationResult {
  return {
    valid: false,
    unitProvinceId: input.unitProvinceId,
    targetProvinceId: input.targetProvinceId,
    reasonCode,
  };
}

function okResult(input: RelicPathValidationInput): OrderValidationResult {
  return {
    valid: true,
    unitProvinceId: input.unitProvinceId,
    targetProvinceId: input.targetProvinceId,
    reasonCode: "OK",
  };
}

function shouldSpawnDynamicDrop(
  relicMode: RelicPostResolveInput["previousState"]["config"]["relicMode"],
  cadence: RelicPostResolveInput["previousState"]["config"]["dynamicRelicCadence"],
  roundNumber: number,
): boolean {
  if (relicMode !== "FULL") return false;
  if (cadence === "EVERY_ROUND") return true;
  if (cadence === "EVERY_2_ROUNDS") return roundNumber % 2 === 1;
  return false;
}

function hasValidIronHorseBuffer(
  landAdj: ReadonlyMap<string, ReadonlySet<string>>,
  unitByProvince: ReadonlyMap<string, WarlordId>,
  warlordId: WarlordId,
  originNbrs: ReadonlySet<string> | undefined,
  targetProvinceId: string,
): boolean {
  const targetNbrs = landAdj.get(targetProvinceId);
  if (!originNbrs || !targetNbrs) return false;
  for (const mid of originNbrs) {
    if (!targetNbrs.has(mid)) continue;
    const midOwner = unitByProvince.get(mid);
    if (midOwner === undefined || midOwner === warlordId) {
      return true;
    }
  }
  return false;
}

/**
 * Full Mythic Relics plugin implementing GDD v7.6 sections 6.1, 6.2 & 6.3.
 */
export const FullRelicPlugin: RelicPluginHooks = {
  name: "full-relic",

  validatePath(input: RelicPathValidationInput): OrderValidationResult {
    const { state, warlordId, unitProvinceId, actionType, targetProvinceId, relic } = input;

    if (relic === null) {
      return okResult(input);
    }

    if (state.config.relicMode === "OFF") {
      return invalidResult(input, "INVALID_RELIC_PAIR");
    }

    // 2x3 action-relic matrix: forbid CO_LOA_SEAL + ATTACK and MAGIC_CROSSBOW + DEFEND
    if (
      (relic === "CO_LOA_SEAL" && actionType === "ATTACK") ||
      (relic === "MAGIC_CROSSBOW" && actionType === "DEFEND")
    ) {
      return invalidResult(input, "INVALID_RELIC_PAIR");
    }

    const bag = state.relicBags[warlordId] ?? [];
    if (!bag.includes(relic)) {
      return invalidResult(input, "RELIC_NOT_OWNED");
    }

    const graph = buildMapGraphIndex(state.map);
    if (!graph.provinceById.has(targetProvinceId)) {
      return invalidResult(input, "OUT_OF_RANGE");
    }

    const unitByProvince = new Map<string, WarlordId>(
      state.units.map((u) => [u.provinceId, u.warlordId]),
    );

    if (relic === "IRON_HORSE") {
      // Shortest path in land-only graph must be STRICTLY equal to 2 (Case 36)
      const landDist = bfsGraph(graph.landAdj, [unitProvinceId], 2);
      if (landDist.get(targetProvinceId) !== 2) {
        return invalidResult(input, "OUT_OF_RANGE");
      }

      // Reinforce (DEFEND) requires a unit at target in the start-of-round snapshot
      if (actionType === "DEFEND" && !unitByProvince.has(targetProvinceId)) {
        return invalidResult(input, "OUT_OF_RANGE");
      }

      // Must exist at least 1 shortest path origin -> mid -> target with empty or friendly buffer (Case 37)
      const originNbrs = graph.landAdj.get(unitProvinceId);
      if (!hasValidIronHorseBuffer(graph.landAdj, unitByProvince, warlordId, originNbrs, targetProvinceId)) {
        return invalidResult(input, "BLOCKED_BUFFER");
      }

      return okResult(input);
    }

    if (relic === "MAGIC_CROSSBOW") {
      // Must be within weighted crossbow cost <= 2 (directLand=1, bridgeOnly/riverOnly=2)
      const reach = getCrossbowReachable(graph, unitProvinceId);
      if (!reach.cost1.has(targetProvinceId) && !reach.cost2.has(targetProvinceId)) {
        return invalidResult(input, "OUT_OF_RANGE");
      }

      // Crossbow cannot target a province occupied by a friendly unit at start of round (Case 38)
      if (unitByProvince.get(targetProvinceId) === warlordId) {
        return invalidResult(input, "SELF_CROSSBOW_FORBIDDEN");
      }

      return okResult(input);
    }

    // CO_LOA_SEAL + DEFEND
    if (targetProvinceId === unitProvinceId) {
      return okResult(input);
    }

    const isAdjacentLand = graph.landAdj.get(unitProvinceId)?.has(targetProvinceId) ?? false;
    if (isAdjacentLand && unitByProvince.has(targetProvinceId)) {
      return okResult(input);
    }

    return invalidResult(input, "OUT_OF_RANGE");
  },

  getValidTargets(input: Omit<RelicPathValidationInput, "targetProvinceId">): string[] {
    const { state, warlordId, unitProvinceId, actionType, relic } = input;

    if (relic === null || state.config.relicMode === "OFF") {
      return [];
    }

    if (
      (relic === "CO_LOA_SEAL" && actionType === "ATTACK") ||
      (relic === "MAGIC_CROSSBOW" && actionType === "DEFEND")
    ) {
      return [];
    }

    const bag = state.relicBags[warlordId] ?? [];
    if (!bag.includes(relic)) {
      return [];
    }

    const graph = buildMapGraphIndex(state.map);
    const unitByProvince = new Map<string, WarlordId>(
      state.units.map((u) => [u.provinceId, u.warlordId]),
    );
    const targets: string[] = [];

    if (relic === "IRON_HORSE") {
      const landDist = bfsGraph(graph.landAdj, [unitProvinceId], 2);
      const originNbrs = graph.landAdj.get(unitProvinceId);
      if (originNbrs) {
        for (const [tid, dist] of landDist.entries()) {
          if (dist !== 2) continue;
          if (!graph.provinceById.has(tid)) continue;
          if (actionType === "DEFEND" && !unitByProvince.has(tid)) continue;
          if (hasValidIronHorseBuffer(graph.landAdj, unitByProvince, warlordId, originNbrs, tid)) {
            targets.push(tid);
          }
        }
      }
      return targets.sort(compareAscii);
    }

    if (relic === "MAGIC_CROSSBOW") {
      const reach = getCrossbowReachable(graph, unitProvinceId);
      for (const tid of reach.cost1) {
        if (!graph.provinceById.has(tid)) continue;
        if (unitByProvince.get(tid) === warlordId) continue;
        targets.push(tid);
      }
      for (const tid of reach.cost2) {
        if (!graph.provinceById.has(tid)) continue;
        if (unitByProvince.get(tid) === warlordId) continue;
        targets.push(tid);
      }
      return targets.sort(compareAscii);
    }

    // CO_LOA_SEAL + DEFEND
    if (graph.provinceById.has(unitProvinceId)) {
      targets.push(unitProvinceId);
    }
    const adjacentLand = graph.landAdj.get(unitProvinceId);
    if (adjacentLand) {
      for (const tid of adjacentLand) {
        if (tid !== unitProvinceId && graph.provinceById.has(tid) && unitByProvince.has(tid)) {
          targets.push(tid);
        }
      }
    }
    return targets.sort(compareAscii);
  },

  computeStrength(input: RelicStrengthInput): number {
    const { order, role, isCut } = input;
    if (order.relic !== "CO_LOA_SEAL" || order.actionType !== "DEFEND") {
      return 0;
    }

    // Self-defend (including support that was cut back to self-defend, Case 27)
    if (role === "DEFEND_SELF") {
      return 1;
    }

    // Support only grants +1 if NOT cut
    if (role === "DEFEND_SUPPORT" && !isCut) {
      return 1;
    }

    return 0;
  },

  postResolve(input: RelicPostResolveInput): RelicPostResolveResult {
    const { previousState, nextUnits, nextCities, outcomes, rng } = input;
    const { config } = previousState;

    // 1. Copy relic bags and consume every relic attached to a valid order
    const bags = new Map<WarlordId, RelicType[]>();
    for (const [wl, bag] of Object.entries(previousState.relicBags) as [
      WarlordId,
      readonly RelicType[] | undefined,
    ][]) {
      if (bag) bags.set(wl, [...bag]);
    }

    for (const outcome of outcomes) {
      if (outcome.order.relic === null) continue;
      const isInvalid = input.invalidOrderOrigins
        ? input.invalidOrderOrigins.has(outcome.order.unitProvinceId)
        : outcome.status === "INVALID_FALLBACK";
      if (isInvalid) continue;
      const wlBag = bags.get(outcome.order.warlordId);
      if (!wlBag) continue;
      const idx = wlBag.indexOf(outcome.order.relic);
      if (idx >= 0) {
        wlBag.splice(idx, 1);
      }
    }

    // 2. Determine which provinces were genuinely entered this round by surviving units
    const nextUnitByProvince = new Map<string, WarlordId>(
      nextUnits.map((u) => [u.provinceId, u.warlordId]),
    );
    const newlyEntered = new Map<string, WarlordId>();
    if (input.newlyEnteredProvinces) {
      for (const [pid, wl] of input.newlyEnteredProvinces.entries()) {
        if (nextUnitByProvince.get(pid) === wl) {
          newlyEntered.set(pid, wl);
        }
      }
    } else {
      for (const outcome of outcomes) {
        const dest = outcome.movedTo;
        if (
          dest !== null &&
          dest !== outcome.order.unitProvinceId &&
          nextUnitByProvince.get(dest) === outcome.order.warlordId
        ) {
          newlyEntered.set(dest, outcome.order.warlordId);
        }
      }
    }

    const sortedEnteredProvinces = [...newlyEntered.keys()].sort(compareAscii);

    // 3. Process fixed city relics (only when relicClaimed === false and unit newly entered)
    const cityMap = new Map<string, CityOwnershipState>(
      nextCities.map((c) => [c.provinceId, { ...c }]),
    );
    const claimedCityRelics: { provinceId: string; warlordId: WarlordId; relic: RelicType }[] = [];

    if (config.relicMode !== "OFF") {
      for (const pid of sortedEnteredProvinces) {
        const wl = newlyEntered.get(pid);
        const city = cityMap.get(pid);
        if (!wl || !city || city.relicClaimed) continue;

        const wlBag = bags.get(wl) ?? [];
        if (wlBag.length >= config.relicBagCapacity) continue;

        const relic =
          previousState.presetCityRelics?.[pid] ?? city.revealedRelic ?? rollRelic(rng);
        wlBag.push(relic);
        bags.set(wl, wlBag);
        cityMap.set(pid, {
          ...city,
          relicClaimed: true,
          revealedRelic: null,
        });
        claimedCityRelics.push({ provinceId: pid, warlordId: wl, relic });
      }
    }

    // 4. Process dynamic drop pickups (only when unit newly entered and bag has room)
    const dropMap = new Map<string, DynamicRelicDropPoint>(
      previousState.dynamicRelicDrops.map((d) => [d.provinceId, { ...d }]),
    );
    const pickedDynamicDrops: { provinceId: string; warlordId: WarlordId; relic: RelicType }[] = [];

    for (const pid of sortedEnteredProvinces) {
      const wl = newlyEntered.get(pid);
      const drop = dropMap.get(pid);
      if (!wl || !drop) continue;

      const wlBag = bags.get(wl) ?? [];
      if (wlBag.length >= config.relicBagCapacity) continue;

      const relic = rollRelic(rng);
      wlBag.push(relic);
      bags.set(wl, wlBag);
      dropMap.delete(pid);
      pickedDynamicDrops.push({ provinceId: pid, warlordId: wl, relic });
    }

    // 5. Spawn new dynamic drop point at end of Phase 2 via Multi-source BFS
    const remainingDrops = [...dropMap.values()].sort((a, b) =>
      compareAscii(a.provinceId, b.provinceId),
    );
    const spawnedDynamicDrops: DynamicRelicDropPoint[] = [];

    if (
      shouldSpawnDynamicDrop(
        config.relicMode,
        config.dynamicRelicCadence,
        previousState.roundNumber,
      ) &&
      remainingDrops.length < config.maxActiveRelicDrops
    ) {
      const graph = buildMapGraphIndex(previousState.map);
      const occupiedIds = [...nextUnitByProvince.keys()];
      const existingDropIds = remainingDrops.map((d) => d.provinceId);

      const distFromUnits = bfsGraph(graph.landAdj, occupiedIds);
      const distFromDrops =
        existingDropIds.length > 0 ? bfsGraph(graph.landAdj, existingDropIds) : null;

      const candidates = previousState.map.provinces
        .filter(
          (p) => p.sc === "none" && !nextUnitByProvince.has(p.id) && !dropMap.has(p.id),
        )
        .sort((a, b) => compareAscii(a.id, b.id));

      let bestPid: string | null = null;
      let bestUnitDist = -1;
      let bestDropDist = -1;

      for (const p of candidates) {
        const uDist = distFromUnits.get(p.id) ?? Infinity;
        const dDist = distFromDrops ? (distFromDrops.get(p.id) ?? Infinity) : 0;

        if (
          uDist > bestUnitDist ||
          (uDist === bestUnitDist && dDist > bestDropDist)
        ) {
          bestUnitDist = uDist;
          bestDropDist = dDist;
          bestPid = p.id;
        }
      }

      if (bestPid !== null) {
        const spawned: DynamicRelicDropPoint = {
          provinceId: bestPid,
          spawnedRound: previousState.roundNumber,
        };
        remainingDrops.push(spawned);
        remainingDrops.sort((a, b) => compareAscii(a.provinceId, b.provinceId));
        spawnedDynamicDrops.push(spawned);
      }
    }

    const updatedBags: Partial<Record<WarlordId, readonly RelicType[]>> = {};
    for (const [wl, bag] of bags.entries()) {
      updatedBags[wl] = bag;
    }

    const updatedCities = nextCities.map((c) => cityMap.get(c.provinceId) ?? c);

    return {
      relicBags: updatedBags,
      cities: updatedCities,
      dynamicRelicDrops: remainingDrops,
      claimedCityRelics,
      pickedDynamicDrops,
      spawnedDynamicDrops,
    };
  },
};
