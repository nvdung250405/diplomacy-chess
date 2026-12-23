import {
  WARLORDS,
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
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ARROW_COLORS, classifyArrowVisual } from "./arrows.js";
import { buildBoardGeometry, computeArrowPath, type BoardGeometry } from "./geometry.js";
import {
  DRAG_THRESHOLD_MOUSE_PX,
  DRAG_THRESHOLD_TOUCH_PX,
  LONG_PRESS_DURATION_MS,
  MAX_MAP_ZOOM,
  MIN_MAP_ZOOM,
  computePinchTransform,
  computeSvgScale,
  type Point2D,
} from "./touch-math.js";

export const SHOW_PROVINCE_LABELS_STORAGE_KEY = "daiviet_show_province_labels";

export function loadShowProvinceLabels(defaultValue = true): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return defaultValue;
    const raw = window.localStorage.getItem(SHOW_PROVINCE_LABELS_STORAGE_KEY);
    if (raw === null) return defaultValue;
    return raw !== "false";
  } catch {
    return defaultValue;
  }
}

export function saveShowProvinceLabels(show: boolean): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(SHOW_PROVINCE_LABELS_STORAGE_KEY, String(show));
  } catch {
    // Ignore storage quota or privacy-mode failures
  }
}

export interface MapBoardSvgHandle {
  panBy: (dx: number, dy: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  toggleProvinceLabels: () => void;
}

export interface MapBoardSvgProps {
  readonly mapSnapshot: MapSnapshotV25;
  readonly mode?: "preview" | "match" | "replay";
  readonly readOnly?: boolean;
  readonly coreState?: CoreGameState | null;
  readonly currentPhase?: PhaseType;
  readonly myWarlordId?: WarlordId | null;
  readonly units?: readonly UnitState[];
  readonly cities?: readonly CityOwnershipState[];
  readonly dynamicRelicDrops?: readonly DynamicRelicDropPoint[];
  readonly draftOrders?: readonly OrderInput[];
  readonly lastRoundResolution?: RoundResolution | null;
  readonly showLastRoundOverlay?: boolean;
  readonly phase2FxResolution?: RoundResolution | null;
  readonly showProvinceLabels?: boolean;
  readonly selectedUnitProvinceId?: string | null;
  readonly selectedAction?: ActionType;
  readonly selectedRelic?: RelicType | null;
  readonly buildSelection?: readonly string[];
  readonly disbandMode?: boolean;
  readonly pendingBuildDelta?: number;
  readonly validSpawnProvinceIds?: readonly string[];
  readonly keyboardTargetProvinceId?: string | null;
  readonly onProvinceClick?: (provinceId: string) => void;
  readonly onProvinceShiftClick?: (provinceId: string, provinceName: string) => void;
  readonly onProvinceRightClick?: (provinceId: string) => void;
  readonly onProvinceDoubleClick?: (provinceId: string) => void;
  readonly className?: string;
}

const RELIC_BADGE_SYMBOL: Readonly<Record<RelicType, string>> = {
  IRON_HORSE: "M",
  MAGIC_CROSSBOW: "N",
  CO_LOA_SEAL: "A",
};

const RELIC_NAME_VI: Readonly<Record<RelicType, string>> = {
  IRON_HORSE: "Ngựa Sắt",
  MAGIC_CROSSBOW: "Nỏ Thần",
  CO_LOA_SEAL: "Ấn Cổ Loa",
};

function getWarlordInitials(warlordId: WarlordId): string {
  const name = WARLORD_MAP[warlordId].name;
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return name.slice(0, 2).toUpperCase();
  const last = parts[parts.length - 1] ?? "";
  const prev = parts[parts.length - 2] ?? "";
  return `${prev[0] ?? ""}${last[0] ?? ""}`.toUpperCase();
}

export function buildStarPoints(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const angle = (-Math.PI / 2) + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(" ");
}

export function buildDiamondPoints(cx: number, cy: number, radius: number): string {
  return [
    `${cx.toFixed(2)},${(cy - radius).toFixed(2)}`,
    `${(cx + radius).toFixed(2)},${cy.toFixed(2)}`,
    `${cx.toFixed(2)},${(cy + radius).toFixed(2)}`,
    `${(cx - radius).toFixed(2)},${cy.toFixed(2)}`,
  ].join(" ");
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

export const LEGEND_ITEMS: readonly { readonly color: string; readonly dashed?: boolean; readonly label: string }[] = [
  { color: ARROW_COLORS.PRIMARY_ATTACK, label: "Tiến công (nét liền)" },
  { color: ARROW_COLORS.SUPPORT_ATTACK, dashed: true, label: "Hỗ trợ (nét đứt)" },
  { color: ARROW_COLORS.TRAIN_OWN, label: "Nối quân (vào quân ta)" },
  { color: ARROW_COLORS.DEFEND, label: "Phòng thủ / Hỗ trợ thủ" },
  { color: ARROW_COLORS.RELIC_GOLD, label: "Ngựa Sắt / Ấn Cổ Loa" },
  { color: ARROW_COLORS.CROSSBOW_PURPLE, label: "Nỏ Thần (bắn xa)" },
];

export const MapBoardSvg = forwardRef<MapBoardSvgHandle, MapBoardSvgProps>(function MapBoardSvg(
  {
    mapSnapshot,
    mode = "match",
    readOnly = false,
    coreState = null,
    currentPhase = "PHASE_1_ACTION",
    myWarlordId = null,
    units = [],
    cities = [],
    dynamicRelicDrops = [],
    draftOrders = [],
    lastRoundResolution = null,
    showLastRoundOverlay = false,
    phase2FxResolution = null,
    showProvinceLabels: controlledShowLabels,
    selectedUnitProvinceId = null,
    selectedAction = "ATTACK",
    selectedRelic = null,
    buildSelection = [],
    disbandMode = false,
    pendingBuildDelta,
    validSpawnProvinceIds,
    keyboardTargetProvinceId = null,
    onProvinceClick,
    onProvinceShiftClick,
    onProvinceRightClick,
    onProvinceDoubleClick,
    className = "",
  },
  ref,
) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredProvId, setHoveredProvId] = useState<string | null>(null);
  const [internalShowLabels, setInternalShowLabels] = useState(() => loadShowProvinceLabels(true));
  const showProvinceLabels = controlledShowLabels ?? internalShowLabels;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomRef = useRef(1);
  const panRef = useRef<Point2D>({ x: 0, y: 0 });
  const activePointersRef = useRef(new Map<number, Point2D>());
  const pinchRef = useRef<{
    startZoom: number;
    startPan: Point2D;
    startDist: number;
    startMidSvg: Point2D;
  } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number | null;
    pointerType: string;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    moved: false,
    pointerId: null,
    pointerType: "mouse",
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  zoomRef.current = zoom;
  panRef.current = pan;

  const clearLongPressTimer = useCallback((): void => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearLongPressTimer, [clearLongPressTimer]);

  const resetView = useCallback((): void => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const zoomIn = useCallback((): void => {
    setZoom((z) => {
      const next = Math.min(MAX_MAP_ZOOM, Number((z * 1.18).toFixed(2)));
      zoomRef.current = next;
      return next;
    });
  }, []);

  const zoomOut = useCallback((): void => {
    setZoom((z) => {
      const next = Math.max(MIN_MAP_ZOOM, Number((z * 0.85).toFixed(2)));
      zoomRef.current = next;
      return next;
    });
  }, []);

  const panBy = useCallback((dx: number, dy: number): void => {
    setPan((prev) => {
      const next = { x: prev.x + dx, y: prev.y + dy };
      panRef.current = next;
      return next;
    });
  }, []);

  const toggleProvinceLabels = useCallback((): void => {
    setInternalShowLabels((prev) => {
      const next = !prev;
      saveShowProvinceLabels(next);
      return next;
    });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      panBy,
      zoomIn,
      zoomOut,
      resetView,
      toggleProvinceLabels,
    }),
    [panBy, zoomIn, zoomOut, resetView, toggleProvinceLabels],
  );

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (ev: globalThis.WheelEvent): void => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? 1.12 : 0.89;
      setZoom((prev) => {
        const next = Math.max(MIN_MAP_ZOOM, Math.min(MAX_MAP_ZOOM, Number((prev * factor).toFixed(3))));
        zoomRef.current = next;
        return next;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
    };
  }, []);

