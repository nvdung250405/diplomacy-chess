import {
  compareAscii,
  type CoreGameState,
  type Order,
  type UnitState,
  type WarlordId,
} from "../contracts/index.js";
import { bfsGraph, buildMapGraphIndex } from "../map-engine/index.js";

/**
 * Returns pending build/disband delta for a warlord:
 * > 0: allowed to spawn units
 * < 0: must disband units
 * = 0: balanced (or eliminated / no valid spawn in ELITE_CAP)
 *
 * Modes:
 * - CLASSIC_CITY_LINKED (default): cityCount - unitCount
 * - ELITE_CAP: at most 1 spawn per round while unitCount < eliteUnitCap and a valid empty city exists; never disbands
 */
export function getPendingBuildDelta(state: CoreGameState, warlordId: WarlordId): number {
  if (state.eliminatedWarlords.includes(warlordId)) return 0;

  const unitCount = state.units.filter((u) => u.warlordId === warlordId).length;
  if (state.config.armyMode === "ELITE_CAP") {
    const missing = Math.max(0, state.config.eliteUnitCap - unitCount);
    if (missing === 0) return 0;
    const validSpawns = getValidSpawnProvinces(state, warlordId);
    if (validSpawns.length === 0) return 0;
    return Math.min(1, missing);
  }

  const cityCount = state.cities.filter((c) => c.ownerWarlordId === warlordId).length;
  return cityCount - unitCount;
}

/**
 * Returns empty cities where the warlord is allowed to spawn new units:
 * - HOME_CITIES_ONLY (default): only the warlord's 3 original home cities currently owned & empty
 * - ALL_EMPTY_CITIES: any city currently owned & empty
 */
export function getValidSpawnProvinces(state: CoreGameState, warlordId: WarlordId): string[] {
  const occupied = new Set(state.units.map((u) => u.provinceId));
  const ownedCities = new Set(
    state.cities.filter((c) => c.ownerWarlordId === warlordId).map((c) => c.provinceId),
  );

  const valid = state.map.provinces
    .filter((p) => {
      if (!ownedCities.has(p.id)) return false;
      if (occupied.has(p.id)) return false;
      if (state.config.spawnMode === "HOME_CITIES_ONLY") {
        return p.homeFaction === warlordId && (p.sc === "capital" || p.sc === "home");
      }
      return p.sc === "capital" || p.sc === "home" || p.sc === "neutral";
    })
    .map((p) => p.id);

  return valid.sort(compareAscii);
}

export interface BuildDisbandValidationResult {
  readonly valid: boolean;
  readonly reason: string | null;
}

export function validateBuildDisband(
  state: CoreGameState,
  warlordId: WarlordId,
  provinceIds: readonly string[],
): BuildDisbandValidationResult {
  const delta = getPendingBuildDelta(state, warlordId);
  const uniqueIds = new Set(provinceIds);
  if (uniqueIds.size !== provinceIds.length) {
    return { valid: false, reason: "Duplicate province IDs are not allowed." };
  }

  if (delta === 0) {
    return provinceIds.length === 0
      ? { valid: true, reason: null }
      : { valid: false, reason: "No pending build or disband for this warlord." };
  }

  if (delta > 0) {
    const validSpawns = new Set(getValidSpawnProvinces(state, warlordId));
    const maxAllowed = Math.min(delta, validSpawns.size);
    if (provinceIds.length !== maxAllowed) {
      return {
        valid: false,
        reason: `Expected exactly ${maxAllowed} spawn province(s), got ${provinceIds.length}.`,
      };
    }
    for (const pid of provinceIds) {
      if (!validSpawns.has(pid)) {
        return { valid: false, reason: `Province ${pid} is not a valid spawn location.` };
      }
    }
    return { valid: true, reason: null };
  }

  // delta < 0: disband
  const requiredDisbands = Math.abs(delta);
  if (provinceIds.length !== requiredDisbands) {
    return {
      valid: false,
      reason: `Expected exactly ${requiredDisbands} unit(s) to disband, got ${provinceIds.length}.`,
    };
  }
  const ownUnits = new Set(
    state.units.filter((u) => u.warlordId === warlordId).map((u) => u.provinceId),
  );
  for (const pid of provinceIds) {
    if (!ownUnits.has(pid)) {
      return { valid: false, reason: `No unit of ${warlordId} at province ${pid}.` };
    }
  }
  return { valid: true, reason: null };
}

/**
 * Validates a partial draft selection during Phase 1 (0 .. requiredCount unique valid provinces).
 * Allows toggling back to `[]` or picking a subset before Phase 1 locks/resolves.
 */
