import {
  compareAscii,
  type CityOwnershipChange,
  type CityOwnershipState,
  type CoreGameState,
  type MapProvince,
  type Order,
  type OrderResolutionOutcome,
  type OrderResolutionStatus,
  type RelicPluginHooks,
  type RelicType,
  type RoundResolution,
  type UnitState,
  type WarlordId,
} from "../contracts/index.js";
import { buildMapGraphIndex, pairKey } from "../map-engine/index.js";
import { updateStalemateCounter } from "../match-lifecycle/index.js";
import { computeDefenseStrength, isCapitalIntrinsicActive } from "./compute-strength.js";
import { validatePath } from "./validate-path.js";

interface NormalizedOrder {
  readonly origin: string;
  readonly warlordId: WarlordId;
  readonly rawOrder: Order;
  readonly effectiveOrder: Order;
  readonly isFallback: boolean;
  readonly kind:
    | "MELEE"
    | "RAID"
    | "CROSSBOW"
    | "SELF_DEFEND"
    | "SUPPORT"
    | "REINFORCE"
    | "IDLE";
  readonly isTrain: boolean;
  readonly isOffensiveAttack: boolean;
  isCut: boolean;
  cutBy: string | null;
  bouncedEdge: boolean;
}

export interface ResolveOrdersInput {
  readonly state: CoreGameState;
  readonly orders: readonly Order[];
  readonly hooks: RelicPluginHooks;
  readonly rng: () => number;
}

export interface ResolveOrdersOutput {
  readonly nextState: CoreGameState;
  readonly resolution: RoundResolution;
}

function classifyOrder(
  order: Order,
  startUnitOwner: ReadonlyMap<string, WarlordId>,
): Pick<NormalizedOrder, "kind" | "isTrain" | "isOffensiveAttack"> {
  if (order.actionType === "ATTACK") {
    const targetOwner = startUnitOwner.get(order.targetProvinceId);
    const isFriendlyTarget = targetOwner === order.warlordId;

    if (order.relic === "MAGIC_CROSSBOW") {
      return { kind: "CROSSBOW", isTrain: false, isOffensiveAttack: true };
    }
    if (order.relic === "IRON_HORSE") {
      return { kind: "RAID", isTrain: isFriendlyTarget, isOffensiveAttack: !isFriendlyTarget };
    }
    return { kind: "MELEE", isTrain: isFriendlyTarget, isOffensiveAttack: !isFriendlyTarget };
  }

  // DEFEND
  if (order.targetProvinceId === order.unitProvinceId) {
    return { kind: "SELF_DEFEND", isTrain: false, isOffensiveAttack: false };
  }
  if (order.relic === "IRON_HORSE") {
    return { kind: "REINFORCE", isTrain: false, isOffensiveAttack: false };
  }
  return { kind: "SUPPORT", isTrain: false, isOffensiveAttack: false };
}

function getUniqueLeader(strengths: ReadonlyMap<WarlordId, number>): {
  warlord: WarlordId | null;
  strength: number;
} {
  let bestWl: WarlordId | null = null;
  let bestStr = 0;
  let tied = false;

  for (const [wl, str] of strengths.entries()) {
    if (str > bestStr) {
      bestWl = wl;
      bestStr = str;
      tied = false;
    } else if (str === bestStr && str > 0) {
      tied = true;
    }
  }

  return {
    warlord: tied || bestStr === 0 ? null : bestWl,
    strength: bestStr,
  };
}

function getTopAttackers(strengths: ReadonlyMap<WarlordId, number>): {
  maxAtk: number;
  tiedTopWarlords: WarlordId[];
  topWinner: WarlordId | null;
} {
  let maxAtk = 0;
  let tiedTopWarlords: WarlordId[] = [];
  for (const [wl, str] of strengths.entries()) {
    if (str > maxAtk) {
      maxAtk = str;
      tiedTopWarlords = [wl];
    } else if (str === maxAtk && str > 0) {
      tiedTopWarlords.push(wl);
    }
  }
  tiedTopWarlords.sort(compareAscii);
  return {
    maxAtk,
    tiedTopWarlords,
    topWinner: maxAtk > 0 && tiedTopWarlords.length === 1 ? (tiedTopWarlords[0] ?? null) : null,
  };
}

