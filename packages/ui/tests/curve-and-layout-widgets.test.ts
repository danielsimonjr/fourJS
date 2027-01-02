import { describe, expect, it, vi } from "vitest";
import { SceneKeyEvent, dispatchKeyEvent } from "@fourjs/input";
import {
  ColorRampEditor,
  CurveSplineEditor,
  ResizableSplitView,
  type UIWidget,
} from "../src/index.js";

function keyEvent(
  target: UIWidget,
  key: string,
  extra: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean }> = {},
) {
  return new SceneKeyEvent({
    type: "keydown",
    target,
    key,
    code: key,
    repeat: false,
    modifiers: {
      shift: extra.shiftKey ?? false,
      ctrl: extra.ctrlKey ?? false,
      alt: extra.altKey ?? false,
      meta: false,
    },
  });
}

describe("curve and split view interaction", () => {
  it("dispatches keyboard edits to each focused widget", () => {
    const ramp = new ColorRampEditor();
    const curve = new CurveSplineEditor();
    const split = new ResizableSplitView();

    for (const widget of [ramp, curve, split]) {
      const event = keyEvent(widget, "ArrowRight");
      dispatchKeyEvent(event, [widget]);
      expect.soft(event.defaultPrevented).toBe(true);
    }
    expect(ramp.stops[0].position).toBeCloseTo(0.05);
    expect(curve.points[0].x).toBeCloseTo(0.05);
    expect(split.ratio).toBeCloseTo(0.55);
  });

  it("ignores disabled widgets and keys from another target", () => {
    const other = new ColorRampEditor();
    for (const widget of [
      new ColorRampEditor(),
      new CurveSplineEditor(),
      new ResizableSplitView(),
    ]) {
      expect
        .soft(widget.handleKeyDown(keyEvent(other, "ArrowRight")))
        .toBe(false);
      widget.disabled = true;
      const blocked = keyEvent(widget, "ArrowRight");
      expect.soft(widget.handleKeyDown(blocked)).toBe(false);
      expect.soft(blocked.defaultPrevented).toBe(false);
    }
  });

  it("uses unique IDs for default editor entries", () => {
    const ramp = new ColorRampEditor();
    const curve = new CurveSplineEditor();
    const stop = ramp.addStop(0.5);
    const point = curve.addPoint(0.5, 0.5);

    expect(new Set(ramp.stops.map(({ id }) => id)).size).toBe(3);
    expect(new Set(curve.points.map(({ id }) => id)).size).toBe(3);
    expect(() => ramp.addStop(0.3, undefined, stop.id)).toThrow(RangeError);
    expect(() => curve.addPoint(0.3, 0.3, "linear", point.id)).toThrow(
      RangeError,
    );
  });

  it("reserves explicit IDs before generating any and rejects duplicate inputs", () => {
    const black = [0, 0, 0, 1] as const;
    const white = [1, 1, 1, 1] as const;
    const ramp = new ColorRampEditor({
      stops: [
        { position: 0, color: black },
        { id: "stop-1", position: 1, color: white },
      ],
    });
    const curve = new CurveSplineEditor({
      points: [
        { x: 0, y: 0 },
        { id: "pt-1", x: 1, y: 1 },
      ],
    });

    expect(new Set(ramp.stops.map(({ id }) => id)).size).toBe(2);
    expect(new Set(curve.points.map(({ id }) => id)).size).toBe(2);
    expect(
      () =>
        new ColorRampEditor({
          stops: [
            { id: "same", position: 0, color: black },
            { id: "same", position: 1, color: white },
          ],
        }),
    ).toThrow(RangeError);
    expect(
      () =>
        new CurveSplineEditor({
          points: [
            { id: "same", x: 0, y: 0 },
            { id: "same", x: 1, y: 1 },
          ],
        }),
    ).toThrow(RangeError);
  });

  it("uses the new value at an interior step key", () => {
    const ramp = new ColorRampEditor({ interpolation: "step" });
    ramp.addStop(0.5, [1, 0, 0, 1], "middle");
    const curve = new CurveSplineEditor({
      points: [
        { x: 0, y: 0, mode: "step" },
        { x: 0.5, y: 0.75, mode: "step" },
        { x: 1, y: 1 },
      ],
    });

    expect.soft(ramp.sample(0.499)).toEqual([0, 0, 0, 1]);
    expect.soft(ramp.sample(0.5)).toEqual([1, 0, 0, 1]);
    expect.soft(curve.evaluate(0.499)).toBe(0);
    expect(curve.evaluate(0.5)).toBe(0.75);
  });

  it("returns independent entries and color tuples", () => {
    const ramp = new ColorRampEditor();
    const curve = new CurveSplineEditor();
    const stop = ramp.addStop(0.5, [1, 0, 0, 1], "middle");
    const point = curve.addPoint(0.5, 0.5, "linear", "middle");

    ramp.stops[0].position = 0.8;
    stop.color[0] = 0;
    curve.points[0].x = 0.8;
    point.y = 0;

    expect.soft(ramp.stops[0].position).toBe(0);
    expect.soft(ramp.stops[1].color).toEqual([1, 0, 0, 1]);
    expect.soft(curve.points[0].x).toBe(0);
    expect(curve.points[1].y).toBe(0.5);
  });

  it("does not store non-finite tangents", () => {
    const curve = new CurveSplineEditor();
    const point = curve.addPoint(0.5, 0.5, "smooth", "middle");
    expect.soft(curve.setPointTangents(point.id, 0, NaN)).toBe(false);
    expect.soft(curve.evaluate(0.75)).toBeCloseTo(0.75);
    expect(
      () =>
        new CurveSplineEditor({
          points: [
            { x: 0, y: 0, outTangent: Infinity },
            { x: 1, y: 1 },
          ],
        }),
    ).toThrow(RangeError);
  });

  it("keeps the splitter inside small containers and refuses invalid drags", () => {
    const view = new ResizableSplitView({ splitterSize: 6 });
    const rects = view.computePaneRects(4, 100);
    expect.soft(rects.splitter.width).toBe(4);
    expect.soft(rects.secondary.x).toBe(4);
    expect.soft(view.dragSplitterTo(NaN, 40)).toBe(false);
    expect.soft(view.dragSplitterTo(10, Infinity)).toBe(false);
    expect(view.ratio).toBe(0.5);
  });
});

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
    ramp.handleKeyDown(keyEvent(ramp, "ArrowRight"));
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBeCloseTo(0.3);
    ramp.handleKeyDown(keyEvent(ramp, "ArrowLeft", { shiftKey: true }));
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBeCloseTo(0.29);
    ramp.handleKeyDown(keyEvent(ramp, "Home"));
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBe(0);
    ramp.handleKeyDown(keyEvent(ramp, "End"));
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBe(1);
    ramp.handleKeyDown(keyEvent(ramp, "PageUp"));
    ramp.handleKeyDown(keyEvent(ramp, "PageDown"));
    ramp.selectStop(mid.id);
    ramp.handleKeyDown(keyEvent(ramp, "Delete"));
    expect(ramp.stops).toHaveLength(2);

    // Cannot delete below 2 stops
    expect(ramp.removeStop("start")).toBe(false);
    expect(ramp.stops).toHaveLength(2);
    expect(ramp.removeStop("missing")).toBe(false);
    expect(ramp.moveStop("missing", 0.5)).toBe(false);
    expect(ramp.setStopColor("missing", [1, 1, 1, 1])).toBe(false);
    expect(ramp.selectStop("missing")).toBe(false);
    expect(ramp.handleKeyDown(keyEvent(ramp, "KeyX"))).toBe(false);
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
    curve.handleKeyDown(keyEvent(curve, "ArrowRight"));
    curve.handleKeyDown(keyEvent(curve, "ArrowLeft", { shiftKey: true }));
    curve.handleKeyDown(keyEvent(curve, "ArrowUp"));
    curve.handleKeyDown(keyEvent(curve, "ArrowDown", { shiftKey: true }));
    curve.handleKeyDown(keyEvent(curve, "Home"));
    curve.handleKeyDown(keyEvent(curve, "End"));
    curve.handleKeyDown(keyEvent(curve, "PageUp"));
    curve.handleKeyDown(keyEvent(curve, "PageDown"));
    curve.selectPoint(mid.id);
    curve.handleKeyDown(keyEvent(curve, "Backspace"));
    expect(curve.points).toHaveLength(2);

    // Guards
    expect(curve.removePoint("p0")).toBe(false);
    expect(curve.removePoint("missing")).toBe(false);
    expect(curve.movePoint("missing", 0.2, 0.2)).toBe(false);
    expect(curve.setPointMode("missing", "linear")).toBe(false);
    expect(curve.setPointTangents("missing", 0, 0)).toBe(false);
    expect(curve.selectPoint("missing")).toBe(false);
    expect(curve.handleKeyDown(keyEvent(curve, "KeyZ"))).toBe(false);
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
    split.handleKeyDown(keyEvent(split, "ArrowRight"));
    expect(split.ratio).toBeCloseTo(0.55);
    split.handleKeyDown(keyEvent(split, "ArrowLeft", { shiftKey: true }));
    expect(split.ratio).toBeCloseTo(0.54);
    split.handleKeyDown(keyEvent(split, "Home"));
    expect(split.ratio).toBeCloseTo(0.2);
    split.handleKeyDown(keyEvent(split, "End"));
    expect(split.ratio).toBeCloseTo(0.8);
    split.handleKeyDown(keyEvent(split, "Enter"));
    expect(split.collapsed).toBe("primary");
    split.handleKeyDown(keyEvent(split, "Enter"));
    expect(split.collapsed).toBe("none");
    expect(split.handleKeyDown(keyEvent(split, "KeyA"))).toBe(false);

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
    vSplit.handleKeyDown(keyEvent(vSplit, "ArrowDown"));
    expect(vSplit.ratio).toBeCloseTo(0.45);
    vSplit.handleKeyDown(keyEvent(vSplit, "ArrowUp", { shiftKey: true }));
    expect(vSplit.ratio).toBeCloseTo(0.44);

    // Edge cases
    expect(split.dragSplitterTo(100, 4)).toBe(false);
    expect(onResize).toHaveBeenCalled();
  });
});