export function validatePartialBuildSelection(
  state: CoreGameState,
  warlordId: WarlordId,
  provinceIds: readonly string[],
): BuildDisbandValidationResult {
  const delta = getPendingBuildDelta(state, warlordId);
  const uniqueIds = new Set(provinceIds);
  if (uniqueIds.size !== provinceIds.length) {
    return { valid: false, reason: "Duplicate province IDs are not allowed." };
  }

  if (delta === 0) {
    return provinceIds.length === 0
      ? { valid: true, reason: null }
      : { valid: false, reason: "No pending build or disband for this warlord." };
  }

  if (delta > 0) {
    const validSpawns = new Set(getValidSpawnProvinces(state, warlordId));
    const maxAllowed = Math.min(delta, validSpawns.size);
    if (provinceIds.length > maxAllowed) {
      return {
        valid: false,
        reason: `Expected at most ${maxAllowed} spawn province(s), got ${provinceIds.length}.`,
      };
    }
    for (const pid of provinceIds) {
      if (!validSpawns.has(pid)) {
        return { valid: false, reason: `Province ${pid} is not a valid spawn location.` };
      }
    }
    return { valid: true, reason: null };
  }

  // delta < 0: disband
  const ownUnits = new Set(
    state.units.filter((u) => u.warlordId === warlordId).map((u) => u.provinceId),
  );
  const maxAllowed = Math.min(Math.abs(delta), ownUnits.size);
  if (provinceIds.length > maxAllowed) {
    return {
      valid: false,
      reason: `Expected at most ${maxAllowed} unit(s) to disband, got ${provinceIds.length}.`,
    };
  }
  for (const pid of provinceIds) {
    if (!ownUnits.has(pid)) {
      return { valid: false, reason: `No unit of ${warlordId} at province ${pid}.` };
    }
  }
  return { valid: true, reason: null };
}

/**
 * Automatic spawn selection when Phase 2 timer expires (GDD v7.6 section 4.5):
 * 1. Capital first (if owned & empty)
 * 2. Remaining valid spawn cities nearest to any enemy unit (BFS on landAdj)
 * 3. Tie-break by ascending province ID
 */
export function computeAutoBuildProvinces(state: CoreGameState, warlordId: WarlordId): string[] {
  const delta = getPendingBuildDelta(state, warlordId);
  if (delta <= 0) return [];

  const validSpawns = getValidSpawnProvinces(state, warlordId);
  const count = Math.min(delta, validSpawns.length);
  if (count === 0) return [];

  const graph = buildMapGraphIndex(state.map);
  const enemyUnits = state.units
    .filter((u) => u.warlordId !== warlordId)
    .map((u) => u.provinceId);
  const distToEnemy = bfsGraph(graph.landAdj, enemyUnits);

  const sorted = [...validSpawns].sort((a, b) => {
    const provA = graph.provinceById.get(a);
    const provB = graph.provinceById.get(b);
    const isCapA = provA?.sc === "capital" && provA.homeFaction === warlordId ? 1 : 0;
    const isCapB = provB?.sc === "capital" && provB.homeFaction === warlordId ? 1 : 0;
    if (isCapA !== isCapB) return isCapB - isCapA;

    const dA = distToEnemy.get(a) ?? Infinity;
    const dB = distToEnemy.get(b) ?? Infinity;
    if (dA !== dB) return dA - dB;

    return compareAscii(a, b);
  });

  return sorted.slice(0, count);
}

/**
 * Automatic disband selection when Phase 2 timer expires (GDD v7.6 section 4.5):
 * Removes units farthest from any city owned by that warlord (BFS on landAdj),
 * tie-breaking by ascending province ID.
 */
export function computeAutoDisbandProvinces(state: CoreGameState, warlordId: WarlordId): string[] {
  const delta = getPendingBuildDelta(state, warlordId);
  if (delta >= 0) return [];

  const required = Math.abs(delta);
  const ownUnits = state.units
    .filter((u) => u.warlordId === warlordId)
    .map((u) => u.provinceId);
  const ownCities = state.cities
    .filter((c) => c.ownerWarlordId === warlordId)
    .map((c) => c.provinceId);

  const graph = buildMapGraphIndex(state.map);
  const distFromOwnCities = bfsGraph(graph.landAdj, ownCities);

  const sorted = [...ownUnits].sort((a, b) => {
    const dA = distFromOwnCities.get(a) ?? Infinity;
    const dB = distFromOwnCities.get(b) ?? Infinity;
    if (dA !== dB) return dB - dA;
    return compareAscii(a, b);
  });

  return sorted.slice(0, Math.min(required, sorted.length));
}

