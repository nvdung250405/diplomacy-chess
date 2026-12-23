import { describe, expect, it } from "vitest";
import {
  DRAG_THRESHOLD_MOUSE_PX,
  DRAG_THRESHOLD_TOUCH_PX,
  MAX_MAP_ZOOM,
  MIN_MAP_ZOOM,
  computePinchTransform,
  computeSvgScale,
} from "./touch-math.js";

describe("touch-math", () => {
  it("exports expected drag threshold constants", () => {
    expect(DRAG_THRESHOLD_MOUSE_PX).toBe(4);
    expect(DRAG_THRESHOLD_TOUCH_PX).toBe(12);
    expect(MIN_MAP_ZOOM).toBe(0.6);
    expect(MAX_MAP_ZOOM).toBe(3.0);
  });

  it("computeSvgScale picks limiting axis and guards invalid dimensions", () => {
    expect(computeSvgScale(800, 600, 400, 200)).toBeCloseTo(2);
    expect(computeSvgScale(400, 600, 400, 200)).toBeCloseTo(1);
    expect(computeSvgScale(390, 844, 1000, 700)).toBeCloseTo(0.39);
    expect(computeSvgScale(0, 500, 1000, 700)).toBe(1);
    expect(computeSvgScale(500, 500, 0, 700)).toBe(1);
  });

  it("computePinchTransform preserves startMidSvg anchor when zooming and panning", () => {
    const startZoom = 1.2;
    const startPan = { x: -40, y: 25 };
    const startMidSvg = { x: 320, y: 210 };
    const currentMidSvg = { x: 350, y: 190 };

    const anchorWorldX = (startMidSvg.x - startPan.x) / startZoom;
    const anchorWorldY = (startMidSvg.y - startPan.y) / startZoom;

    const result = computePinchTransform({
      startZoom,
      startPan,
      startDist: 100,
      startMidSvg,
      currentDist: 150,
      currentMidSvg,
    });

    expect(result.zoom).toBeCloseTo(1.8);
    expect(result.pan.x + result.zoom * anchorWorldX).toBeCloseTo(currentMidSvg.x);
    expect(result.pan.y + result.zoom * anchorWorldY).toBeCloseTo(currentMidSvg.y);
  });

  it("computePinchTransform clamps zoom to [0.6, 3.0] while keeping anchor aligned", () => {
    const startMidSvg = { x: 250, y: 180 };
    const zoomOut = computePinchTransform({
      startZoom: 1,
      startPan: { x: 0, y: 0 },
      startDist: 200,
      startMidSvg,
      currentDist: 50,
      currentMidSvg: startMidSvg,
    });
    expect(zoomOut.zoom).toBe(0.6);
    expect(zoomOut.pan.x + zoomOut.zoom * startMidSvg.x).toBeCloseTo(startMidSvg.x);
    expect(zoomOut.pan.y + zoomOut.zoom * startMidSvg.y).toBeCloseTo(startMidSvg.y);

    const zoomIn = computePinchTransform({
      startZoom: 2,
      startPan: { x: 10, y: -20 },
      startDist: 100,
      startMidSvg,
      currentDist: 300,
      currentMidSvg: startMidSvg,
    });
    expect(zoomIn.zoom).toBe(3.0);
    const worldX = (startMidSvg.x - 10) / 2;
    const worldY = (startMidSvg.y + 20) / 2;
    expect(zoomIn.pan.x + zoomIn.zoom * worldX).toBeCloseTo(startMidSvg.x);
    expect(zoomIn.pan.y + zoomIn.zoom * worldY).toBeCloseTo(startMidSvg.y);
  });

  it("computePinchTransform handles zero distance safely", () => {
    const result = computePinchTransform({
      startZoom: 1.5,
      startPan: { x: 12, y: -8 },
      startDist: 0,
      startMidSvg: { x: 100, y: 100 },
      currentDist: 80,
      currentMidSvg: { x: 120, y: 110 },
    });
    expect(result).toEqual({ zoom: 1.5, pan: { x: 12, y: -8 } });
  });
});
