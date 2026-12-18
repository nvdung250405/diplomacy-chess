import type { CoreGameState, UnitState, WarlordId } from "../contracts/index.js";
import { bfsGraph, buildMapGraphIndex } from "../map-engine/index.js";

/**
 * Returns cityCount - unitCount for a warlord:
 * > 0: allowed to spawn units
 * < 0: must disband units
 * = 0: balanced
 */
export function getPendingBuildDelta(state: CoreGameState, warlordId: WarlordId): number {
  if (state.eliminatedWarlords.includes(warlordId)) return 0;
  const cityCount = state.cities.filter((c) => c.ownerWarlordId === warlordId).length;
  const unitCount = state.units.filter((u) => u.warlordId === warlordId).length;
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

  return valid.sort((a, b) => a.localeCompare(b));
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

    return a.localeCompare(b);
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
    return a.localeCompare(b);
  });

  return sorted.slice(0, Math.min(required, sorted.length));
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

  for (const wl of [...allWarlords].sort((a, b) => a.localeCompare(b))) {
    if (state.eliminatedWarlords.includes(wl)) continue;
    const delta = getPendingBuildDelta(state, wl);
    if (delta === 0) continue;

    const submitted = submissions[wl];
    const isValid = submitted ? validateBuildDisband(state, wl, submitted).valid : false;

    if (delta > 0) {
      const chosen = isValid && submitted ? submitted : computeAutoBuildProvinces(state, wl);
      for (const pid of chosen) {
        if (!unitByProvince.has(pid)) {
          unitByProvince.set(pid, { provinceId: pid, warlordId: wl });
        }
      }
    } else {
      const chosen = isValid && submitted ? submitted : computeAutoDisbandProvinces(state, wl);
      for (const pid of chosen) {
        const existing = unitByProvince.get(pid);
        if (existing && existing.warlordId === wl) {
          unitByProvince.delete(pid);
        }
      }
    }
  }

  const nextUnits = [...unitByProvince.values()].sort((a, b) =>
    a.provinceId.localeCompare(b.provinceId),
  );

  return {
    ...state,
    units: nextUnits,
  };
}