function resolveChosenProvinces(
  state: CoreGameState,
  warlordId: WarlordId,
  delta: number,
  submitted: readonly string[] | undefined,
): string[] {
  const autoPicks =
    delta > 0
      ? computeAutoBuildProvinces(state, warlordId)
      : computeAutoDisbandProvinces(state, warlordId);

  if (!submitted || submitted.length === 0) {
    return autoPicks;
  }

  const partialCheck = validatePartialBuildSelection(state, warlordId, submitted);
  if (!partialCheck.valid) {
    return autoPicks;
  }

  const requiredCount = autoPicks.length;
  if (submitted.length >= requiredCount) {
    return [...submitted];
  }

  const chosen = [...submitted];
  const chosenSet = new Set(chosen);
  for (const pid of autoPicks) {
    if (chosen.length >= requiredCount) break;
    if (!chosenSet.has(pid)) {
      chosen.push(pid);
      chosenSet.add(pid);
    }
  }
  return chosen;
}

export function applyBuildDisband(
  state: CoreGameState,
  submissions: Partial<Record<WarlordId, readonly string[]>>,
): CoreGameState {
  const unitByProvince = new Map<string, UnitState>(
    state.units.map((u) => [u.provinceId, { ...u }]),
  );

  const allWarlords = new Set<WarlordId>();
  for (const u of state.units) allWarlords.add(u.warlordId);
  for (const c of state.cities) {
    if (c.ownerWarlordId !== null) allWarlords.add(c.ownerWarlordId);
  }

  for (const wl of [...allWarlords].sort(compareAscii)) {
    if (state.eliminatedWarlords.includes(wl)) continue;
    const delta = getPendingBuildDelta(state, wl);
    if (delta === 0) continue;

    const chosen = resolveChosenProvinces(state, wl, delta, submissions[wl]);

    if (delta > 0) {
      for (const pid of chosen) {
        if (!unitByProvince.has(pid)) {
          unitByProvince.set(pid, { provinceId: pid, warlordId: wl });
        }
      }
    } else {
      for (const pid of chosen) {
        const existing = unitByProvince.get(pid);
        if (existing && existing.warlordId === wl) {
          unitByProvince.delete(pid);
        }
      }
    }
  }

  const nextUnits = [...unitByProvince.values()].sort((a, b) =>
    compareAscii(a.provinceId, b.provinceId),
  );

  return {
    ...state,
    units: nextUnits,
  };
}

export interface PreAdjudicationBuildsResult {
  readonly stateAfterBuild: CoreGameState;
  readonly filteredOrders: Order[];
  readonly spawnedUnits: UnitState[];
  readonly disbandedUnits: UnitState[];
}

/**
 * Applies pending builds/disbands before Phase 2 adjudication (unified Phase 1 flow):
 * 1. Keeps valid partial selections and deterministically auto-fills remaining slots without duplicates.
 * 2. Computes spawned and disbanded units by comparing state before and after.
 * 3. Removes orders belonging to disbanded units AND newly spawned units (so newly spawned units
 *    default to SELF_DEFEND and hold their city for 1 round).
 */
export function applyPreAdjudicationBuilds(
  state: CoreGameState,
  submissions: Partial<Record<WarlordId, readonly string[]>>,
  orders: readonly Order[],
): PreAdjudicationBuildsResult {
  const stateAfterBuild = applyBuildDisband(state, submissions);

  const beforeByProvince = new Map<string, UnitState>(
    state.units.map((u) => [u.provinceId, u]),
  );
  const afterByProvince = new Map<string, UnitState>(
    stateAfterBuild.units.map((u) => [u.provinceId, u]),
  );

  const spawnedUnits: UnitState[] = [];
  for (const unit of stateAfterBuild.units) {
    if (!beforeByProvince.has(unit.provinceId)) {
      spawnedUnits.push({ ...unit });
    }
  }
  spawnedUnits.sort((a, b) => compareAscii(a.provinceId, b.provinceId));

  const disbandedUnits: UnitState[] = [];
  for (const unit of state.units) {
    if (!afterByProvince.has(unit.provinceId)) {
      disbandedUnits.push({ ...unit });
    }
  }
  disbandedUnits.sort((a, b) => compareAscii(a.provinceId, b.provinceId));

  const blockedOrigins = new Set<string>();
  for (const unit of spawnedUnits) blockedOrigins.add(unit.provinceId);
  for (const unit of disbandedUnits) blockedOrigins.add(unit.provinceId);

  // Under GDD v8.0 (IDLE = 0/0), explicitly assign SELF_DEFEND (1 DEF) to newly spawned units
  // so they hold their city for 1 round immediately after spawning.
  const spawnedDefendOrders: Order[] = spawnedUnits.map((unit) => ({
    warlordId: unit.warlordId,
    unitProvinceId: unit.provinceId,
    actionType: "DEFEND",
    targetProvinceId: unit.provinceId,
    relic: null,
    orderIndex: 0,
  }));

  const filteredOrders = [
    ...orders.filter((order) => !blockedOrigins.has(order.unitProvinceId)),
    ...spawnedDefendOrders,
  ];

  return {
    stateAfterBuild,
    filteredOrders,
    spawnedUnits,
    disbandedUnits,
  };
}