/**
 * Deterministic 6-step Adjudicator strictly implementing GDD v8.0 section 5:
 * 1. Validate (+ relic bag quota enforcement; missing orders become IDLE with 0 ATK / 0 DEF)
 * 2. Cut (1 pass, no exceptions)
 * 3. Preliminary strength
 * 4. Edge combat (1 pass, simultaneous, Option A; strA === strB mutually destroys both direct units)
 * 5. Global synchronous fixed-point loop (tiles + orderIndex + Domino + cycles) + Công=Công / Công>Công vanguard elimination
 * 6. Single atomic state update + Relic postResolve + Elimination
 */
export function resolveOrders(input: ResolveOrdersInput): ResolveOrdersOutput {
  const { state, orders, hooks, rng } = input;
  const graph = buildMapGraphIndex(state.map);
  const eliminatedSet = new Set<WarlordId>(state.eliminatedWarlords);

  const startUnitsSorted = [...state.units]
    .filter((u) => !eliminatedSet.has(u.warlordId))
    .sort((a, b) => compareAscii(a.provinceId, b.provinceId));

  const startUnitOwner = new Map<string, WarlordId>(
    startUnitsSorted.map((u) => [u.provinceId, u.warlordId]),
  );

  const startCityMap = new Map<string, CityOwnershipState>(
    state.cities.map((c) => [c.provinceId, { ...c }]),
  );

  // =========================================================================
  // STEP 1: VALIDATION & RELIC BAG QUOTA ENFORCEMENT
  // =========================================================================
  const submittedSorted = [...orders].sort((a, b) => {
    if (a.warlordId !== b.warlordId) return compareAscii(a.warlordId, b.warlordId);
    if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
    if (a.unitProvinceId !== b.unitProvinceId) {
      return compareAscii(a.unitProvinceId, b.unitProvinceId);
    }
    return compareAscii(a.targetProvinceId, b.targetProvinceId);
  });

  // Deduplicate: at most 1 order per unit origin (smallest orderIndex wins)
  const chosenRawByOrigin = new Map<string, Order>();
  for (const ord of submittedSorted) {
    if (startUnitOwner.get(ord.unitProvinceId) !== ord.warlordId) continue;
    if (!chosenRawByOrigin.has(ord.unitProvinceId)) {
      chosenRawByOrigin.set(ord.unitProvinceId, ord);
    }
  }

  // Validate path for each chosen order
  const pathValidByOrigin = new Map<string, boolean>();
  for (const [origin, ord] of chosenRawByOrigin.entries()) {
    const res = validatePath(
      {
        state,
        warlordId: ord.warlordId,
        unitProvinceId: origin,
        actionType: ord.actionType,
        targetProvinceId: ord.targetProvinceId,
        relic: ord.relic,
      },
      hooks,
    );
    pathValidByOrigin.set(origin, res.valid);
  }

  // Enforce relic bag quota per (warlordId, relicType) by ascending orderIndex
  const remainingRelicQuota = new Map<string, number>();
  for (const [wl, bag] of Object.entries(state.relicBags) as [
    WarlordId,
    readonly RelicType[] | undefined,
  ][]) {
    if (!bag) continue;
    for (const r of bag) {
      const k = `${wl}|${r}`;
      remainingRelicQuota.set(k, (remainingRelicQuota.get(k) ?? 0) + 1);
    }
  }

  const quotaAcceptedOrigins = new Set<string>();
  const validRelicOrdersSorted = [...chosenRawByOrigin.entries()]
    .filter(([origin, ord]) => ord.relic !== null && pathValidByOrigin.get(origin) === true)
    .sort(([, a], [, b]) => {
      if (a.warlordId !== b.warlordId) return compareAscii(a.warlordId, b.warlordId);
      if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
      return compareAscii(a.unitProvinceId, b.unitProvinceId);
    });

  for (const [origin, ord] of validRelicOrdersSorted) {
    if (ord.relic === null) continue;
    const k = `${ord.warlordId}|${ord.relic}`;
    const left = remainingRelicQuota.get(k) ?? 0;
    if (left > 0) {
      remainingRelicQuota.set(k, left - 1);
      quotaAcceptedOrigins.add(origin);
    }
  }

  // Build normalized orders map for every surviving start-of-round unit
  const normByOrigin = new Map<string, NormalizedOrder>();
  for (const unit of startUnitsSorted) {
    const raw = chosenRawByOrigin.get(unit.provinceId);
    const defaultSelfDefend: Order = {
      warlordId: unit.warlordId,
      unitProvinceId: unit.provinceId,
      actionType: "DEFEND",
      targetProvinceId: unit.provinceId,
      relic: null,
      orderIndex: raw?.orderIndex ?? 0,
    };

    if (!raw) {
      normByOrigin.set(unit.provinceId, {
        origin: unit.provinceId,
        warlordId: unit.warlordId,
        rawOrder: defaultSelfDefend,
        effectiveOrder: defaultSelfDefend,
        isFallback: false,
        kind: "IDLE",
        isTrain: false,
        isOffensiveAttack: false,
        isCut: false,
        cutBy: null,
        bouncedEdge: false,
      });
      continue;
    }

    const validPath = pathValidByOrigin.get(unit.provinceId) === true;
    const validQuota = raw.relic === null || quotaAcceptedOrigins.has(unit.provinceId);
    const isValid = validPath && validQuota;
    const effective = isValid ? raw : defaultSelfDefend;
    const classified = classifyOrder(effective, startUnitOwner);

    normByOrigin.set(unit.provinceId, {
      origin: unit.provinceId,
      warlordId: unit.warlordId,
      rawOrder: raw,
      effectiveOrder: effective,
      isFallback: !isValid,
      ...classified,
      isCut: false,
      cutBy: null,
      bouncedEdge: false,
    });
  }

  const allNormOrders = [...normByOrigin.values()].sort((a, b) =>
    compareAscii(a.origin, b.origin),
  );

  // =========================================================================
  // STEP 2: CUT (1 PASS, NO EXCEPTIONS)
  // =========================================================================
  for (const norm of allNormOrders) {
    if (norm.kind !== "SUPPORT" && norm.kind !== "REINFORCE") continue;

    // Any valid offensive attack from a different warlord targeting this origin cuts it
    let earliestAttacker: string | null = null;
    for (const atk of allNormOrders) {
      if (!atk.isOffensiveAttack) continue;
      if (atk.warlordId === norm.warlordId) continue;
      if (atk.effectiveOrder.targetProvinceId === norm.origin) {
        if (earliestAttacker === null || compareAscii(atk.origin, earliestAttacker) < 0) {
          earliestAttacker = atk.origin;
        }
      }
    }

    if (earliestAttacker !== null) {
      norm.isCut = true;
      norm.cutBy = earliestAttacker;
    }
  }

  // =========================================================================
  // STEP 3: PRELIMINARY STRENGTH (MELEE TOTALS FOR EDGE COMBAT)
  // =========================================================================
  const meleeCountByWarlordTarget = new Map<string, number>();
  for (const norm of allNormOrders) {
    if (norm.kind === "MELEE" && norm.isOffensiveAttack) {
      const k = `${norm.warlordId}|${norm.effectiveOrder.targetProvinceId}`;
      meleeCountByWarlordTarget.set(k, (meleeCountByWarlordTarget.get(k) ?? 0) + 1);
    }
  }

  // Collect valid non-cut supports per target province
  const nonCutSupportsByTarget = new Map<string, Order[]>();
  for (const norm of allNormOrders) {
    if ((norm.kind === "SUPPORT" || norm.kind === "REINFORCE") && !norm.isCut) {
      const tgt = norm.effectiveOrder.targetProvinceId;
      const list = nonCutSupportsByTarget.get(tgt) ?? [];
      list.push(norm.effectiveOrder);
      nonCutSupportsByTarget.set(tgt, list);
    }
  }

  // =========================================================================
  // STEP 4: EDGE COMBAT (1 PASS, SIMULTANEOUS, OPTION A)
  // =========================================================================
  const edgeBouncedOrigins = new Set<string>();
  const edgeMutualDestroyedOrigins = new Set<string>();
  for (const normA of allNormOrders) {
    if (normA.kind !== "MELEE" || !normA.isOffensiveAttack) continue;
    const pA = normA.origin;
    const pB = normA.effectiveOrder.targetProvinceId;
    if (compareAscii(pA, pB) >= 0) continue; // check each unordered pair once

    const normB = normByOrigin.get(pB);
    if (!normB || normB.kind !== "MELEE" || !normB.isOffensiveAttack) continue;
    if (normB.warlordId === normA.warlordId) continue;
    if (normB.effectiveOrder.targetProvinceId !== pA) continue;

    // Must be connected via land edge
    const edge = graph.edgeMap.get(pairKey(pA, pB));
    if (!edge || edge.engineType !== "land") continue;

    // Simultaneous totals of ALL valid Melee orders from each faction targeting the opposite origin
    const strA = meleeCountByWarlordTarget.get(`${normA.warlordId}|${pB}`) ?? 0;
    const strB = meleeCountByWarlordTarget.get(`${normB.warlordId}|${pA}`) ?? 0;

    if (strA === strB) {
      edgeBouncedOrigins.add(pA);
      edgeBouncedOrigins.add(pB);
      edgeMutualDestroyedOrigins.add(pA);
      edgeMutualDestroyedOrigins.add(pB);
    } else if (strA < strB) {
      edgeBouncedOrigins.add(pA);
    } else {
      edgeBouncedOrigins.add(pB);
    }
  }

  for (const origin of edgeBouncedOrigins) {
    const norm = normByOrigin.get(origin);
    if (norm) norm.bouncedEdge = true;
  }

  // =========================================================================
  // STEP 5: GLOBAL SYNCHRONOUS FIXED-POINT LOOP (TILES + orderIndex + DOMINO + CYCLES)
  // =========================================================================
  // Precompute effective offensive attack strengths per tile after Option A (excluding BOUNCED_EDGE)
  const offensiveStrByTarget = new Map<string, Map<WarlordId, number>>();
  for (const norm of allNormOrders) {
    if (!norm.isOffensiveAttack || norm.bouncedEdge) continue;
    const tgt = norm.effectiveOrder.targetProvinceId;
    const byWl = offensiveStrByTarget.get(tgt) ?? new Map<WarlordId, number>();
    byWl.set(norm.warlordId, (byWl.get(norm.warlordId) ?? 0) + 1);
    offensiveStrByTarget.set(tgt, byWl);
  }

  // Candidate moving units (Melee or Raid, including Train, excluding BOUNCED_EDGE)
  const activeMoveCandidates = new Set<string>();
  for (const norm of allNormOrders) {
    if ((norm.kind === "MELEE" || norm.kind === "RAID") && !norm.bouncedEdge) {
      activeMoveCandidates.add(norm.origin);
    }
  }

  const allProvinceIds = state.map.provinces.map((p) => p.id).sort(compareAscii);

  const maxIterations = allUnitsCountBound(startUnitsSorted.length, allProvinceIds.length);
  let finalSelectedMoving = new Set<string>();
  let finalTileWinner = new Map<string, WarlordId | null>();
  let finalDestroyedOrigins = new Set<string>();
  const finalBlockedDomino = new Set<string>();

  for (let iter = 0; iter < maxIterations; iter++) {
    // 5a. Select orderIndex-smallest eligible moving candidate per (targetProvinceId, warlordId)
    const groupsByTargetWarlord = new Map<string, NormalizedOrder[]>();
    for (const origin of activeMoveCandidates) {
      const norm = normByOrigin.get(origin);
      if (!norm) continue;
      const k = `${norm.effectiveOrder.targetProvinceId}|${norm.warlordId}`;
      const list = groupsByTargetWarlord.get(k) ?? [];
      list.push(norm);
      groupsByTargetWarlord.set(k, list);
    }

    const selectedMoving = new Set<string>();
    const selectedByTarget = new Map<string, NormalizedOrder[]>();
    for (const list of groupsByTargetWarlord.values()) {
      list.sort((a, b) => {
        if (a.effectiveOrder.orderIndex !== b.effectiveOrder.orderIndex) {
          return a.effectiveOrder.orderIndex - b.effectiveOrder.orderIndex;
        }
        return compareAscii(a.origin, b.origin);
      });
      const chosen = list[0];
      if (!chosen) continue;
      selectedMoving.add(chosen.origin);
      const tgt = chosen.effectiveOrder.targetProvinceId;
      const tgtList = selectedByTarget.get(tgt) ?? [];
      tgtList.push(chosen);
      selectedByTarget.set(tgt, tgtList);
    }

    // 5b & 5c. Simultaneously evaluate combat result on every province
    const tileWinner = new Map<string, WarlordId | null>();
    const destroyedOrigins = new Set<string>();
    const blockedThisIter = new Set<string>();
    const dominoBlockedThisIter = new Set<string>();

    for (const pid of allProvinceIds) {
      const province: MapProvince | undefined = graph.provinceById.get(pid);
      const cityState = startCityMap.get(pid);
      const startOwner = startUnitOwner.get(pid);
      const startNorm = startOwner !== undefined ? normByOrigin.get(pid) : undefined;
      const isStandingHere = startNorm !== undefined && !selectedMoving.has(pid);

      const atkMap = offensiveStrByTarget.get(pid) ?? new Map<WarlordId, number>();
      const leader = getUniqueLeader(atkMap);

      if (isStandingHere && startNorm) {
        const hasDefendPosture =
          startNorm.kind === "SELF_DEFEND" ||
          startNorm.kind === "SUPPORT" ||
          startNorm.kind === "REINFORCE";
        // Per GDD v8.0 section 4.3:
        // - IDLE / ATTACK (bounced/flanked): 0 self-defense, NO supports
        // - CROSSBOW: 0 self-defense, may still receive valid Support/Reinforce
        // - SELF_DEFEND / SUPPORT / REINFORCE: 1 self-defense (+ CO_LOA_SEAL) + valid supports
        const canReceiveSupport = hasDefendPosture || startNorm.kind === "CROSSBOW";
        const validSupports = canReceiveSupport ? (nonCutSupportsByTarget.get(pid) ?? []) : [];

        const defense = computeDefenseStrength({
          state,
          province,
          cityState,
          defenderWarlordId: startNorm.warlordId,
          defenderOrder: startNorm.effectiveOrder,
          isSelfDefending: hasDefendPosture,
          hasActiveDefendPosture: canReceiveSupport,
          isDefenderCut: startNorm.isCut,
          validSupports,
          hooks,
        });

        if (leader.warlord !== null && leader.warlord !== startNorm.warlordId && leader.strength > defense) {
          tileWinner.set(pid, leader.warlord);
          destroyedOrigins.add(pid);
        } else {
          tileWinner.set(pid, null);
        }
        continue;
      }

      // Tile is EMPTY (either started empty, or its unit is provisionally leaving)
      const entrants = selectedByTarget.get(pid) ?? [];
      const ownerOfCap =
        province?.sc === "capital" && province.homeFaction !== null ? province.homeFaction : null;
      const capActive = isCapitalIntrinsicActive(state, province, cityState, ownerOfCap);

      if (capActive && ownerOfCap !== null) {
        // Case 32: Check if original owner has a selected entrant arriving at its empty capital
        const ownerEntrant = entrants.find((e) => e.warlordId === ownerOfCap);
        if (ownerEntrant) {
          // Enemy strengths only (exclude owner's own attack strength)
          const enemyMap = new Map<WarlordId, number>();
          for (const [wl, str] of atkMap.entries()) {
            if (wl !== ownerOfCap) enemyMap.set(wl, str);
          }
          const enemyLeader = getUniqueLeader(enemyMap);
          if (enemyLeader.warlord !== null && enemyLeader.strength > 2) {
            tileWinner.set(pid, enemyLeader.warlord);
          } else {
            tileWinner.set(pid, ownerOfCap);
          }
          continue;
        }

        // Case 30 & 31: Empty original capital with no returning owner unit has base defense 1
        if (leader.warlord !== null && leader.strength > 1) {
          tileWinner.set(pid, leader.warlord);
        } else {
          tileWinner.set(pid, null);
        }
        continue;
      }

      // Standard empty tile
      tileWinner.set(pid, leader.warlord);
    }

    // 5d & 5e. Check each provisionally moving unit against combat & Domino conditions
    for (const origin of selectedMoving) {
      const norm = normByOrigin.get(origin);
      if (!norm) continue;
      const tgt = norm.effectiveOrder.targetProvinceId;
      const winner = tileWinner.get(tgt) ?? null;

      if (norm.isTrain) {
        // Predecessor must be leaving successfully (not staying, not destroyed in place)
        const predecessorLeaves = selectedMoving.has(tgt);
        if (!predecessorLeaves) {
          blockedThisIter.add(origin);
          dominoBlockedThisIter.add(origin);
          continue;
        }
        // Enemy uniquely winning the vacated tile blocks the Train unit
        if (winner !== null && winner !== norm.warlordId) {
          blockedThisIter.add(origin);
          continue;
        }
        continue;
      }

      // Offensive move (Melee or Raid) succeeds only if its warlord uniquely won target tile
      if (winner !== norm.warlordId) {
        blockedThisIter.add(origin);
      }
    }

    // 5f. Check convergence
    if (blockedThisIter.size === 0) {
      finalSelectedMoving = selectedMoving;
      finalTileWinner = tileWinner;
      finalDestroyedOrigins = destroyedOrigins;
      break;
    }

    for (const origin of blockedThisIter) {
      activeMoveCandidates.delete(origin);
      if (dominoBlockedThisIter.has(origin)) {
        finalBlockedDomino.add(origin);
      }
    }

    // Store last computed state as fallback when loop terminates
    finalSelectedMoving = selectedMoving;
    finalTileWinner = tileWinner;
    finalDestroyedOrigins = destroyedOrigins;
  }

  // Final cleanup: ensure no unit marked blocked stayed in finalSelectedMoving
  for (const origin of finalBlockedDomino) {
    finalSelectedMoving.delete(origin);
  }

  // Apply mutual edge combat destruction (GDD v8.0 Step 4: strA === strB)
  for (const origin of edgeMutualDestroyedOrigins) {
    finalSelectedMoving.delete(origin);
    finalDestroyedOrigins.add(origin);
  }

  // GDD v8.0 Step 5g: On every province (empty or occupied) attacked by >= 2 valid factions:
  // - If tied for highest attack strength (tiedTopWarlords.length >= 2, maxAtk > 0):
  //   destroy the vanguard moving unit (MELEE/RAID, smallest orderIndex) of every tied faction.
  // - If there is a unique strongest attacker (topWinner !== null):
  //   destroy the vanguard moving unit (MELEE/RAID, smallest orderIndex) of every losing attacking faction.
  // Ranged MAGIC_CROSSBOW units are never mutually/counter destroyed.
  const destroyVanguardForFactionOnTile = (pid: string, warlordId: WarlordId): void => {
    const candidates = allNormOrders.filter(
      (norm) =>
        norm.warlordId === warlordId &&
        norm.effectiveOrder.targetProvinceId === pid &&
        (norm.kind === "MELEE" || norm.kind === "RAID") &&
        norm.isOffensiveAttack &&
        !norm.bouncedEdge,
    );
    if (candidates.length === 0) return;
    candidates.sort((a, b) => {
      if (a.effectiveOrder.orderIndex !== b.effectiveOrder.orderIndex) {
        return a.effectiveOrder.orderIndex - b.effectiveOrder.orderIndex;
      }
      return compareAscii(a.origin, b.origin);
    });
    const vanguard = candidates[0];
    if (vanguard) {
      finalSelectedMoving.delete(vanguard.origin);
      finalDestroyedOrigins.add(vanguard.origin);
    }
  };

  for (const pid of allProvinceIds) {
    const atkMap = offensiveStrByTarget.get(pid);
    if (!atkMap || atkMap.size < 2) continue;

    // Case 32 guard: if an empty original capital is defended by its returning owner
    // (finalTileWinner === ownerOfCap), the returning owner is defending, NOT losing an attack contest.
    const province = graph.provinceById.get(pid);
    const cityState = startCityMap.get(pid);
    const isEmptyAtStart = startUnitOwner.get(pid) === undefined;
    const ownerOfCap =
      province?.sc === "capital" && province.homeFaction !== null ? province.homeFaction : null;
    const capActive = isEmptyAtStart && isCapitalIntrinsicActive(state, province, cityState, ownerOfCap);
    if (capActive && ownerOfCap !== null && finalTileWinner.get(pid) === ownerOfCap) {
      continue;
    }

    const { maxAtk, tiedTopWarlords, topWinner } = getTopAttackers(atkMap);
    if (tiedTopWarlords.length >= 2 && maxAtk > 0) {
      for (const wl of tiedTopWarlords) {
        destroyVanguardForFactionOnTile(pid, wl);
      }
    } else if (topWinner !== null) {
      for (const loserWl of atkMap.keys()) {
        if (loserWl === topWinner) continue;
        destroyVanguardForFactionOnTile(pid, loserWl);
      }
    }
  }

  // =========================================================================
  // STEP 6: SINGLE ATOMIC STATE UPDATE
  // =========================================================================
  const destroyedUnits: UnitState[] = [];
  const nextUnits: UnitState[] = [];
  const newlyEnteredProvinces = new Map<string, WarlordId>();
  const outcomes: OrderResolutionOutcome[] = [];

  for (const norm of allNormOrders) {
    const moved = finalSelectedMoving.has(norm.origin);
    const destroyed = !moved && finalDestroyedOrigins.has(norm.origin);
    const dest = moved ? norm.effectiveOrder.targetProvinceId : null;

    if (destroyed) {
      destroyedUnits.push({ provinceId: norm.origin, warlordId: norm.warlordId });
    } else if (moved && dest !== null) {
      nextUnits.push({ provinceId: dest, warlordId: norm.warlordId });
      if (dest !== norm.origin) {
        newlyEnteredProvinces.set(dest, norm.warlordId);
      }
    } else {
      nextUnits.push({ provinceId: norm.origin, warlordId: norm.warlordId });
    }

    let status: OrderResolutionStatus;
    if (destroyed) {
      status = "DESTROYED";
    } else if (norm.isFallback) {
      status = "INVALID_FALLBACK";
    } else if (norm.bouncedEdge) {
      status = "BOUNCED_EDGE";
    } else if (norm.isCut) {
      status = "CUT";
    } else if (moved) {
      status = "SUCCEEDED";
    } else if (finalBlockedDomino.has(norm.origin)) {
      status = "BLOCKED_DOMINO";
    } else if (norm.kind === "MELEE" || norm.kind === "RAID") {
      status = "BOUNCED_TILE";
    } else {
      status = "SUCCEEDED";
    }

    outcomes.push({
      order: norm.rawOrder,
      status,
      cutBy: norm.cutBy,
      movedTo: dest,
    });
  }

  // Sort units deterministically
  nextUnits.sort((a, b) => compareAscii(a.provinceId, b.provinceId));
  destroyedUnits.sort((a, b) => compareAscii(a.provinceId, b.provinceId));

  // Update city ownership (ONLY changes when a surviving unit stands on the city; empty cities keep previous owner)
  const nextUnitOwnerByProvince = new Map<string, WarlordId>(
    nextUnits.map((u) => [u.provinceId, u.warlordId]),
  );

  const cityOwnershipChanges: CityOwnershipChange[] = [];
  const nextCities: CityOwnershipState[] = state.cities.map((city) => {
    const occupant = nextUnitOwnerByProvince.get(city.provinceId);
    if (occupant !== undefined && occupant !== city.ownerWarlordId) {
      cityOwnershipChanges.push({
        provinceId: city.provinceId,
        previousOwner: city.ownerWarlordId,
        newOwner: occupant,
      });
      return {
        ...city,
        ownerWarlordId: occupant,
      };
    }
    return { ...city };
  });

  cityOwnershipChanges.sort((a, b) => compareAscii(a.provinceId, b.provinceId));

  // Eliminate factions with 0 cities immediately (remove all their remaining units)
  const cityCountByWarlord = new Map<WarlordId, number>();
  for (const city of nextCities) {
    if (city.ownerWarlordId !== null) {
      cityCountByWarlord.set(
        city.ownerWarlordId,
        (cityCountByWarlord.get(city.ownerWarlordId) ?? 0) + 1,
      );
    }
  }

  const allKnownWarlords = new Set<WarlordId>();
  for (const u of startUnitsSorted) allKnownWarlords.add(u.warlordId);
  for (const c of state.cities) {
    if (c.ownerWarlordId !== null) allKnownWarlords.add(c.ownerWarlordId);
  }

  const newlyEliminated: WarlordId[] = [];
  for (const wl of allKnownWarlords) {
    if (eliminatedSet.has(wl)) continue;
    if ((cityCountByWarlord.get(wl) ?? 0) === 0) {
      eliminatedSet.add(wl);
      newlyEliminated.push(wl);
    }
  }
  newlyEliminated.sort(compareAscii);

  const survivingUnitsAfterElim = nextUnits.filter((u) => !eliminatedSet.has(u.warlordId));

  const invalidOrderOrigins = new Set<string>();
  for (const norm of allNormOrders) {
    if (norm.isFallback) invalidOrderOrigins.add(norm.origin);
  }

  // Invoke RelicPluginHooks.postResolve (consume relics, award city relics, pick/spawn dynamic drops)
  const relicResult = hooks.postResolve({
    previousState: state,
    nextUnits: survivingUnitsAfterElim,
    nextCities,
    orders: allNormOrders.map((n) => n.rawOrder),
    outcomes,
    rng,
    newlyEnteredProvinces,
    invalidOrderOrigins,
  });

  // Update stalemate counter: reset to 0 ONLY if at least 1 city was captured by a live warlord (newOwner !== null)
  const stalemateCounterAfter = updateStalemateCounter(
    state.stalemateCounter,
    cityOwnershipChanges,
  );

  const nextState: CoreGameState = {
    ...state,
    units: survivingUnitsAfterElim,
    cities: relicResult.cities,
    dynamicRelicDrops: relicResult.dynamicRelicDrops,
    relicBags: relicResult.relicBags,
    eliminatedWarlords: [...eliminatedSet].sort(compareAscii),
    stalemateCounter: stalemateCounterAfter,
  };

  const resolution: RoundResolution = {
    roundNumber: state.roundNumber,
    orders: allNormOrders.map((n) => n.rawOrder),
    outcomes,
    destroyedUnits,
    cityOwnershipChanges,
    claimedCityRelics: [...relicResult.claimedCityRelics],
    pickedDynamicDrops: [...relicResult.pickedDynamicDrops],
    spawnedDynamicDrops: [...relicResult.spawnedDynamicDrops],
    eliminatedWarlords: newlyEliminated,
    stalemateCounterAfter,
  };

  return { nextState, resolution };
}

function allUnitsCountBound(unitCount: number, provinceCount: number): number {
  return Math.max(4, unitCount + provinceCount + 10);
}
