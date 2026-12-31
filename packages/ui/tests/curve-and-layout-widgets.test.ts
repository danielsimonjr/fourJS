import { describe, expect, it, vi } from "vitest";
import {
  ColorRampEditor,
  CurveSplineEditor,
  ResizableSplitView,
} from "../src/index.js";

function keyEvent(
  key: string,
  extra: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean }> = {},
) {
  let prevented = false;
  return {
    key,
    code: key,
    repeat: false,
    modifiers: {
      shift: extra.shiftKey ?? false,
      ctrl: extra.ctrlKey ?? false,
      alt: extra.altKey ?? false,
      meta: false,
    },
    preventDefault() {
      prevented = true;
    },
    get defaultPrevented() {
      return prevented;
    },
  };
}

describe("ColorRampEditor", () => {
  it("samples linear, smooth, and step gradients and manages stops", () => {
    const changes: unknown[] = [];
    const ramp = new ColorRampEditor({
      stops: [
        { id: "start", position: 0, color: [0, 0, 0, 1] },
        { id: "end", position: 1, color: [1, 0.5, 0, 1] },
      ],
      onChange: (event) => changes.push(event),
    });

    expect(ramp.stops).toHaveLength(2);
    expect(ramp.interpolation).toBe("linear");
    expect(ramp.sample(-0.5)).toEqual([0, 0, 0, 1]);
    expect(ramp.sample(1.5)).toEqual([1, 0.5, 0, 1]);
    expect(ramp.sample(0.5)).toEqual([0.5, 0.25, 0, 1]);

    // Auto-sampled middle stop
    const mid = ramp.addStop(0.5);
    expect(mid.color).toEqual([0.5, 0.25, 0, 1]);
    expect(ramp.stops).toHaveLength(3);
    expect(ramp.selectedStopId).toBe(mid.id);

    ramp.setStopColor(mid.id, [0, 1, 0.5, 0.8]);
    expect(ramp.sample(0.5)).toEqual([0, 1, 0.5, 0.8]);

    ramp.interpolation = "step";
    expect(ramp.sample(0.25)).toEqual([0, 0, 0, 1]);
    expect(ramp.sample(0.75)).toEqual([0, 1, 0.5, 0.8]);

    ramp.interpolation = "smooth";
    const s25 = ramp.sample(0.25);
    expect(s25[1]).toBeCloseTo(0.5, 5);
    expect(ramp.sample(0.5)).toEqual([0, 1, 0.5, 0.8]);

    ramp.moveStop(mid.id, 0.25);
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBeCloseTo(0.25);

    // Keyboard nudging, fine step, cycle, Home/End, Delete
    ramp.selectStop(mid.id);
    ramp.handleKeyDown(keyEvent("ArrowRight") as never);
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBeCloseTo(0.3);
    ramp.handleKeyDown(keyEvent("ArrowLeft", { shiftKey: true }) as never);
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBeCloseTo(0.29);
    ramp.handleKeyDown(keyEvent("Home") as never);
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBe(0);
    ramp.handleKeyDown(keyEvent("End") as never);
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBe(1);
    ramp.handleKeyDown(keyEvent("PageUp") as never);
    ramp.handleKeyDown(keyEvent("PageDown") as never);
    ramp.selectStop(mid.id);
    ramp.handleKeyDown(keyEvent("Delete") as never);
    expect(ramp.stops).toHaveLength(2);

    // Cannot delete below 2 stops
    expect(ramp.removeStop("start")).toBe(false);
    expect(ramp.stops).toHaveLength(2);
    expect(ramp.removeStop("missing")).toBe(false);
    expect(ramp.moveStop("missing", 0.5)).toBe(false);
    expect(ramp.setStopColor("missing", [1, 1, 1, 1])).toBe(false);
    expect(ramp.selectStop("missing")).toBe(false);
    expect(ramp.handleKeyDown(keyEvent("KeyX") as never)).toBe(false);
    expect(changes.length).toBeGreaterThan(0);

    // Default constructor creates a black-to-white ramp
    const def = new ColorRampEditor();
    expect(def.stops).toHaveLength(2);
    expect(def.sample(0.5)).toEqual([0.5, 0.5, 0.5, 1]);
  });
});

