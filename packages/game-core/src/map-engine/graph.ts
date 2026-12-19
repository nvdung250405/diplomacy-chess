import type { MapEdge, MapProvince, MapSnapshotV25 } from "../contracts/index.js";
import { BinaryMinHeap } from "./heap.js";
import type { MapGraphIndex } from "./types.js";

export interface GraphLike {
  readonly anyAdj: ReadonlyMap<string, ReadonlySet<string>>;
  readonly landAdj: ReadonlyMap<string, ReadonlySet<string>>;
  readonly edgeMap: ReadonlyMap<string, MapEdge>;
  threatCache?: Map<string, Set<string>>;
}

export interface CrossbowReachability {
  dist: Map<string, number>;
  cost1: Set<string>;
  cost2: Set<string>;
}

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function bfsGraph(
  adjMap: ReadonlyMap<string, ReadonlySet<string>>,
  startIds: readonly string[],
  maxDepth = Infinity,
): Map<string, number> {
  const dist = new Map<string, number>();
  const q: string[] = [];
  for (const s of startIds) {
    if (!adjMap.has(s)) continue;
    dist.set(s, 0);
    q.push(s);
  }
  let head = 0;
  while (head < q.length) {
    const cur = q[head++];
    if (cur === undefined) break;
    const d = dist.get(cur);
    if (d === undefined || d >= maxDepth) continue;
    const nbrs = adjMap.get(cur);
    if (!nbrs) continue;
    for (const nxt of nbrs) {
      if (!dist.has(nxt)) {
        dist.set(nxt, d + 1);
        q.push(nxt);
      }
    }
  }
  return dist;
}

/**
 * Generator v2.5.0 / GDD v7.6 Magic Crossbow weight rule:
 * - directLand === true -> cost 1
 * - bridge-only OR river-only -> cost 2
 * - maxCost = 2
 */
export function getCrossbowReachable(graph: GraphLike, startId: string): CrossbowReachability {
  const dist = new Map<string, number>([[startId, 0]]);
  const pq = new BinaryMinHeap<{ id: string; cost: number }>();
  pq.push({ id: startId, cost: 0 });

  while (pq.size > 0) {
    const top = pq.pop();
    if (!top) break;
    const { id, cost } = top;
    const recorded = dist.get(id);
    if (recorded === undefined || cost > recorded) continue;
    if (cost >= 2) continue;

    const nbrs = graph.anyAdj.get(id);
    if (!nbrs) continue;
    for (const nxt of nbrs) {
      const edge = graph.edgeMap.get(pairKey(id, nxt));
      if (!edge) continue;
      const w = edge.directLand ? 1 : 2;
      const nc = cost + w;
      const prevDist = dist.get(nxt) ?? Infinity;
      if (nc <= 2 && nc < prevDist) {
        dist.set(nxt, nc);
        pq.push({ id: nxt, cost: nc });
      }
    }
  }

  const cost1 = new Set<string>();
  const cost2 = new Set<string>();
  for (const [id, d] of dist.entries()) {
    if (d === 1) cost1.add(id);
    else if (d === 2) cost2.add(id);
  }
  return { dist, cost1, cost2 };
}

/**
 * Opening capital threat zone: land <= 2 UNION crossbowCost <= 2.
 */
export function getCapitalThreatZone(graph: GraphLike, capId: string): Set<string> {
  const cached = graph.threatCache?.get(capId);
  if (cached) return cached;

  const landD = bfsGraph(graph.landAdj, [capId], 2);
  const cb = getCrossbowReachable(graph, capId);
  const zone = new Set<string>();
  for (const [id, d] of landD.entries()) {
    if (d >= 1 && d <= 2) zone.add(id);
  }
  for (const id of cb.cost1) zone.add(id);
  for (const id of cb.cost2) zone.add(id);

  graph.threatCache?.set(capId, zone);
  return zone;
}

const mapGraphIndexCache = new WeakMap<
  readonly MapProvince[],
  WeakMap<readonly MapEdge[], MapGraphIndex>
>();

/**
 * Builds (and caches by `(snapshot.provinces, snapshot.edges)` reference pair)
 * fast adjacency and edge lookup indexes from a MapSnapshotV25.
 * Callers must NOT mutate the returned `landAdj`, `anyAdj`, `edgeMap`, or `provinceById`.
 */
export function buildMapGraphIndex(
  snapshot: Pick<MapSnapshotV25, "provinces" | "edges">,
): MapGraphIndex {
  let byEdges = mapGraphIndexCache.get(snapshot.provinces);
  if (byEdges) {
    const cached = byEdges.get(snapshot.edges);
    if (cached) return cached;
  }

  const edgeMap = new Map<string, MapEdge>();
  const landAdj = new Map<string, Set<string>>();
  const anyAdj = new Map<string, Set<string>>();
  const provinceById = new Map<string, MapProvince>();

  for (const p of snapshot.provinces) {
    provinceById.set(p.id, p);
    landAdj.set(p.id, new Set());
    anyAdj.set(p.id, new Set());
  }

  for (const e of snapshot.edges) {
    edgeMap.set(pairKey(e.u, e.v), e);
    anyAdj.get(e.u)?.add(e.v);
    anyAdj.get(e.v)?.add(e.u);
    if (e.engineType === "land") {
      landAdj.get(e.u)?.add(e.v);
      landAdj.get(e.v)?.add(e.u);
    }
  }

  const index: MapGraphIndex = { edgeMap, landAdj, anyAdj, provinceById };
  if (!byEdges) {
    byEdges = new WeakMap();
    mapGraphIndexCache.set(snapshot.provinces, byEdges);
  }
  byEdges.set(snapshot.edges, index);
  return index;
}
