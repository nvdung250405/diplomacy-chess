import { HISTORICAL_NAMES, WARLORDS, WARLORD_MAP, type WarlordSpec } from "../contracts/index.js";
import { bfsGraph, getCapitalThreatZone, pairKey } from "./graph.js";
import type { PrngFn } from "./prng.js";
import {
  getBalanceGrade,
  type FactionBalanceStats,
  type Tier3DetailedReport,
  type WorkingMapData,
  type WorkingProvince,
} from "./types.js";

export function validateTier3(m: WorkingMapData): Tier3DetailedReport {
  const cfg = m.cfg;
  const activeWarlords = WARLORDS.slice(0, cfg.players);
  const neutralSCs = m.provinces.filter((p) => p.sc === "neutral");
  const neutralIds = neutralSCs.map((p) => p.id);

  // 1. Check N home clusters of 3 connected provinces via directLand === true
  let clustersOk = 0;
  const clusters: { wl: WarlordSpec; cap: WorkingProvince | undefined; ids: string[] }[] = [];
  for (const wl of activeWarlords) {
    const homeProvs = m.provinces.filter((p) => p.homeFaction === wl.id);
    const cap = homeProvs.find((p) => p.sc === "capital");
    const ids = homeProvs.map((p) => p.id);
    let ok = ids.length === 3 && cap !== undefined;
    if (ok && cap) {
      const set = new Set(ids);
      const vis = new Set([cap.id]);
      const q: string[] = [cap.id];
      while (q.length > 0) {
        const cur = q.shift();
        if (cur === undefined) break;
        const nbrs = m.landAdj.get(cur);
        if (!nbrs) continue;
        for (const nxt of nbrs) {
          if (
            set.has(nxt) &&
            !vis.has(nxt) &&
            m.edgeMap.get(pairKey(cur, nxt))?.directLand === true
          ) {
            vis.add(nxt);
            q.push(nxt);
          }
        }
      }
      ok = vis.size === 3;
    }
    if (ok) clustersOk++;
    clusters.push({ wl, cap, ids });
  }

  // 2. Capital Opening Safety (Tầm 2: land <= 2 OR crossbowCost <= 2)
  const capViolations = new Set<string>();
  const allThreatCells = new Set<string>();
  for (const cA of clusters) {
    if (!cA.cap) continue;
    const zone = getCapitalThreatZone(m, cA.cap.id);
    for (const zid of zone) allThreatCells.add(zid);
    for (const cB of clusters) {
      if (cB.wl.id === cA.wl.id) continue;
      for (const hid of cB.ids) {
        if (zone.has(hid)) {
          capViolations.add(cA.cap.id);
          capViolations.add(hid);
        }
      }
    }
  }

  // 3. Neutral SC Buffer (land >= 2 from ALL 3 home provinces of ALL factions)
  const allHomeIds = clusters.flatMap((c) => c.ids);
  const scBufferZone = new Set<string>();
  for (const hid of allHomeIds) {
    const nbrs = m.landAdj.get(hid);
    if (!nbrs) continue;
    for (const nid of nbrs) {
      if (!allHomeIds.includes(nid)) scBufferZone.add(nid);
    }
  }
  const sc1Violations = new Set<string>();
  for (const nId of neutralIds) {
    if (scBufferZone.has(nId)) sc1Violations.add(nId);
  }

  // 4. Per-faction balance metrics
  const fDists = clusters.map((c) => bfsGraph(m.landAdj, c.ids));
  const voroCounts: number[] = Array<number>(cfg.players).fill(0);
  for (const nId of neutralIds) {
    let minD = Infinity;
    let owners: number[] = [];
    for (let f = 0; f < cfg.players; f++) {
      const d = fDists[f]?.get(nId) ?? 99;
      if (d < minD) {
        minD = d;
        owners = [f];
      } else if (d === minD) {
        owners.push(f);
      }
    }
    for (const f of owners) {
      voroCounts[f] = (voroCounts[f] ?? 0) + 1;
    }
  }

  const factionStats: FactionBalanceStats[] = clusters.map((c, f) => {
    const dMap = fDists[f];
    const capDeg = c.cap ? (m.landAdj.get(c.cap.id)?.size ?? 0) : 0;
    let sc1 = 0;
    let sc2 = 0;
    let sumD = 0;
    let cntD = 0;
    for (const nId of neutralIds) {
      const d = dMap?.get(nId);
      if (d === undefined) continue;
      if (d === 1) sc1++;
      if (d === 2) sc2++;
      sumD += d;
      cntD++;
    }
    let nearestEnemy = 99;
    for (let g = 0; g < cfg.players; g++) {
      if (g === f) continue;
      const otherCluster = clusters[g];
      if (!otherCluster) continue;
      for (const hid of otherCluster.ids) {
        const d = dMap?.get(hid) ?? 99;
        if (d < nearestEnemy) nearestEnemy = d;
      }
    }
    return {
      wl: c.wl,
      capDeg,
      sc1,
      sc2,
      avgBfs: cntD > 0 ? sumD / cntD : 99,
      voro: voroCounts[f] ?? 0,
      nearestEnemy,
    };
  });

  const minSC2 = Math.min(...factionStats.map((s) => s.sc2));
  const maxSC2 = Math.max(...factionStats.map((s) => s.sc2));
  const sc2Spread = maxSC2 - minSC2;
  const minVoro = Math.min(...factionStats.map((s) => s.voro));
  const maxCapDeg = cfg.players === 12 ? 6 : 5;
  const capDegViolations = factionStats.filter(
    (s) => s.capDeg < 3 || s.capDeg > maxCapDeg,
  ).length;

  // 5. Tarjan Bridge-Finding O(V + E): removing any single bridge must not isolate any home province
  const homeSet = new Set(allHomeIds);
  const visComp = new Set<string>();
  const compList: string[][] = [];
  for (const p of m.provinces) {
    if (visComp.has(p.id)) continue;
    const nodes: string[] = [];
    const q: string[] = [p.id];
    visComp.add(p.id);
    let h = 0;
    while (h < q.length) {
      const cur = q[h++];
      if (cur === undefined) break;
      nodes.push(cur);
      const nbrs = m.landAdj.get(cur);
      if (!nbrs) continue;
      for (const nxt of nbrs) {
        if (!visComp.has(nxt)) {
          visComp.add(nxt);
          q.push(nxt);
        }
      }
    }
    compList.push(nodes);
  }

  let isolatedByBridge = 0;
  const totalHomeCount = allHomeIds.length;
  if (compList.length > 1 && totalHomeCount > 0) {
    for (const nodes of compList) {
      const hc = nodes.filter((id) => homeSet.has(id)).length;
      if (hc > 0 && hc < totalHomeCount) isolatedByBridge++;
    }
  }

  let timer = 0;
  const disc = new Map<string, number>();
  const low = new Map<string, number>();
  const subHome = new Map<string, number>();
  for (const nodes of compList) {
    const compHomeTotal = nodes.filter((id) => homeSet.has(id)).length;
    if (compHomeTotal === 0) continue;
    const root = nodes[0];
    if (root === undefined) continue;

    const dfs = (u: string, parent: string | null): void => {
      const curTimer = ++timer;
      disc.set(u, curTimer);
      low.set(u, curTimer);
      let hCnt = homeSet.has(u) ? 1 : 0;

      const nbrs = m.landAdj.get(u);
      if (nbrs) {
        for (const v of nbrs) {
          if (v === parent) continue;
          if (!disc.has(v)) {
            dfs(v, u);
            const subV = subHome.get(v) ?? 0;
            hCnt += subV;
            const lowV = low.get(v) ?? Infinity;
            const lowU = low.get(u) ?? Infinity;
            if (lowV < lowU) low.set(u, lowV);

            const discU = disc.get(u) ?? Infinity;
            if (lowV > discU) {
              const edge = m.edgeMap.get(pairKey(u, v));
              if (edge && !edge.directLand && edge.bridges.length === 1) {
                const sideA = subV;
                const sideB = compHomeTotal - sideA;
                if (sideA > 0 && sideB > 0) isolatedByBridge++;
              }
            }
          } else {
            const discV = disc.get(v) ?? Infinity;
            const lowU = low.get(u) ?? Infinity;
            if (discV < lowU) low.set(u, discV);
          }
        }
      }
      subHome.set(u, hCnt);
    };

    dfs(root, null);
  }

  // Compute Balance Score (0-100) including nearestEnemy spread
  const avgBfsList = factionStats.map((s) => s.avgBfs);
  const meanBfs = avgBfsList.reduce((a, b) => a + b, 0) / avgBfsList.length;
  const stdBfs = Math.sqrt(
    avgBfsList.reduce((a, b) => a + (b - meanBfs) ** 2, 0) / avgBfsList.length,
  );
  const voroSpread = Math.max(...voroCounts) - minVoro;
  const enemyDists = factionStats.map((s) => s.nearestEnemy);
  const enemySpread =
    enemyDists.length > 0 ? Math.max(...enemyDists) - Math.min(...enemyDists) : 0;

  let score =
    100 -
    stdBfs * 14 -
    sc2Spread * 8 -
    voroSpread * 6 -
    enemySpread * 4 -
    capViolations.size * 25 -
    sc1Violations.size * 25 -
    capDegViolations * 15 -
    isolatedByBridge * 20;
  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade = getBalanceGrade(score);

  const pass =
    clustersOk === cfg.players &&
    capDegViolations === 0 &&
    capViolations.size === 0 &&
    sc1Violations.size === 0 &&
    minSC2 >= 1 &&
    sc2Spread <= 1 &&
    minVoro >= 1 &&
    isolatedByBridge === 0;

  return {
    pass,
    clustersOk,
    totalPlayers: cfg.players,
    maxCapDeg,
    capDegViolations,
    capViolations,
    allThreatCells,
    scBufferZone,
    sc1Violations,
    minSC2,
    maxSC2,
    sc2Spread,
    minVoro,
    enemySpread,
    isolatedByBridge,
    factionStats,
    score,
    grade,
  };
}