  // Memoize static SVG contour geometry keyed by (preset, seed)
  const geometry = useMemo(() => buildBoardGeometry(mapSnapshot, 0.3), [mapSnapshot]);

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

  const orderedMineSet = useMemo(() => {
    const set = new Set<string>();
    for (const order of draftOrders) {
      set.add(order.unitProvinceId);
    }
    return set;
  }, [draftOrders]);

  const isPreview = mode === "preview";
  const isInteractive = mode === "match" && !readOnly;

  // Move dots calculated directly via @diplomacy-chess/game-core
  const validTargets = useMemo(() => {
    if (
      !isInteractive ||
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
  }, [isInteractive, coreState, myWarlordId, currentPhase, selectedUnitProvinceId, selectedAction, selectedRelic]);

  const buildHighlights = useMemo(() => {
    const empty = {
      delta: 0,
      spawnSet: new Set<string>(),
      ghostSpawnSet: new Set<string>(),
      disbandSet: new Set<string>(),
      markedDisbandSet: new Set<string>(),
    };
    if (!isInteractive || !coreState || !myWarlordId) return empty;

    const isPhase1 = currentPhase === "PHASE_1_ACTION";
    const isPhase2 = currentPhase === "PHASE_2_BUILD_DISBAND";
    if (!isPhase1 && !isPhase2) return empty;

    const delta = pendingBuildDelta ?? getPendingBuildDelta(coreState, myWarlordId);
    if (delta === 0) return empty;

    if (delta > 0) {
      const validList = validSpawnProvinceIds ?? getValidSpawnProvinces(coreState, myWarlordId);
      const validSet = new Set(validList);
      const ghostSpawnSet = new Set(buildSelection.filter((id) => validSet.has(id)));
      const showUnselectedRings = isPhase2 || selectedUnitProvinceId === null;
      return {
        delta,
        spawnSet: showUnselectedRings ? validSet : new Set<string>(),
        ghostSpawnSet,
        disbandSet: new Set<string>(),
        markedDisbandSet: new Set<string>(),
      };
    }

    const ownUnitIds = units.filter((u) => u.warlordId === myWarlordId).map((u) => u.provinceId);
    const ownUnitSet = new Set(ownUnitIds);
    const markedDisbandSet = new Set(buildSelection.filter((id) => ownUnitSet.has(id)));
    const showDisbandRings =
      isPhase2 || (isPhase1 && disbandMode && selectedUnitProvinceId === null);
    return {
      delta,
      spawnSet: new Set<string>(),
      ghostSpawnSet: new Set<string>(),
      disbandSet: showDisbandRings ? ownUnitSet : new Set<string>(),
      markedDisbandSet,
    };
  }, [
    mode,
    coreState,
    myWarlordId,
    currentPhase,
    pendingBuildDelta,
    validSpawnProvinceIds,
    buildSelection,
    selectedUnitProvinceId,
    disbandMode,
    units,
  ]);

  // Compute arrows for draftOrders or lastRoundResolution overlay
  const arrows = useMemo<RenderableArrow[]>(() => {
    if (isPreview) return [];

    if (showLastRoundOverlay && lastRoundResolution) {
      const result: RenderableArrow[] = [];
      for (const outcome of lastRoundResolution.outcomes) {
        const order: Order = outcome.order;
        if (order.unitProvinceId === order.targetProvinceId) continue;
        const wlColor = WARLORD_MAP[order.warlordId].color;
        const failed =
          outcome.status === "BOUNCED_EDGE" ||
          outcome.status === "BOUNCED_TILE" ||
          outcome.status === "CUT" ||
          outcome.status === "BLOCKED_DOMINO";
        const visual = classifyArrowVisual({
          actionType: order.actionType,
          relic: order.relic,
          warlordId: order.warlordId,
          warlordColor: wlColor,
          isPrimary: true,
          isTrainToOwnUnit: false,
          isResolution: true,
          resolutionFailed: failed,
        });
        result.push({
          key: `res-${order.warlordId}-${order.unitProvinceId}`,
          originId: order.unitProvinceId,
          targetId: order.targetProvinceId,
          actionType: order.actionType,
          relic: order.relic,
          stroke: visual.stroke,
          isDashed: visual.isDashed,
          strokeWidth: visual.strokeWidth,
          badgeText: outcome.status === "DESTROYED" ? "×" : null,
          markerId: visual.markerId,
          isResolution: true,
          status: outcome.status,
        });
      }
      return result;
    }

    if (!isInteractive) return [];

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
        const targetUnit = unitByProvince.get(order.targetProvinceId);
        const isTrainToOwnUnit =
          order.actionType === "ATTACK" &&
          targetUnit !== undefined &&
          targetUnit.warlordId === myWarlordId;
        const visual = classifyArrowVisual({
          actionType: order.actionType,
          relic: order.relic,
          isPrimary: isFirst,
          isTrainToOwnUnit,
          isResolution: false,
        });
        result.push({
          key: `draft-${order.unitProvinceId}-${order.targetProvinceId}`,
          originId: order.unitProvinceId,
          targetId: order.targetProvinceId,
          actionType: order.actionType,
          relic: order.relic,
          stroke: visual.stroke,
          isDashed: visual.isDashed,
          strokeWidth: visual.strokeWidth,
          badgeText: showRankBadge ? String(i + 1) : null,
          markerId: visual.markerId,
          isResolution: false,
        });
      }
    }
    return result;
  }, [isPreview, isInteractive, showLastRoundOverlay, lastRoundResolution, draftOrders, unitByProvince, myWarlordId]);

  const selfDefendOrders = useMemo(() => {
    if (!isInteractive) return new Map<string, RelicType | null>();
    const map = new Map<string, RelicType | null>();
    if (!showLastRoundOverlay) {
      for (const order of draftOrders) {
        if (order.actionType === "DEFEND" && order.unitProvinceId === order.targetProvinceId) {
          map.set(order.unitProvinceId, order.relic);
        }
      }
    }
    return map;
  }, [isInteractive, showLastRoundOverlay, draftOrders]);

  const clientToSvgPoint = (clientX: number, clientY: number): Point2D => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { x: clientX, y: clientY };
    }
    const scale = computeSvgScale(rect.width, rect.height, geometry.viewW, geometry.viewH);
    const offsetX = (rect.width - geometry.viewW * scale) / 2;
    const offsetY = (rect.height - geometry.viewH * scale) / 2;
    return {
      x: (clientX - rect.left - offsetX) / scale,
      y: (clientY - rect.top - offsetY) / scale,
    };
  };

  const getPinchMetrics = (pointers: Map<number, Point2D>): { dist: number; midSvg: Point2D } | null => {
    const entries = [...pointers.values()];
    const p1 = entries[0];
    const p2 = entries[1];
    if (!p1 || !p2) return null;
    const s1 = clientToSvgPoint(p1.x, p1.y);
    const s2 = clientToSvgPoint(p2.x, p2.y);
    return {
      dist: Math.hypot(s2.x - s1.x, s2.y - s1.y),
      midSvg: { x: (s1.x + s2.x) / 2, y: (s1.y + s2.y) / 2 },
    };
  };

  const handlePointerDown = (ev: ReactPointerEvent<SVGSVGElement>): void => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;

    activePointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (activePointersRef.current.size === 1) {
      longPressTriggeredRef.current = false;
      pinchRef.current = null;
      dragRef.current = {
        active: true,
        moved: false,
        pointerId: ev.pointerId,
        pointerType: ev.pointerType,
        startX: ev.clientX,
        startY: ev.clientY,
        originX: panRef.current.x,
        originY: panRef.current.y,
      };
      return;
    }

    if (activePointersRef.current.size === 2) {
      clearLongPressTimer();
      dragRef.current.moved = true;
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
      const metrics = getPinchMetrics(activePointersRef.current);
      if (metrics) {
        pinchRef.current = {
          startZoom: zoomRef.current,
          startPan: { x: panRef.current.x, y: panRef.current.y },
          startDist: metrics.dist,
          startMidSvg: metrics.midSvg,
        };
      }
    }
  };

  const handlePointerMove = (ev: ReactPointerEvent<SVGSVGElement>): void => {
    if (!activePointersRef.current.has(ev.pointerId)) return;
    activePointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (activePointersRef.current.size === 2 && pinchRef.current) {
      const metrics = getPinchMetrics(activePointersRef.current);
      if (!metrics) return;
      const next = computePinchTransform({
        startZoom: pinchRef.current.startZoom,
        startPan: pinchRef.current.startPan,
        startDist: pinchRef.current.startDist,
        startMidSvg: pinchRef.current.startMidSvg,
        currentDist: metrics.dist,
        currentMidSvg: metrics.midSvg,
        minZoom: MIN_MAP_ZOOM,
        maxZoom: MAX_MAP_ZOOM,
      });
      zoomRef.current = next.zoom;
      panRef.current = next.pan;
      setZoom(next.zoom);
      setPan(next.pan);
      return;
    }

    if (
      activePointersRef.current.size !== 1 ||
      !dragRef.current.active ||
      dragRef.current.pointerId !== ev.pointerId
    ) {
      return;
    }

    const dxClient = ev.clientX - dragRef.current.startX;
    const dyClient = ev.clientY - dragRef.current.startY;
    const threshold =
      dragRef.current.pointerType === "touch" ? DRAG_THRESHOLD_TOUCH_PX : DRAG_THRESHOLD_MOUSE_PX;

    if (!dragRef.current.moved && Math.hypot(dxClient, dyClient) > threshold) {
      clearLongPressTimer();
      dragRef.current.moved = true;
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
    }

    if (dragRef.current.moved) {
      const rect = svgRef.current?.getBoundingClientRect();
      const scale = rect ? computeSvgScale(rect.width, rect.height, geometry.viewW, geometry.viewH) : 1;
      const nextPan = {
        x: dragRef.current.originX + dxClient / scale,
        y: dragRef.current.originY + dyClient / scale,
      };
      panRef.current = nextPan;
      setPan(nextPan);
    }
  };

  const handlePointerUp = (ev: ReactPointerEvent<SVGSVGElement>): void => {
    clearLongPressTimer();
    activePointersRef.current.delete(ev.pointerId);
    try {
      ev.currentTarget.releasePointerCapture?.(ev.pointerId);
    } catch {
      // Ignore if capture was already released
    }

    // Re-anchor the remaining finger when transitioning from pinch (2) back to pan (1).
    if (activePointersRef.current.size === 1) {
      pinchRef.current = null;
      const remaining = activePointersRef.current.entries().next().value;
      if (remaining) {
        const [remId, remPos] = remaining;
        dragRef.current = {
          active: true,
          moved: true,
          pointerId: remId,
          pointerType: "touch",
          startX: remPos.x,
          startY: remPos.y,
          originX: panRef.current.x,
          originY: panRef.current.y,
        };
      }
      return;
    }

    if (activePointersRef.current.size === 0) {
      pinchRef.current = null;
      dragRef.current.active = false;
      dragRef.current.pointerId = null;
    }
  };

  const handleProvinceTouchStart = (ev: ReactPointerEvent<SVGGElement>, provinceId: string): void => {
    if (ev.pointerType !== "touch" || !isInteractive || !onProvinceRightClick) return;
    if (activePointersRef.current.size > 0 || !orderedMineSet.has(provinceId)) return;
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      if (activePointersRef.current.size !== 1 || dragRef.current.moved) return;
      longPressTriggeredRef.current = true;
      dragRef.current.moved = true;
      onProvinceRightClick(provinceId);
      navigator.vibrate?.(15);
    }, LONG_PRESS_DURATION_MS);
  };

  const selectedProvGeom = selectedUnitProvinceId
    ? geometry.provinceById[selectedUnitProvinceId]
    : undefined;
  const hoveredProvGeom =
    hoveredProvId && hoveredProvId !== selectedUnitProvinceId
      ? geometry.provinceById[hoveredProvId]
      : undefined;
  const inspectedProv = hoveredProvId ? geometry.provinceById[hoveredProvId] : undefined;

  const opposingSet = useMemo(() => {
    const pairs = new Set<string>();
    for (const a of arrows) {
      pairs.add(`${a.originId}->${a.targetId}`);
    }
    return pairs;
  }, [arrows]);

  const unitRadius = Math.max(7.5, geometry.cellSize * 0.34);

  const fxMoves = useMemo(() => {
    const map = new Map<string, { dx: number; dy: number; kind: "slide" | "bounce" }>();
    if (!phase2FxResolution) return map;
    for (const outcome of phase2FxResolution.outcomes) {
      const origin = geometry.provinceById[outcome.order.unitProvinceId];
      if (!origin) continue;
      if (
        outcome.status === "SUCCEEDED" &&
        outcome.movedTo &&
        outcome.movedTo !== outcome.order.unitProvinceId
      ) {
        const dest = geometry.provinceById[outcome.movedTo];
        if (dest) {
          map.set(outcome.movedTo, {
            dx: origin.cx - dest.cx,
            dy: origin.cy - dest.cy,
            kind: "slide",
          });
        }
      } else if (
        (outcome.status === "BOUNCED_TILE" ||
          outcome.status === "BOUNCED_EDGE" ||
          outcome.status === "BLOCKED_DOMINO") &&
        outcome.order.targetProvinceId !== outcome.order.unitProvinceId
      ) {
        const target = geometry.provinceById[outcome.order.targetProvinceId];
        if (target) {
          map.set(outcome.order.unitProvinceId, {
            dx: (target.cx - origin.cx) * 0.35,
            dy: (target.cy - origin.cy) * 0.35,
            kind: "bounce",
          });
        }
      }
    }
    return map;
  }, [phase2FxResolution, geometry.provinceById]);

  const fxCrossbowBeams = useMemo(() => {
    if (!phase2FxResolution) return [];
    const beams: Array<{ key: string; x1: number; y1: number; x2: number; y2: number }> = [];
    for (const outcome of phase2FxResolution.outcomes) {
      if (outcome.order.relic !== "MAGIC_CROSSBOW") continue;
      if (outcome.order.unitProvinceId === outcome.order.targetProvinceId) continue;
      const from = geometry.provinceById[outcome.order.unitProvinceId];
      const to = geometry.provinceById[outcome.order.targetProvinceId];
      if (!from || !to) continue;
      beams.push({
        key: `beam-${outcome.order.warlordId}-${outcome.order.unitProvinceId}-${outcome.order.targetProvinceId}`,
        x1: from.cx,
        y1: from.cy,
        x2: to.cx,
        y2: to.cy,
      });
    }
    return beams;
  }, [phase2FxResolution, geometry.provinceById]);

  const destroyedOverlayIds = useMemo(() => {
    if (!showLastRoundOverlay || !lastRoundResolution) return [];
    const ids = new Set<string>();
    for (const d of lastRoundResolution.destroyedUnits) {
      ids.add(d.provinceId);
    }
    return [...ids];
  }, [showLastRoundOverlay, lastRoundResolution]);

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-[#2d515d] select-none ${
        isPreview ? "rounded-xl border border-amber-900/50" : mode === "replay" ? "p-0" : "pt-12 pb-14"
      } ${className}`}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${geometry.viewW} ${geometry.viewH}`}
        className="h-full w-full touch-none cursor-grab active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={(ev) => {
          ev.preventDefault();
          if (isInteractive && onProvinceRightClick) {
            onProvinceRightClick("");
          }
        }}
        onClick={() => {
          if (dragRef.current.moved || longPressTriggeredRef.current) return;
          if (isInteractive && onProvinceClick) {
            onProvinceClick("");
          }
        }}
      >
        <defs>
          <filter id="unitShadow" x="-35%" y="-35%" width="170%" height="170%">
            <feDropShadow
              dx="0"
              dy="1.6"
              stdDeviation="1.2"
              floodColor="#020617"
              floodOpacity="0.6"
            />
          </filter>
          <marker id="arrowRed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={ARROW_COLORS.PRIMARY_ATTACK} />
          </marker>
          <marker id="arrowOrange" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={ARROW_COLORS.SUPPORT_ATTACK} />
          </marker>
          <marker id="arrowGreen" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={ARROW_COLORS.TRAIN_OWN} />
          </marker>
          <marker id="arrowBlue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={ARROW_COLORS.DEFEND} />
          </marker>
          <marker id="arrowGold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={ARROW_COLORS.RELIC_GOLD} />
          </marker>
          <marker id="arrowPurple" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill={ARROW_COLORS.CROSSBOW_PURPLE} />
          </marker>
          {WARLORDS.map((wl) => (
            <marker
              key={wl.id}
              id={`arrow-wl-${wl.id}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={wl.color} />
            </marker>
          ))}
        </defs>

        <g transform={`translate(${pan.x.toFixed(1)}, ${pan.y.toFixed(1)}) scale(${zoom.toFixed(3)})`}>
          {/* LAYER 1: Terrain (memoized static layer) */}
          <TerrainLayer geometry={geometry} />

          {/* LAYER 2: Provinces (fill, uniform border, city markers, ? dynamic drops) */}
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
                  data-province-id={prov.id}
                  style={{ cursor: isInteractive ? "pointer" : "default" }}
                  onPointerDown={(ev) => handleProvinceTouchStart(ev, prov.id)}
                  onMouseEnter={() => setHoveredProvId(prov.id)}
                  onMouseLeave={() => setHoveredProvId((prev) => (prev === prov.id ? null : prev))}
                  onContextMenu={(ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    if (isInteractive && onProvinceRightClick) {
                      onProvinceRightClick(prov.id);
                    }
                  }}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    if (isInteractive && onProvinceDoubleClick) {
                      onProvinceDoubleClick(prov.id);
                    }
                  }}
                  onClick={(ev) => {
                    if (dragRef.current.moved || longPressTriggeredRef.current) return;
                    ev.stopPropagation();
                    if (ev.shiftKey && isInteractive && onProvinceShiftClick) {
                      onProvinceShiftClick(prov.id, prov.name);
                      return;
                    }
                    if (isInteractive && onProvinceClick) {
                      onProvinceClick(prov.id);
                    }
                  }}
                >
                  <path d={prov.pathD} fill="#f5ebd6" stroke="none" />
                  {wl && (
                    <path
                      d={prov.pathD}
                      fill={wl.color}
                      fillOpacity={0.44}
                      stroke="none"
                    />
                  )}
                  {isCity && !wl && (
                    <path
                      d={prov.pathD}
                      fill="#d6c5a3"
                      fillOpacity={0.55}
                      stroke="none"
                    />
                  )}
                  <path
                    d={prov.pathD}
                    fill="none"
                    stroke="#6e583e"
                    strokeWidth={1.15}
                    strokeLinejoin="round"
                    pointerEvents="none"
                  />
                  {isCity && (
                    <g pointerEvents="none">
                      {isCapital ? (
                        <polygon
                          points={buildStarPoints(
                            prov.cx,
                            prov.cy,
                            Math.max(12, geometry.cellSize * 0.52),
                            Math.max(12, geometry.cellSize * 0.52) * 0.48,
                          )}
                          fill={wl ? wl.color : "#f8fafc"}
                          stroke={wl?.dark ?? "#3b2f21"}
                          strokeWidth={1.5}
                          strokeLinejoin="round"
                        />
                      ) : (
                        (() => {
                          const s = Math.max(13, geometry.cellSize * 0.6);
                          const innerS = s * 0.56;
                          return (
                            <>
                              <rect
                                x={prov.cx - s / 2}
                                y={prov.cy - s / 2}
                                width={s}
                                height={s}
                                rx={2}
                                fill={wl ? wl.color : "#f8fafc"}
                                fillOpacity={wl ? 0.85 : 1}
                                stroke={wl ? wl.dark : "#475569"}
                                strokeWidth={1.4}
                              />
                              <rect
                                x={prov.cx - innerS / 2}
                                y={prov.cy - innerS / 2}
                                width={innerS}
                                height={innerS}
                                rx={1}
                                fill="none"
                                stroke={wl ? wl.dark : "#475569"}
                                strokeOpacity={0.55}
                                strokeWidth={1}
                              />
                            </>
                          );
                        })()
                      )}
                    </g>
                  )}
                  {hasDrop && (
                    <g pointerEvents="none">
                      <polygon
                        points={buildDiamondPoints(
                          prov.cx,
                          prov.cy,
                          Math.max(9.5, geometry.cellSize * 0.42),
                        )}
                        fill="#f59e0b"
                        stroke="#78350f"
                        strokeWidth={1.6}
                        strokeLinejoin="round"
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
                </g>
              );
            })}
          </g>

          {/* LAYER 2.5: #layer-labels (always above all provinces so names are never clipped) */}
          {(isPreview || showProvinceLabels) && (
            <g id="layer-labels" pointerEvents="none">
              {geometry.provinces.map((prov) => {
                const isCity = prov.sc !== "none";
                const isCapital = prov.sc === "capital";
                const hasDrop = dropSet.has(prov.id);
                const hasUnit = !isPreview && unitByProvince.has(prov.id);
                return (
                  <text
                    key={`lbl-${prov.id}`}
                    data-province-id={prov.id}
                    x={prov.cx}
                    y={
                      prov.cy +
                      (isCity || hasUnit || hasDrop ? Math.max(13, geometry.cellSize * 0.62) : 3)
                    }
                    textAnchor="middle"
                    fontSize={geometry.cellSize < 22 ? 6.5 : 8}
                    fontWeight={isCapital ? 800 : isCity ? 700 : 600}
                    fill="#2c241b"
                    stroke="#f5ebd6"
                    strokeWidth={2.2}
                    paintOrder="stroke"
                  >
                    {prov.name}
                  </text>
                );
              })}
            </g>
          )}

          {/* LAYER 3: #layer-selection (always ABOVE provinces/labels, below arrows/units) */}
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

          {/* LAYER 4: Order arrows & orderIndex rank badges */}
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
            {destroyedOverlayIds.map((pid) => {
              const pg = geometry.provinceById[pid];
              if (!pg) return null;
              const cross = Math.max(5.5, unitRadius * 0.65);
              return (
                <g key={`destroyed-x-${pid}`} data-destroyed-unit={pid}>
                  <path
                    d={`M ${(pg.cx - cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx + cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)} M ${(pg.cx + cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx - cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)}`}
                    stroke="#0f172a"
                    strokeWidth={4.4}
                    strokeLinecap="round"
                  />
                  <path
                    d={`M ${(pg.cx - cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx + cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)} M ${(pg.cx + cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx - cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)}`}
                    stroke="#f87171"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}
          </g>

          {/* LAYER 5: Units */}
          {!isPreview && (
            <g id="layer-units" pointerEvents="none">
              {units.map((unit) => {
                const pg = geometry.provinceById[unit.provinceId];
                if (!pg) return null;
                const wl = WARLORD_MAP[unit.warlordId];
                const isMine = unit.warlordId === myWarlordId;
                const isSelected = unit.provinceId === selectedUnitProvinceId;
                const hasDraftOrder = isMine && orderedMineSet.has(unit.provinceId);
                const selfDefRelic = selfDefendOrders.get(unit.provinceId);
                const r = unitRadius;
                const fx = fxMoves.get(unit.provinceId);
                const fxKey = phase2FxResolution ? `-fx${phase2FxResolution.roundNumber}` : "";
                const fxStyle: CSSProperties | undefined = fx
                  ? ({
                      "--dv-dx": `${fx.dx.toFixed(1)}px`,
                      "--dv-dy": `${fx.dy.toFixed(1)}px`,
                    } as CSSProperties)
                  : undefined;

                return (
                  <g
                    key={`unit-${unit.provinceId}${fx ? fxKey : ""}`}
                    className={fx ? (fx.kind === "slide" ? "dv-fx-slide" : "dv-fx-bounce") : undefined}
                    style={fxStyle}
                  >
                    {selfDefRelic !== undefined && (
                      <circle
                        cx={pg.cx}
                        cy={pg.cy}
                        r={r + 4.5}
                        fill="none"
                        stroke={selfDefRelic === "CO_LOA_SEAL" ? "#fbbf24" : "#38bdf8"}
                        strokeWidth={2.4}
                      />
                    )}
                    {isMine && (
                      <circle
                        cx={pg.cx}
                        cy={pg.cy}
                        r={r + 2.2}
                        fill="none"
                        stroke={isSelected ? "#ffffff" : hasDraftOrder ? "#a7f3d0" : "#fef08a"}
                        strokeWidth={isSelected ? 2.4 : hasDraftOrder ? 1.8 : 1.5}
                        strokeDasharray={
                          !isSelected && !hasDraftOrder && currentPhase === "PHASE_1_ACTION"
                            ? "3 2"
                            : undefined
                        }
                      />
                    )}
                    <circle
                      cx={pg.cx}
                      cy={pg.cy}
                      r={r}
                      fill={wl.color}
                      stroke={wl.dark}
                      strokeWidth={2}
                      filter="url(#unitShadow)"
                    />
                    <circle
                      cx={pg.cx}
                      cy={pg.cy}
                      r={Math.max(2, r - 1.8)}
                      fill="none"
                      stroke="#ffffff"
                      strokeOpacity={0.32}
                      strokeWidth={0.9}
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
                    {hasDraftOrder && currentPhase === "PHASE_1_ACTION" && (
                      <circle
                        cx={pg.cx + r * 0.72}
                        cy={pg.cy - r * 0.72}
                        r={3.2}
                        fill="#10b981"
                        stroke="#0f172a"
                        strokeWidth={1.1}
                      />
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* LAYER 5.5: Transient Phase 2 Resolution FX (non-blocking) */}
          {!isPreview && phase2FxResolution && (
            <g
              id="layer-fx"
              key={`fx-r${phase2FxResolution.roundNumber}`}
              pointerEvents="none"
            >
              {phase2FxResolution.cityOwnershipChanges.map((change) => {
                const pg = geometry.provinceById[change.provinceId];
                if (!pg) return null;
                const flashColor = change.newOwner
                  ? WARLORD_MAP[change.newOwner].color
                  : "#e2e8f0";
                return (
                  <circle
                    key={`fx-city-${change.provinceId}`}
                    cx={pg.cx}
                    cy={pg.cy}
                    r={Math.max(13, geometry.cellSize * 0.56)}
                    fill="none"
                    stroke={flashColor}
                    strokeWidth={3.2}
                    className="dv-fx-city-flash"
                  />
                );
              })}

              {fxCrossbowBeams.map((beam) => (
                <g key={beam.key}>
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke="#a855f7"
                    strokeWidth={5}
                    strokeLinecap="round"
                    opacity={0.35}
                    pathLength={100}
                    strokeDasharray={100}
                    className="dv-fx-beam"
                  />
                  <line
                    x1={beam.x1}
                    y1={beam.y1}
                    x2={beam.x2}
                    y2={beam.y2}
                    stroke="#f3e8ff"
                    strokeWidth={2}
                    strokeLinecap="round"
                    pathLength={100}
                    strokeDasharray={100}
                    className="dv-fx-beam"
                  />
                </g>
              ))}

              {phase2FxResolution.destroyedUnits.map((dead) => {
                const pg = geometry.provinceById[dead.provinceId];
                if (!pg) return null;
                const wl = WARLORD_MAP[dead.warlordId];
                const cross = Math.max(5.5, unitRadius * 0.65);
                return (
                  <g key={`fx-dead-${dead.warlordId}-${dead.provinceId}`}>
                    <circle
                      cx={pg.cx}
                      cy={pg.cy}
                      r={unitRadius}
                      fill="none"
                      stroke="#ef4444"
                      strokeWidth={2.6}
                      className="dv-fx-shockwave"
                    />
                    <g className="dv-fx-destroy">
                      <circle
                        cx={pg.cx}
                        cy={pg.cy}
                        r={unitRadius}
                        fill={wl.color}
                        stroke={wl.dark}
                        strokeWidth={1.8}
                        opacity={0.85}
                      />
                      <path
                        d={`M ${(pg.cx - cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx + cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)} M ${(pg.cx + cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx - cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)}`}
                        stroke="#0f172a"
                        strokeWidth={4.4}
                        strokeLinecap="round"
                      />
                      <path
                        d={`M ${(pg.cx - cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx + cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)} M ${(pg.cx + cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx - cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)}`}
                        stroke="#fef2f2"
                        strokeWidth={2.2}
                        strokeLinecap="round"
                      />
                    </g>
                  </g>
                );
              })}
            </g>
          )}

          {/* LAYER 6: Valid target move dots/rings & Phase 2 build/disband rings (ABOVE units!) */}
          <g id="layer-targets" pointerEvents="none">
            {validTargets.map((targetId) => {
              const targetGeom = geometry.provinceById[targetId];
              if (!targetGeom) return null;
              const targetUnit = unitByProvince.get(targetId);
              const isEnemy = targetUnit !== undefined && targetUnit.warlordId !== myWarlordId;
              const isCity = targetGeom.sc !== "none";
              const isOccupiedOrCity = targetUnit !== undefined || isCity;
              const isKeyboardTarget = keyboardTargetProvinceId === targetId;
              const ringR = Math.max(12.5, unitRadius + 4.5);

              let ringColor = "#22c55e";
              let dotFill = "#22c55e";
              let dotStroke = "#dcfce7";

              if (selectedAction === "DEFEND") {
                const isSeal = selectedRelic === "CO_LOA_SEAL";
                ringColor = isSeal ? "#fbbf24" : "#38bdf8";
                dotFill = isSeal ? "#fbbf24" : "#38bdf8";
                dotStroke = isSeal ? "#fef3c7" : "#e0f2fe";
              } else if (isEnemy) {
                ringColor = "#ef4444";
                dotFill = "#ef4444";
                dotStroke = "#fecaca";
              }

              return (
                <g key={`tgt-${targetId}`}>
                  {isOccupiedOrCity ? (
                    <>
                      <circle
                        cx={targetGeom.cx}
                        cy={targetGeom.cy}
                        r={ringR}
                        fill="none"
                        stroke="#0f172a"
                        strokeWidth={4.4}
                        opacity={0.75}
                      />
                      <circle
                        cx={targetGeom.cx}
                        cy={targetGeom.cy}
                        r={ringR}
                        fill="none"
                        stroke={ringColor}
                        strokeWidth={2.6}
                      />
                    </>
                  ) : (
                    <circle
                      cx={targetGeom.cx}
                      cy={targetGeom.cy}
                      r={6.5}
                      fill={dotFill}
                      fillOpacity={0.9}
                      stroke={dotStroke}
                      strokeWidth={1.8}
                    />
                  )}
                  {isKeyboardTarget && (
                    <circle
                      cx={targetGeom.cx}
                      cy={targetGeom.cy}
                      r={isOccupiedOrCity ? ringR + 3.8 : 11}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={3}
                      strokeDasharray="4 2"
                    />
                  )}
                </g>
              );
            })}

            {[...buildHighlights.spawnSet].map((pid) => {
              if (buildHighlights.ghostSpawnSet.has(pid)) return null;
              const pg = geometry.provinceById[pid];
              if (!pg) return null;
              return (
                <circle
                  key={`spawn-ring-${pid}`}
                  cx={pg.cx}
                  cy={pg.cy}
                  r={Math.max(12, unitRadius + 4)}
                  fill="#22c55e"
                  fillOpacity={0.18}
                  stroke="#4ade80"
                  strokeWidth={2.2}
                  strokeDasharray="4 2"
                />
              );
            })}

            {[...buildHighlights.ghostSpawnSet].map((pid) => {
              const pg = geometry.provinceById[pid];
              if (!pg || !myWarlordId) return null;
              const myWl = WARLORD_MAP[myWarlordId];
              const r = unitRadius;
              return (
                <g key={`spawn-ghost-${pid}`} data-spawn-ghost={pid}>
                  <circle
                    cx={pg.cx}
                    cy={pg.cy}
                    r={r + 3.5}
                    fill="none"
                    stroke="#4ade80"
                    strokeWidth={2.2}
                    strokeDasharray="4 2"
                  />
                  <circle
                    cx={pg.cx}
                    cy={pg.cy}
                    r={r}
                    fill={myWl.color}
                    fillOpacity={0.55}
                    stroke="#dcfce7"
                    strokeWidth={1.8}
                    strokeDasharray="3 2"
                  />
                  <text
                    x={pg.cx}
                    y={pg.cy + 2.8}
                    textAnchor="middle"
                    fontSize={geometry.cellSize < 22 ? 6.5 : 7.8}
                    fontWeight={800}
                    fill="#ffffff"
                    stroke="#0f172a"
                    strokeWidth={1.8}
                    paintOrder="stroke"
                  >
                    +1
                  </text>
                </g>
              );
            })}

            {[...buildHighlights.disbandSet].map((pid) => {
              if (buildHighlights.markedDisbandSet.has(pid)) return null;
              const pg = geometry.provinceById[pid];
              if (!pg) return null;
              return (
                <circle
                  key={`disband-ring-${pid}`}
                  cx={pg.cx}
                  cy={pg.cy}
                  r={Math.max(12.5, unitRadius + 4.5)}
                  fill="#ef4444"
                  fillOpacity={0.1}
                  stroke="#ef4444"
                  strokeWidth={2.2}
                  strokeDasharray="4 2"
                />
              );
            })}

            {[...buildHighlights.markedDisbandSet].map((pid) => {
              const pg = geometry.provinceById[pid];
              if (!pg) return null;
              const ringR = Math.max(12.5, unitRadius + 4.5);
              const cross = Math.max(5.5, unitRadius * 0.65);
              return (
                <g key={`disband-mark-${pid}`} data-disband-mark={pid}>
                  <circle
                    cx={pg.cx}
                    cy={pg.cy}
                    r={ringR}
                    fill="#ef4444"
                    fillOpacity={0.35}
                    stroke="#ef4444"
                    strokeWidth={2.8}
                  />
                  <path
                    d={`M ${(pg.cx - cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx + cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)} M ${(pg.cx + cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx - cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)}`}
                    stroke="#0f172a"
                    strokeWidth={4.6}
                    strokeLinecap="round"
                  />
                  <path
                    d={`M ${(pg.cx - cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx + cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)} M ${(pg.cx + cross).toFixed(1)} ${(pg.cy - cross).toFixed(1)} L ${(pg.cx - cross).toFixed(1)} ${(pg.cy + cross).toFixed(1)}`}
                    stroke="#fef2f2"
                    strokeWidth={2.4}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      {/* Mobile compact reset-view button (top-right below header) */}
      {!isPreview && (
        <button
          type="button"
          onClick={(ev) => {
            ev.currentTarget.blur();
            resetView();
          }}
          aria-label="Vừa khung bản đồ"
          title="Vừa khung bản đồ"
          className="absolute top-14 right-3 z-20 flex min-h-10 min-w-10 items-center justify-center rounded-full border border-amber-700/50 bg-slate-950/85 text-base font-bold text-amber-200 shadow-lg backdrop-blur-md active:scale-95 sm:hidden"
        >
          ⌖
        </button>
      )}

      {/* Bottom-left HUD in match mode (Zoom + Map Inspector); bottom-right in preview */}
      <div
        className={`absolute z-20 flex-col gap-2 ${
          isPreview ? "right-3 bottom-3 flex items-end" : "bottom-4 left-4 hidden items-start sm:flex"
        }`}
      >
        {/* Map Inspector card when hovering a province in match mode */}
        {!isPreview && inspectedProv && (() => {
          const cityState = cityByProvince.get(inspectedProv.id);
          const unit = unitByProvince.get(inspectedProv.id);
          const ownerWl = cityState?.ownerWarlordId ? WARLORD_MAP[cityState.ownerWarlordId] : null;
          const unitWl = unit ? WARLORD_MAP[unit.warlordId] : null;
          const typeLabel =
            inspectedProv.sc === "capital"
              ? "Thủ đô (+1 thủ)"
              : inspectedProv.sc !== "none"
                ? "Thành thị"
                : "Tỉnh thường";
          const hasDrop = dropSet.has(inspectedProv.id);
          const revealedRelic =
            cityState && !cityState.relicClaimed ? cityState.revealedRelic : null;

          return (
            <div className="pointer-events-none w-56 rounded-xl border border-amber-700/50 bg-slate-950/90 px-3 py-2 text-[11px] text-slate-200 shadow-xl backdrop-blur-md">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-bold text-amber-200">{inspectedProv.name}</span>
                <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-300">
                  {typeLabel}
                </span>
              </div>
              <div className="mt-1 space-y-0.5 text-[10px] text-slate-300">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Chủ:</span>
                  {ownerWl ? (
                    <span className="flex items-center gap-1 font-medium text-slate-100">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: ownerWl.color }}
                      />
                      {ownerWl.name}
                    </span>
                  ) : (
                    <span className="text-slate-400">Vô chủ</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Quân:</span>
                  {unitWl ? (
                    <span className="flex items-center gap-1 font-medium text-slate-100">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: unitWl.color }}
                      />
                      {unitWl.name}
                    </span>
                  ) : (
                    <span className="text-slate-400">Trống</span>
                  )}
                </div>
                {(revealedRelic || hasDrop) && (
                  <div className="text-amber-300">
                    Bảo vật:{" "}
                    <strong>
                      {revealedRelic ? RELIC_NAME_VI[revealedRelic] : "Điểm rơi bí ẩn (?)"}
                    </strong>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Zoom Controls only (Legend & Province Labels moved to MatchSettingsModal) */}
        <div className="flex items-center gap-1 rounded-lg border border-amber-700/40 bg-slate-950/85 p-1 text-xs text-slate-100 shadow-lg backdrop-blur">
          <button
            type="button"
            onClick={zoomOut}
            className="h-7 w-7 rounded hover:bg-slate-700"
            title="Thu nhỏ bản đồ (−)"
            aria-label="Thu nhỏ bản đồ"
          >
            −
          </button>
          <span className="min-w-[42px] text-center font-mono text-[11px] text-amber-200">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            className="h-7 w-7 rounded hover:bg-slate-700"
            title="Phóng to bản đồ (+)"
            aria-label="Phóng to bản đồ"
          >
            +
          </button>
          <button
            type="button"
            onClick={resetView}
            className="rounded px-2 py-1 text-[11px] hover:bg-slate-700"
            title="Đặt lại khung nhìn bản đồ (0 / F)"
            aria-label="Đặt lại khung nhìn bản đồ"
          >
            Vừa khung
          </button>
        </div>
      </div>
    </div>
  );
});