describe("CurveSplineEditor", () => {
  it("evaluates linear, smooth Hermite, and step curves and supports keyboard editing", () => {
    const onChange = vi.fn();
    const curve = new CurveSplineEditor({
      points: [
        { id: "p0", x: 0, y: 0, mode: "linear" },
        { id: "p1", x: 1, y: 1, mode: "linear" },
      ],
      onChange,
    });

    expect(curve.points).toHaveLength(2);
    expect(curve.evaluate(-1)).toBe(0);
    expect(curve.evaluate(2)).toBe(1);
    expect(curve.evaluate(0.5)).toBeCloseTo(0.5);

    const mid = curve.addPoint(0.5, 0.75, "smooth");
    expect(curve.points).toHaveLength(3);
    expect(curve.selectedPointId).toBe(mid.id);
    expect(curve.evaluate(0.5)).toBeCloseTo(0.75);

    curve.setPointMode("p0", "smooth");
    curve.setPointTangents("p0", 0, 2);
    curve.setPointTangents(mid.id, 0, 0);
    const h25 = curve.evaluate(0.25);
    expect(h25).toBeGreaterThan(0.35);
    expect(h25).toBeLessThan(0.75);

    curve.setPointMode(mid.id, "step");
    expect(curve.evaluate(0.75)).toBeCloseTo(0.75);

    const samples = curve.sampleCurve(5);
    expect(samples).toBeInstanceOf(Float32Array);
    expect(samples.length).toBe(5);
    expect(samples[0]).toBeCloseTo(0);
    expect(samples[4]).toBeCloseTo(1);
    expect(curve.sampleCurve(1).length).toBe(1);

    // Keyboard editing
    curve.selectPoint(mid.id);
    curve.handleKeyDown(keyEvent("ArrowRight") as never);
    curve.handleKeyDown(keyEvent("ArrowLeft", { shiftKey: true }) as never);
    curve.handleKeyDown(keyEvent("ArrowUp") as never);
    curve.handleKeyDown(keyEvent("ArrowDown", { shiftKey: true }) as never);
    curve.handleKeyDown(keyEvent("Home") as never);
    curve.handleKeyDown(keyEvent("End") as never);
    curve.handleKeyDown(keyEvent("PageUp") as never);
    curve.handleKeyDown(keyEvent("PageDown") as never);
    curve.selectPoint(mid.id);
    curve.handleKeyDown(keyEvent("Backspace") as never);
    expect(curve.points).toHaveLength(2);

    // Guards
    expect(curve.removePoint("p0")).toBe(false);
    expect(curve.removePoint("missing")).toBe(false);
    expect(curve.movePoint("missing", 0.2, 0.2)).toBe(false);
    expect(curve.setPointMode("missing", "linear")).toBe(false);
    expect(curve.setPointTangents("missing", 0, 0)).toBe(false);
    expect(curve.selectPoint("missing")).toBe(false);
    expect(curve.handleKeyDown(keyEvent("KeyZ") as never)).toBe(false);
    expect(onChange).toHaveBeenCalled();

    // Default constructor creates a linear 0..1 curve
    const def = new CurveSplineEditor();
    expect(def.evaluate(0.25)).toBeCloseTo(0.25);
  });
});

describe("ResizableSplitView", () => {
  it("computes horizontal/vertical split rectangles, drag resizing, collapse, and keyboard control", () => {
    const onResize = vi.fn();
    const split = new ResizableSplitView({
      orientation: "horizontal",
      ratio: 0.5,
      minRatio: 0.2,
      maxRatio: 0.8,
      splitterSize: 8,
      onResize,
    });

    expect(split.orientation).toBe("horizontal");
    expect(split.ratio).toBeCloseTo(0.5);
    expect(split.collapsed).toBe("none");

    const rects = split.computePaneRects(1008, 600);
    expect(rects.primary).toEqual({ x: 0, y: 0, width: 500, height: 600 });
    expect(rects.splitter).toEqual({ x: 500, y: 0, width: 8, height: 600 });
    expect(rects.secondary).toEqual({ x: 508, y: 0, width: 500, height: 600 });

    split.dragSplitterTo(304, 1008);
    expect(split.ratio).toBeCloseTo(0.3);
    split.dragSplitterTo(10, 1008);
    expect(split.ratio).toBeCloseTo(0.2);

    split.toggleCollapse("primary");
    expect(split.collapsed).toBe("primary");
    const cPrim = split.computePaneRects(1008, 600);
    expect(cPrim.primary.width).toBe(0);
    expect(cPrim.secondary.width).toBe(1000);

    split.toggleCollapse("secondary");
    expect(split.collapsed).toBe("secondary");
    const cSec = split.computePaneRects(1008, 600);
    expect(cSec.secondary.width).toBe(0);
    expect(cSec.primary.width).toBe(1000);

    split.toggleCollapse("secondary");
    expect(split.collapsed).toBe("none");

    // Keyboard adjustments on horizontal splitter
    split.setRatio(0.5);
    split.handleKeyDown(keyEvent("ArrowRight") as never);
    expect(split.ratio).toBeCloseTo(0.55);
    split.handleKeyDown(keyEvent("ArrowLeft", { shiftKey: true }) as never);
    expect(split.ratio).toBeCloseTo(0.54);
    split.handleKeyDown(keyEvent("Home") as never);
    expect(split.ratio).toBeCloseTo(0.2);
    split.handleKeyDown(keyEvent("End") as never);
    expect(split.ratio).toBeCloseTo(0.8);
    split.handleKeyDown(keyEvent("Enter") as never);
    expect(split.collapsed).toBe("primary");
    split.handleKeyDown(keyEvent("Enter") as never);
    expect(split.collapsed).toBe("none");
    expect(split.handleKeyDown(keyEvent("KeyA") as never)).toBe(false);

    // Vertical split
    const vSplit = new ResizableSplitView({
      orientation: "vertical",
      ratio: 0.4,
      splitterSize: 6,
    });
    const vRects = vSplit.computePaneRects(800, 506);
    expect(vRects.primary).toEqual({ x: 0, y: 0, width: 800, height: 200 });
    expect(vRects.splitter).toEqual({ x: 0, y: 200, width: 800, height: 6 });
    expect(vRects.secondary).toEqual({ x: 0, y: 206, width: 800, height: 300 });
    vSplit.handleKeyDown(keyEvent("ArrowDown") as never);
    expect(vSplit.ratio).toBeCloseTo(0.45);
    vSplit.handleKeyDown(keyEvent("ArrowUp", { shiftKey: true }) as never);
    expect(vSplit.ratio).toBeCloseTo(0.44);

    // Edge cases
    expect(split.dragSplitterTo(100, 4)).toBe(false);
    expect(onResize).toHaveBeenCalled();
  });
});