export function assignFactionsAndSCsTier3(m: WorkingMapData, rng: PrngFn): boolean {
  const cfg = m.cfg;
  const activeWarlords = WARLORDS.slice(0, cfg.players);
  const provById = new Map<string, WorkingProvince>(m.provinces.map((p) => [p.id, p]));

  for (const p of m.provinces) {
    p.sc = "none";
    p.owner = null;
    p.homeFaction = null;
    p.relicClaimed = null;
  }

  const claimed = new Set<string>();
  const homeClusters: { wl: WarlordSpec; capId: string; ids: [string, string, string] }[] = [];

  const getThreat = (id: string): Set<string> => getCapitalThreatZone(m, id);
  const maxCapDeg = cfg.players === 12 ? 6 : 5;

  for (let i = 0; i < activeWarlords.length; i++) {
    const wl = activeWarlords[i];
    if (!wl) return false;
    const existingCapIds = homeClusters.map((c) => c.capId);
    const distFromCaps = existingCapIds.length > 0 ? bfsGraph(m.landAdj, existingCapIds) : null;

    let bestCluster: [string, string, string] | null = null;
    let bestScore = -Infinity;

    for (const cap of m.provinces) {
      if (claimed.has(cap.id)) continue;
      const capNbrs = m.landAdj.get(cap.id);
      if (!capNbrs) continue;
      const capDeg = capNbrs.size;
      if (capDeg < 3 || capDeg > maxCapDeg) continue;

      const capThreat = getThreat(cap.id);
      let safe = true;
      for (const hc of homeClusters) {
        if (hc.ids.some((hid) => capThreat.has(hid))) {
          safe = false;
          break;
        }
        if (getThreat(hc.capId).has(cap.id)) {
          safe = false;
          break;
        }
      }
      if (!safe) continue;

      const validNbrs = [...capNbrs].filter((nid) => {
        if (claimed.has(nid)) return false;
        const e = m.edgeMap.get(pairKey(cap.id, nid));
        if (!e || !e.directLand) return false;
        for (const hc of homeClusters) {
          if (getThreat(hc.capId).has(nid)) return false;
        }
        return true;
      });
      if (validNbrs.length < 2) continue;

      validNbrs.sort((a, b) => {
        const aShared = [...(m.landAdj.get(a) ?? [])].filter((x) => validNbrs.includes(x)).length;
        const bShared = [...(m.landAdj.get(b) ?? [])].filter((x) => validNbrs.includes(x)).length;
        if (bShared !== aShared) return bShared - aShared;
        return (m.landAdj.get(a)?.size ?? 0) - (m.landAdj.get(b)?.size ?? 0);
      });

      const h1 = validNbrs[0];
      const h2 = validNbrs[1];
      if (!h1 || !h2) continue;
      const spread = distFromCaps ? (distFromCaps.get(cap.id) ?? 0) : 4 + rng() * 3;
      const score = spread * 3.8 + (capDeg === 4 ? 1.2 : 0) + rng() * 1.4;
      if (score > bestScore) {
        bestScore = score;
        bestCluster = [cap.id, h1, h2];
      }
    }

    if (!bestCluster) return false;
    const [capId, h1Id, h2Id] = bestCluster;
    const capProv = provById.get(capId);
    const h1Prov = provById.get(h1Id);
    const h2Prov = provById.get(h2Id);
    if (!capProv || !h1Prov || !h2Prov) return false;

    capProv.sc = "capital";
    capProv.owner = wl.id;
    capProv.homeFaction = wl.id;
    capProv.relicClaimed = true;

    h1Prov.sc = "home";
    h1Prov.owner = wl.id;
    h1Prov.homeFaction = wl.id;
    h1Prov.relicClaimed = true;

    h2Prov.sc = "home";
    h2Prov.owner = wl.id;
    h2Prov.homeFaction = wl.id;
    h2Prov.relicClaimed = true;

    homeClusters.push({ wl, capId, ids: bestCluster });
    for (const id of bestCluster) claimed.add(id);
  }

  // Filter neutral SC candidates strictly excluding landDist === 1 from ANY home province
  const allHomeIds = homeClusters.flatMap((c) => c.ids);
  const bufferSet = new Set<string>(allHomeIds);
  for (const hid of allHomeIds) {
    const nbrs = m.landAdj.get(hid);
    if (!nbrs) continue;
    for (const nid of nbrs) bufferSet.add(nid);
  }

  const candidates = m.provinces.filter((p) => !bufferSet.has(p.id));
  if (candidates.length < cfg.neutralSC) return false;

  const fDists = homeClusters.map((hc) => bfsGraph(m.landAdj, hc.ids));
  const sc2Count: number[] = Array<number>(cfg.players).fill(0);
  const voroCount: number[] = Array<number>(cfg.players).fill(0);
  const chosenSCs: WorkingProvince[] = [];
  const chosenSet = new Set<string>();

  const candVoro = new Map<string, number[]>();
  for (const p of candidates) {
    let minD = Infinity;
    let owners: number[] = [];
    for (let f = 0; f < cfg.players; f++) {
      const d = fDists[f]?.get(p.id) ?? 99;
      if (d < minD) {
        minD = d;
        owners = [f];
      } else if (d === minD) {
        owners.push(f);
      }
    }
    candVoro.set(p.id, owners);
  }

  // Greedy MRV placement to guarantee min(SC2) >= 1, max(SC2)-min(SC2) <= 1, min(Voro) >= 1
  for (let k = 0; k < cfg.neutralSC; k++) {
    const minSC2 = Math.min(...sc2Count);
    let bestP: WorkingProvince | null = null;
    let bestScore = -Infinity;

    for (const p of candidates) {
      if (chosenSet.has(p.id)) continue;

      let sc2Gain = 0;
      let violatesSpread = false;
      let helpsZeroSC2 = 0;
      let helpsZeroVoro = 0;

      for (let f = 0; f < cfg.players; f++) {
        const d = fDists[f]?.get(p.id) ?? 99;
        if (d === 2) {
          sc2Gain++;
          const cur = sc2Count[f] ?? 0;
          if (cur === 0) helpsZeroSC2 += 25;
          else if (cur === minSC2) helpsZeroSC2 += 8;
          else if (cur > minSC2) violatesSpread = true;
        }
      }
      const vOwners = candVoro.get(p.id) ?? [];
      for (const f of vOwners) {
        const curV = voroCount[f] ?? 0;
        if (curV === 0) helpsZeroVoro += 18;
        else if (curV === 1) helpsZeroVoro += 3;
      }

      let minSpace = 10;
      for (const cp of chosenSCs) {
        const d = Math.hypot(p.pole.r - cp.pole.r, p.pole.c - cp.pole.c);
        if (d < minSpace) minSpace = d;
      }

      const score =
        helpsZeroSC2 +
        helpsZeroVoro +
        (violatesSpread ? -22 : 0) +
        Math.min(minSpace, 7) * 1.4 +
        (sc2Gain >= 2 ? 2.5 : 0) +
        rng() * 0.6;
      if (score > bestScore) {
        bestScore = score;
        bestP = p;
      }
    }

    if (!bestP) return false;
    bestP.sc = "neutral";
    bestP.relicClaimed = false;
    chosenSCs.push(bestP);
    chosenSet.add(bestP.id);
    for (let f = 0; f < cfg.players; f++) {
      if ((fDists[f]?.get(bestP.id) ?? 99) === 2) {
        sc2Count[f] = (sc2Count[f] ?? 0) + 1;
      }
    }
    for (const f of candVoro.get(bestP.id) ?? []) {
      voroCount[f] = (voroCount[f] ?? 0) + 1;
    }
  }

  // Assign historical names
  const usedNames = new Set<string>();
  for (const p of m.provinces) {
    if (p.sc === "capital" && p.homeFaction) {
      p.name = WARLORD_MAP[p.homeFaction].domain;
      usedNames.add(p.name);
    }
  }
  const pool = HISTORICAL_NAMES.filter((n) => !usedNames.has(n));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    const swap = pool[j];
    if (tmp !== undefined && swap !== undefined) {
      pool[i] = swap;
      pool[j] = tmp;
    }
  }
  let ni = 0;
  for (const p of m.provinces) {
    if (p.sc !== "capital") {
      p.name = pool[ni++] ?? `Châu ${p.id.toUpperCase()}`;
    }
  }

  const t3 = validateTier3(m);
  m.lastTier3 = t3;
  return t3.pass;
}
