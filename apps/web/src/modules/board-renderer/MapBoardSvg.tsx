import {
  WARLORD_MAP,
  createRelicPlugin,
  getPendingBuildDelta,
  getValidSpawnProvinces,
  getValidTargets,
  type ActionType,
  type CityOwnershipState,
  type CoreGameState,
  type DynamicRelicDropPoint,
  type MapSnapshotV25,
  type Order,
  type OrderInput,
  type PhaseType,
  type RelicType,
  type RoundResolution,
  type UnitState,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { buildBoardGeometry, computeArrowPath, type BoardGeometry } from "./geometry.js";

export interface MapBoardSvgProps {
  readonly mapSnapshot: MapSnapshotV25;
  readonly mode?: "preview" | "match";
  readonly coreState?: CoreGameState | null;
  readonly currentPhase?: PhaseType;
  readonly myWarlordId?: WarlordId | null;
  readonly units?: readonly UnitState[];
  readonly cities?: readonly CityOwnershipState[];
  readonly dynamicRelicDrops?: readonly DynamicRelicDropPoint[];
  readonly draftOrders?: readonly OrderInput[];
  readonly lastRoundResolution?: RoundResolution | null;
  readonly showLastRoundOverlay?: boolean;
  readonly selectedUnitProvinceId?: string | null;
  readonly selectedAction?: ActionType;
  readonly selectedRelic?: RelicType | null;
  readonly buildSelection?: readonly string[];
  readonly onProvinceClick?: (provinceId: string) => void;
  readonly onProvinceShiftClick?: (provinceId: string, provinceName: string) => void;
  readonly className?: string;
}

const RELIC_BADGE_SYMBOL: Readonly<Record<RelicType, string>> = {
  IRON_HORSE: "M",
  MAGIC_CROSSBOW: "N",
  CO_LOA_SEAL: "A",
};

function getWarlordInitials(warlordId: WarlordId): string {
  const name = WARLORD_MAP[warlordId].name;
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return name.slice(0, 2).toUpperCase();
  const last = parts[parts.length - 1] ?? "";
  const prev = parts[parts.length - 2] ?? "";
  return `${prev[0] ?? ""}${last[0] ?? ""}`.toUpperCase();
}

interface RenderableArrow {
  readonly key: string;
  readonly originId: string;
  readonly targetId: string;
  readonly actionType: ActionType;
  readonly relic: RelicType | null;
  readonly stroke: string;
  readonly isDashed: boolean;
  readonly strokeWidth: number;
  readonly badgeText: string | null;
  readonly markerId: string;
  readonly isResolution: boolean;
  readonly status?: string;
}

const TerrainLayer = memo(function TerrainLayer({ geometry }: { readonly geometry: BoardGeometry }) {
  return (
    <g id="layer-terrain">
      <rect x={0} y={0} width={geometry.viewW} height={geometry.viewH} fill="#4b7a8a" />
      {geometry.ripples.map((rp) => (
        <path
          key={rp.key}
          d={`M ${rp.cx - 5} ${rp.cy} Q ${rp.cx} ${rp.cy - 2.2} ${rp.cx + 5} ${rp.cy}`}
          fill="none"
          stroke="#8eb8c7"
          strokeWidth={0.95}
          strokeLinecap="round"
          opacity={rp.isRiver ? 0.5 : 0.28}
        />
      ))}
      <path
        d={geometry.landmassPath}
        fill="#284650"
        stroke="#284650"
        strokeWidth={5.5}
        strokeLinejoin="round"
      />
      <path
        d={geometry.landmassPath}
        fill="#f5ebd6"
        stroke="#5c4732"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      {geometry.mountains.map((mt) => {
        const cs = geometry.cellSize;
        const cx = mt.x + cs / 2;
        const cy = mt.y + cs / 2 + 2.5;
        const s = cs * 0.42;
        return (
          <g key={mt.key} pointerEvents="none">
            <rect x={mt.x - 0.5} y={mt.y - 0.5} width={cs + 1} height={cs + 1} fill="#dfd1b4" />
            <path
              d={`M ${cx - s} ${cy + s * 0.4} L ${cx - s * 0.22} ${cy - s * 0.85} L ${cx + s * 0.22} ${cy - s * 0.15} L ${cx + s * 0.65} ${cy - s * 0.6} L ${cx + s} ${cy + s * 0.4} Z`}
              fill="#b8a381"
              opacity={0.7}
            />
            <path
              d={`M ${cx - s} ${cy + s * 0.4} L ${cx - s * 0.22} ${cy - s * 0.85} L ${cx + s * 0.22} ${cy - s * 0.15} M ${cx + s * 0.1} ${cy - s * 0.3} L ${cx + s * 0.65} ${cy - s * 0.6} L ${cx + s} ${cy + s * 0.4}`}
              fill="none"
              stroke="#5c4a35"
              strokeWidth={1.1}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      })}
      {geometry.bridges.map((br) => {
        const cs = geometry.cellSize;
        const x = geometry.pad + br.col * cs;
        const y = geometry.pad + br.row * cs;
        const cx = x + cs / 2;
        const cy = y + cs / 2;
        const bw = Math.max(8, cs * 0.44);
        const over = 4;
        if (br.orient === "horizontal") {
          const bx = x - over;
          const by = cy - bw / 2;
          const len = cs + over * 2;
          return (
            <g key={br.key} pointerEvents="none">
              <rect x={bx + 1.5} y={by + 2} width={len - 1} height={bw} rx={2} fill="#1b2e36" opacity={0.4} />
              <rect x={bx} y={by} width={len} height={bw} rx={2} fill="#b08452" stroke="#2c241b" strokeWidth={1} />
              <rect x={bx} y={by - 0.8} width={len} height={2} fill="#5e4021" />
              <rect x={bx} y={by + bw - 1.2} width={len} height={2} fill="#5e4021" />
            </g>
          );
        }
        const bx = cx - bw / 2;
        const by = y - over;
        const len = cs + over * 2;
        return (
          <g key={br.key} pointerEvents="none">
            <rect x={bx + 2} y={by + 1.5} width={bw} height={len - 1} rx={2} fill="#1b2e36" opacity={0.4} />
            <rect x={bx} y={by} width={bw} height={len} rx={2} fill="#b08452" stroke="#2c241b" strokeWidth={1} />
            <rect x={bx - 0.8} y={by} width={2} height={len} fill="#5e4021" />
            <rect x={bx + bw - 1.2} y={by} width={2} height={len} fill="#5e4021" />
          </g>
        );
      })}
    </g>
  );
});

export function MapBoardSvg({
  mapSnapshot,
  mode = "match",
  coreState = null,
  currentPhase = "PHASE_1_ACTION",
  myWarlordId = null,
  units = [],
  cities = [],
  dynamicRelicDrops = [],
  draftOrders = [],
  lastRoundResolution = null,
  showLastRoundOverlay = false,
  selectedUnitProvinceId = null,
  selectedAction = "ATTACK",
  selectedRelic = null,
  buildSelection = [],
  onProvinceClick,
  onProvinceShiftClick,
  className = "",
}: MapBoardSvgProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredProvId, setHoveredProvId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    moved: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (ev: globalThis.WheelEvent): void => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? 1.12 : 0.89;
      setZoom((prev) => Math.max(0.6, Math.min(3.0, Number((prev * factor).toFixed(3)))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
    };
  }, []);

  // Memoize static SVG contour geometry keyed by (preset, seed)
  const geometry = useMemo(
    () => buildBoardGeometry(mapSnapshot, 0.3),
    [mapSnapshot],
  );

  const cityByProvince = useMemo(() => {
    const map = new Map<string, CityOwnershipState>();
    for (const c of cities) map.set(c.provinceId, c);
    return map;
  }, [cities]);

  const unitByProvince = useMemo(() => {
    const map = new Map<string, UnitState>();
    for (const u of units) map.set(u.provinceId, u);
    return map;
  }, [units]);

  const dropSet = useMemo(
    () => new Set(dynamicRelicDrops.map((d) => d.provinceId)),
    [dynamicRelicDrops],
  );

  // Move dots calculated directly via @diplomacy-chess/game-core
  const validTargets = useMemo(() => {
    if (
      mode !== "match" ||
      !coreState ||
      !myWarlordId ||
      currentPhase !== "PHASE_1_ACTION" ||
      !selectedUnitProvinceId
    ) {
      return [];
    }
    const hooks = createRelicPlugin(coreState.config);
    return getValidTargets(
      coreState,
      myWarlordId,
      selectedUnitProvinceId,
      selectedAction,
      selectedRelic,
      hooks,
    );
  }, [mode, coreState, myWarlordId, currentPhase, selectedUnitProvinceId, selectedAction, selectedRelic]);

  const phase2Highlights = useMemo(() => {
    if (
      mode !== "match" ||
      !coreState ||
      !myWarlordId ||
      currentPhase !== "PHASE_2_BUILD_DISBAND"
    ) {
      return { delta: 0, spawnSet: new Set<string>(), disbandSet: new Set<string>() };
    }
    const delta = getPendingBuildDelta(coreState, myWarlordId);
    if (delta > 0) {
      return {
        delta,
        spawnSet: new Set(getValidSpawnProvinces(coreState, myWarlordId)),
        disbandSet: new Set<string>(),
      };
    }
    if (delta < 0) {
      return {
        delta,
        spawnSet: new Set<string>(),
        disbandSet: new Set(
          units.filter((u) => u.warlordId === myWarlordId).map((u) => u.provinceId),
        ),
      };
    }
    return { delta: 0, spawnSet: new Set<string>(), disbandSet: new Set<string>() };
  }, [mode, coreState, myWarlordId, currentPhase, units]);

  // Compute arrows for draftOrders or lastRoundResolution overlay
  const arrows = useMemo<RenderableArrow[]>(() => {
    if (mode !== "match") return [];

    if (showLastRoundOverlay && lastRoundResolution) {
      const result: RenderableArrow[] = [];
      for (const outcome of lastRoundResolution.outcomes) {
        const order: Order = outcome.order;
        if (order.unitProvinceId === order.targetProvinceId) continue;
        const wlColor = WARLORD_MAP[order.warlordId].color;
        const isDef = order.actionType === "DEFEND";
        result.push({
          key: `res-${order.warlordId}-${order.unitProvinceId}`,
          originId: order.unitProvinceId,
          targetId: order.targetProvinceId,
          actionType: order.actionType,
          relic: order.relic,
          stroke: order.relic === "MAGIC_CROSSBOW" ? "#f59e0b" : isDef ? "#38bdf8" : wlColor,
          isDashed:
            outcome.status === "BOUNCED_EDGE" ||
            outcome.status === "BOUNCED_TILE" ||
            outcome.status === "CUT" ||
            outcome.status === "BLOCKED_DOMINO",
          strokeWidth: outcome.status === "SUCCEEDED" ? 3.2 : 2.1,
          badgeText: outcome.status === "DESTROYED" ? "×" : null,
          markerId:
            order.relic === "MAGIC_CROSSBOW"
              ? "arrowGold"
              : isDef
                ? "arrowBlue"
                : "arrowRed",
          isResolution: true,
          status: outcome.status,
        });
      }
      return result;
    }

    // Group draft orders targeting the same province to apply GDD 8.1 orderIndex rule
    const byTarget = new Map<string, OrderInput[]>();
    for (const order of draftOrders) {
      if (order.unitProvinceId === order.targetProvinceId) continue;
      const group = byTarget.get(order.targetProvinceId) ?? [];
      group.push(order);
      byTarget.set(order.targetProvinceId, group);
    }

    const result: RenderableArrow[] = [];
    for (const [, group] of byTarget.entries()) {
      const sorted = [...group].sort((a, b) => a.orderIndex - b.orderIndex);
      const showRankBadge = sorted.length > 1;
      for (let i = 0; i < sorted.length; i += 1) {
        const order = sorted[i]!;
        const isFirst = i === 0;
        const isDef = order.actionType === "DEFEND";
        const stroke =
          order.relic === "MAGIC_CROSSBOW"
            ? "#f59e0b"
            : order.relic === "CO_LOA_SEAL"
              ? "#fbbf24"
              : isDef
                ? "#38bdf8"
                : order.relic === "IRON_HORSE"
                  ? "#fb923c"
                  : "#ef4444";
        const markerId =
          order.relic === "MAGIC_CROSSBOW" || order.relic === "CO_LOA_SEAL"
            ? "arrowGold"
            : isDef
              ? "arrowBlue"
              : "arrowRed";
        result.push({
          key: `draft-${order.unitProvinceId}-${order.targetProvinceId}`,
          originId: order.unitProvinceId,
          targetId: order.targetProvinceId,
          actionType: order.actionType,
          relic: order.relic,
          stroke,
          isDashed: !isFirst,
          strokeWidth: isFirst ? 3.2 : 2.1,
          badgeText: showRankBadge ? String(i + 1) : null,
          markerId,
          isResolution: false,
        });
      }
    }
    return result;
  }, [mode, showLastRoundOverlay, lastRoundResolution, draftOrders]);

  const selfDefendOrders = useMemo(() => {
    if (mode !== "match") return new Map<string, RelicType | null>();
    const map = new Map<string, RelicType | null>();
    if (!showLastRoundOverlay) {
      for (const order of draftOrders) {
        if (order.actionType === "DEFEND" && order.unitProvinceId === order.targetProvinceId) {
          map.set(order.unitProvinceId, order.relic);
        }
      }
    }
    return map;
  }, [mode, showLastRoundOverlay, draftOrders]);

  const handlePointerDown = (ev: ReactPointerEvent<SVGSVGElement>): void => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      originX: pan.x,
      originY: pan.y,
    };
  };

  const handlePointerMove = (ev: ReactPointerEvent<SVGSVGElement>): void => {
    if (!dragRef.current.active || dragRef.current.pointerId !== ev.pointerId) return;
    const dx = ev.clientX - dragRef.current.startX;
    const dy = ev.clientY - dragRef.current.startY;
    if (!dragRef.current.moved && Math.hypot(dx, dy) > 4) {
      dragRef.current.moved = true;
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
    }
    if (dragRef.current.moved) {
      setPan({ x: dragRef.current.originX + dx, y: dragRef.current.originY + dy });
    }
  };

  const handlePointerUp = (ev: ReactPointerEvent<SVGSVGElement>): void => {
    if (dragRef.current.pointerId === ev.pointerId) {
      if (dragRef.current.moved) {
        try {
          ev.currentTarget.releasePointerCapture?.(ev.pointerId);
        } catch {
          // Ignore if capture was already released
        }
      }
      dragRef.current.active = false;
      dragRef.current.pointerId = null;
    }
  };

  const resetView = (): void => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const selectedProvGeom = selectedUnitProvinceId
    ? geometry.provinceById[selectedUnitProvinceId]
    : undefined;
  const hoveredProvGeom =
    hoveredProvId && hoveredProvId !== selectedUnitProvinceId
      ? geometry.provinceById[hoveredProvId]
      : undefined;

  const opposingSet = useMemo(() => {
    const pairs = new Set<string>();
    for (const a of arrows) {
      pairs.add(`${a.originId}->${a.targetId}`);
    }
    return pairs;
  }, [arrows]);

  const isPreview = mode === "preview";

  return (
    <div className={`relative h-full w-full overflow-hidden rounded-xl border border-amber-900/50 bg-[#2d515d] select-none ${className}`}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${geometry.viewW} ${geometry.viewH}`}
        className="h-full w-full touch-none cursor-grab active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={() => {
          if (dragRef.current.moved) return;
          if (!isPreview && onProvinceClick) {
            onProvinceClick("");
          }
        }}
      >
        <defs>
          <marker id="arrowRed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
          </marker>
          <marker id="arrowBlue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
          </marker>
          <marker id="arrowGold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
          </marker>
        </defs>

        <g transform={`translate(${pan.x.toFixed(1)}, ${pan.y.toFixed(1)}) scale(${zoom.toFixed(3)})`}>
          {/* LAYER 1: Terrain (memoized static layer) */}
          <TerrainLayer geometry={geometry} />

          {/* LAYER 2: Provinces (fill, borders, names, city markers, ? dynamic drops) */}
          <g id="layer-provinces">
            {geometry.provinces.map((prov) => {
              const cityState = cityByProvince.get(prov.id);
              const ownerWarlord = isPreview
                ? prov.sc === "capital" || prov.sc === "home"
                  ? prov.homeFaction
                  : null
                : (cityState?.ownerWarlordId ?? null);
              const wl = ownerWarlord ? WARLORD_MAP[ownerWarlord] : null;
              const isCity = prov.sc !== "none";
              const isCapital = prov.sc === "capital";
              const hasDrop = dropSet.has(prov.id);
              const revealedRelic = cityState?.revealedRelic ?? null;

              return (
                <g
                  key={prov.id}
                  style={{ cursor: isPreview ? "default" : "pointer" }}
                  onMouseEnter={() => setHoveredProvId(prov.id)}
                  onMouseLeave={() => setHoveredProvId((prev) => (prev === prov.id ? null : prev))}
                  onClick={(ev) => {
                    if (dragRef.current.moved) return;
                    ev.stopPropagation();
                    if (ev.shiftKey && onProvinceShiftClick) {
                      onProvinceShiftClick(prov.id, prov.name);
                      return;
                    }
                    if (!isPreview && onProvinceClick) {
                      onProvinceClick(prov.id);
                    }
                  }}
                >
                  <path
                    d={prov.pathD}
                    fill="#f5ebd6"
                    stroke="#6e583e"
                    strokeWidth={1.15}
                    strokeLinejoin="round"
                  />
                  {wl && (
                    <path
                      d={prov.pathD}
                      fill={wl.color}
                      fillOpacity={0.44}
                      stroke={wl.dark}
                      strokeWidth={isCapital ? 2.1 : 1.4}
                      strokeLinejoin="round"
                    />
                  )}
                  {isCity && !wl && (
                    <path
                      d={prov.pathD}
                      fill="#d6c5a3"
                      fillOpacity={0.55}
                      stroke="#6e583e"
                      strokeWidth={1.25}
                      strokeLinejoin="round"
                    />
                  )}
                  {isCity && (
                    <g pointerEvents="none">
                      {isCapital && (
                        <circle
                          cx={prov.cx}
                          cy={prov.cy}
                          r={Math.max(8, geometry.cellSize * 0.42)}
                          fill="none"
                          stroke={wl?.dark ?? "#3b2f21"}
                          strokeWidth={1.8}
                        />
                      )}
                      <circle
                        cx={prov.cx}
                        cy={prov.cy}
                        r={Math.max(5.5, geometry.cellSize * 0.28)}
                        fill={wl ? wl.color : "#f8fafc"}
                        stroke={wl?.dark ?? "#3b2f21"}
                        strokeWidth={1.3}
                      />
                    </g>
                  )}
                  {hasDrop && (
                    <g pointerEvents="none">
                      <circle
                        cx={prov.cx}
                        cy={prov.cy}
                        r={Math.max(8, geometry.cellSize * 0.36)}
                        fill="#f59e0b"
                        stroke="#78350f"
                        strokeWidth={1.6}
                      />
                      <text
                        x={prov.cx}
                        y={prov.cy + 3.5}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={800}
                        fill="#1e1b18"
                      >
                        ?
                      </text>
                    </g>
                  )}
                  {revealedRelic && !cityState?.relicClaimed && (
                    <g pointerEvents="none">
                      <rect
                        x={prov.cx + 5}
                        y={prov.cy - 16}
                        width={12}
                        height={12}
                        rx={3}
                        fill="#fbbf24"
                        stroke="#78350f"
                        strokeWidth={1}
                      />
                      <text
                        x={prov.cx + 11}
                        y={prov.cy - 7}
                        textAnchor="middle"
                        fontSize={8}
                        fontWeight={800}
                        fill="#1e1b18"
                      >
                        {RELIC_BADGE_SYMBOL[revealedRelic]}
                      </text>
                    </g>
                  )}
                  <text
                    x={prov.cx}
                    y={prov.cy + (isCity ? Math.max(13, geometry.cellSize * 0.62) : 3)}
                    textAnchor="middle"
                    fontSize={geometry.cellSize < 22 ? 6.5 : 8}
                    fontWeight={isCapital ? 800 : isCity ? 700 : 600}
                    fill="#2c241b"
                    stroke="#f5ebd6"
                    strokeWidth={2.2}
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {prov.name}
                  </text>
                </g>
              );
            })}
          </g>

          {/* LAYER 3: #layer-selection (always ABOVE provinces, below dots/arrows/units) */}
          <g id="layer-selection" pointerEvents="none">
            {hoveredProvGeom && (
              <path
                d={hoveredProvGeom.pathD}
                fill="none"
                stroke="#fde68a"
                strokeWidth={2.2}
                strokeLinejoin="round"
                opacity={0.75}
              />
            )}
            {selectedProvGeom && (
              <>
                <path
                  d={selectedProvGeom.pathD}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth={4.6}
                  strokeLinejoin="round"
                />
                <path
                  d={selectedProvGeom.pathD}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={2.2}
                  strokeLinejoin="round"
                />
              </>
            )}
          </g>

          {/* LAYER 4: Valid target move dots & Phase 2 build/disband rings */}
          <g id="layer-targets" pointerEvents="none">
            {validTargets.map((targetId) => {
              const targetGeom = geometry.provinceById[targetId];
              if (!targetGeom) return null;
              const targetUnit = unitByProvince.get(targetId);
              const isEnemy = targetUnit !== undefined && targetUnit.warlordId !== myWarlordId;

              if (selectedAction === "DEFEND") {
                const isSeal = selectedRelic === "CO_LOA_SEAL";
                return (
                  <g key={`tgt-${targetId}`}>
                    <circle
                      cx={targetGeom.cx}
                      cy={targetGeom.cy}
                      r={10.5}
                      fill={isSeal ? "#f59e0b" : "#0ea5e9"}
                      fillOpacity={0.32}
                      stroke={isSeal ? "#fbbf24" : "#38bdf8"}
                      strokeWidth={2.2}
                    />
                  </g>
                );
              }

              return (
                <circle
                  key={`tgt-${targetId}`}
                  cx={targetGeom.cx}
                  cy={targetGeom.cy}
                  r={isEnemy ? 9 : 6.5}
                  fill={isEnemy ? "#ef4444" : "#22c55e"}
                  fillOpacity={isEnemy ? 0.45 : 0.85}
                  stroke={isEnemy ? "#fecaca" : "#dcfce7"}
                  strokeWidth={isEnemy ? 2.2 : 1.5}
                />
              );
            })}

            {[...phase2Highlights.spawnSet].map((pid) => {
              const pg = geometry.provinceById[pid];
              if (!pg) return null;
              const picked = buildSelection.includes(pid);
              return (
                <circle
                  key={`spawn-${pid}`}
                  cx={pg.cx}
                  cy={pg.cy}
                  r={12}
                  fill={picked ? "#22c55e" : "#22c55e"}
                  fillOpacity={picked ? 0.55 : 0.22}
                  stroke={picked ? "#ffffff" : "#4ade80"}
                  strokeWidth={picked ? 3 : 2}
                  strokeDasharray={picked ? "none" : "4 2"}
                />
              );
            })}

            {[...phase2Highlights.disbandSet].map((pid) => {
              const pg = geometry.provinceById[pid];
              if (!pg) return null;
              const picked = buildSelection.includes(pid);
              return (
                <circle
                  key={`disband-${pid}`}
                  cx={pg.cx}
                  cy={pg.cy}
                  r={12.5}
                  fill={picked ? "#ef4444" : "none"}
                  fillOpacity={picked ? 0.5 : 0}
                  stroke="#ef4444"
                  strokeWidth={picked ? 3 : 2}
                  strokeDasharray={picked ? "none" : "4 2"}
                />
              );
            })}
          </g>

          {/* LAYER 5: Order arrows & orderIndex rank badges */}
          <g id="layer-orders" pointerEvents="none">
            {arrows.map((arrow) => {
              const from = geometry.provinceById[arrow.originId];
              const to = geometry.provinceById[arrow.targetId];
              if (!from || !to) return null;
              const isOpposing = opposingSet.has(`${arrow.targetId}->${arrow.originId}`);
              const offset = arrow.relic === "IRON_HORSE" ? 12 : isOpposing ? 8 : 0;
              const curved = computeArrowPath(from.cx, from.cy, to.cx, to.cy, offset);
              return (
                <g key={arrow.key} opacity={arrow.isResolution ? 0.92 : 0.95}>
                  <path
                    d={curved.pathD}
                    fill="none"
                    stroke="#0f172a"
                    strokeWidth={arrow.strokeWidth + 2}
                    strokeLinecap="round"
                    strokeDasharray={arrow.isDashed ? "6 4" : undefined}
                    opacity={0.45}
                  />
                  <path
                    d={curved.pathD}
                    fill="none"
                    stroke={arrow.stroke}
                    strokeWidth={arrow.strokeWidth}
                    strokeLinecap="round"
                    strokeDasharray={arrow.isDashed ? "6 4" : undefined}
                    markerEnd={`url(#${arrow.markerId})`}
                  />
                  {arrow.badgeText && (
                    <g>
                      <circle
                        cx={curved.midX}
                        cy={curved.midY}
                        r={7}
                        fill="#0f172a"
                        stroke={arrow.stroke}
                        strokeWidth={1.6}
                      />
                      <text
                        x={curved.midX}
                        y={curved.midY + 2.8}
                        textAnchor="middle"
                        fontSize={8.5}
                        fontWeight={800}
                        fill="#f8fafc"
                      >
                        {arrow.badgeText}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* LAYER 6: Units */}
          {!isPreview && (
            <g id="layer-units" pointerEvents="none">
              {units.map((unit) => {
                const pg = geometry.provinceById[unit.provinceId];
                if (!pg) return null;
                const wl = WARLORD_MAP[unit.warlordId];
                const isMine = unit.warlordId === myWarlordId;
                const isSelected = unit.provinceId === selectedUnitProvinceId;
                const selfDefRelic = selfDefendOrders.get(unit.provinceId);
                const r = Math.max(7.5, geometry.cellSize * 0.34);

                return (
                  <g key={`unit-${unit.provinceId}`}>
                    {selfDefRelic !== undefined && (
                      <circle
                        cx={pg.cx}
                        cy={pg.cy}
                        r={r + 4}
                        fill="none"
                        stroke={selfDefRelic === "CO_LOA_SEAL" ? "#fbbf24" : "#38bdf8"}
                        strokeWidth={2.4}
                      />
                    )}
                    {isMine && (
                      <circle
                        cx={pg.cx}
                        cy={pg.cy}
                        r={r + 2}
                        fill="none"
                        stroke={isSelected ? "#ffffff" : "#fef08a"}
                        strokeWidth={isSelected ? 2.2 : 1.3}
                      />
                    )}
                    <circle
                      cx={pg.cx}
                      cy={pg.cy}
                      r={r}
                      fill={wl.color}
                      stroke={wl.dark}
                      strokeWidth={2}
                    />
                    <text
                      x={pg.cx}
                      y={pg.cy + 2.8}
                      textAnchor="middle"
                      fontSize={geometry.cellSize < 22 ? 6.2 : 7.5}
                      fontWeight={800}
                      fill="#ffffff"
                    >
                      {getWarlordInitials(unit.warlordId)}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
        </g>
      </svg>

      {/* Zoom controls */}
      <div className="absolute right-3 bottom-3 flex items-center gap-1 rounded-lg border border-amber-700/40 bg-slate-900/85 p-1 text-xs text-slate-100 shadow-lg backdrop-blur">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.6, Number((z * 0.85).toFixed(2))))}
          className="h-7 w-7 rounded hover:bg-slate-700"
          title="Thu nhỏ bản đồ"
          aria-label="Thu nhỏ bản đồ"
        >
          −
        </button>
        <span className="min-w-[42px] text-center font-mono text-[11px] text-amber-200">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(3.0, Number((z * 1.18).toFixed(2))))}
          className="h-7 w-7 rounded hover:bg-slate-700"
          title="Phóng to bản đồ"
          aria-label="Phóng to bản đồ"
        >
          +
        </button>
        <button
          type="button"
          onClick={resetView}
          className="rounded px-2 py-1 text-[11px] hover:bg-slate-700"
          title="Đặt lại khung nhìn bản đồ"
          aria-label="Đặt lại khung nhìn bản đồ"
        >
          Vừa khung
        </button>
      </div>
    </div>
  );
}
