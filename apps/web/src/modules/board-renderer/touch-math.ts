export const DRAG_THRESHOLD_MOUSE_PX = 4;
export const DRAG_THRESHOLD_TOUCH_PX = 12;
export const LONG_PRESS_DURATION_MS = 450;
export const MIN_MAP_ZOOM = 0.6;
export const MAX_MAP_ZOOM = 3.0;

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface PinchTransformInput {
  readonly startZoom: number;
  readonly startPan: Point2D;
  readonly startDist: number;
  readonly startMidSvg: Point2D;
  readonly currentDist: number;
  readonly currentMidSvg: Point2D;
  readonly minZoom?: number;
  readonly maxZoom?: number;
}

export interface PinchTransformResult {
  readonly zoom: number;
  readonly pan: Point2D;
}

export function computeSvgScale(
  svgWidth: number,
  svgHeight: number,
  viewW: number,
  viewH: number,
): number {
  if (svgWidth <= 0 || svgHeight <= 0 || viewW <= 0 || viewH <= 0) {
    return 1;
  }
  return Math.min(svgWidth / viewW, svgHeight / viewH);
}

export function computePinchTransform(input: PinchTransformInput): PinchTransformResult {
  const minZoom = input.minZoom ?? MIN_MAP_ZOOM;
  const maxZoom = input.maxZoom ?? MAX_MAP_ZOOM;
  const clampedStartZoom = Math.max(minZoom, Math.min(maxZoom, input.startZoom));

  if (
    input.startDist <= 0 ||
    input.currentDist <= 0 ||
    !Number.isFinite(input.startDist) ||
    !Number.isFinite(input.currentDist)
  ) {
    return {
      zoom: clampedStartZoom,
      pan: { x: input.startPan.x, y: input.startPan.y },
    };
  }

  const rawZoom = clampedStartZoom * (input.currentDist / input.startDist);
  const nextZoom = Math.max(minZoom, Math.min(maxZoom, rawZoom));

  // Keep the initial world point beneath startMidSvg anchored under currentMidSvg.
  const anchorWorldX = (input.startMidSvg.x - input.startPan.x) / clampedStartZoom;
  const anchorWorldY = (input.startMidSvg.y - input.startPan.y) / clampedStartZoom;

  return {
    zoom: nextZoom,
    pan: {
      x: input.currentMidSvg.x - nextZoom * anchorWorldX,
      y: input.currentMidSvg.y - nextZoom * anchorWorldY,
    },
  };
}
