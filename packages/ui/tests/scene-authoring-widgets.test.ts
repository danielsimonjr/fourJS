import {
  SceneKeyEvent,
  buildPropagationPath,
  dispatchKeyEvent,
  type KeyModifiers,
} from "@fourjs/input";
import type { Node } from "@fourjs/scene";
import { describe, expect, it, vi } from "vitest";
import {
  CurveEditorWidget,
  SplitPane,
  VectorInput,
} from "../src/scene-authoring-widgets.js";

function pressKey(
  target: Node,
  key: string,
  modifiers?: Partial<KeyModifiers>,
): SceneKeyEvent {
  const event = new SceneKeyEvent({
    type: "keydown",
    key,
    code: key,
    modifiers,
    target,
  });
  dispatchKeyEvent(event, buildPropagationPath(target));
  return event;
}

describe("VectorInput", () => {
  it("constructs with defaults, validates options, and formats labeled components", () => {
    const vec = new VectorInput({
      value: [1, 2, 3],
      min: -10,
      max: 10,
      step: 0.5,
      precision: 1,
      unit: "m",
    });
    expect(vec.dimensions).toBe(3);
    expect(vec.labels).toEqual(["X", "Y", "Z"]);
    expect(vec.value).toEqual([1, 2, 3]);
    expect(vec.formattedComponents).toEqual(["1.0m", "2.0m", "3.0m"]);
    expect(vec.activeIndex).toBe(0);

    const fiveD = new VectorInput({ value: [1, 2, 3, 4, 5] });
    expect(fiveD.labels[4]).toBe("C4");
    fiveD.dispose();

    const defaultVec = new VectorInput();
    expect(defaultVec.value).toEqual([0, 0, 0]);
    defaultVec.dispose();

    expect(() => new VectorInput({ value: [] })).toThrow(RangeError);
    expect(() => new VectorInput({ value: [1, 2], labels: ["X"] })).toThrow(
      RangeError,
    );
    expect(() => new VectorInput({ min: 5, max: 1 })).toThrow(RangeError);
    expect(() => new VectorInput({ precision: -1 })).toThrow(RangeError);
    expect(() => new VectorInput({ scrubSensitivity: 0 })).toThrow(RangeError);
    vec.dispose();
  });

  it("supports per-component edits, linked uniform scaling, scrub, reset, and keyboard nav", () => {
    const vec = new VectorInput({
      value: [2, 4, 6],
      min: 0,
      max: 20,
      step: 0.5,
      linked: true,
    });
    const onChange = vi.fn();
    vec.on("uivaluechange", onChange);

    vec.setComponent(0, 4);
    expect(vec.value).toEqual([4, 8, 12]);
    expect(onChange).toHaveBeenCalledTimes(1);

    // No-op write does not emit
    vec.setValue([4, 8, 12]);
    expect(onChange).toHaveBeenCalledTimes(1);

    // Linked edit from zero copies scalar across all components
    vec.setValue([0, 0, 0]);
    vec.setComponent(1, 3);
    expect(vec.value).toEqual([3, 3, 3]);

    // Unlinked edit only mutates target component
    vec.linked = false;
    vec.setComponent(2, 5);
    expect(vec.value).toEqual([3, 3, 5]);
    expect(() => vec.setComponent(9, 1)).toThrow(RangeError);
    expect(() => vec.setValue([1, 2])).toThrow(RangeError);

    // Pointer scrub and keyboard navigation
    vec.scrubComponent(0, 2);
    expect(vec.value[0]).toBe(4);
    pressKey(vec, "ArrowRight");
    expect(vec.activeIndex).toBe(1);
    pressKey(vec, "ArrowUp");
    expect(vec.value[1]).toBe(3.5);
    pressKey(vec, "ArrowUp", { shift: true });
    expect(vec.value[1]).toBe(8.5);
    pressKey(vec, "ArrowDown", { alt: true });
    expect(vec.value[1]).toBe(8.5);
    pressKey(vec, "ArrowLeft");
    expect(vec.activeIndex).toBe(0);
    pressKey(vec, "Home");
    expect(vec.value[0]).toBe(0);
    pressKey(vec, "End");
    expect(vec.value[0]).toBe(20);

    vec.reset();
    expect(vec.value).toEqual([2, 4, 6]);

    vec.disabled = true;
    vec.scrubComponent(0, 10);
    pressKey(vec, "ArrowUp");
    expect(vec.value).toEqual([2, 4, 6]);
    vec.dispose();
  });

  it("handles continuous unbounded and one-sided-bounded vectors", () => {
    const vec = new VectorInput({
      value: [0, 0],
      labels: ["U", "V"],
    });
    vec.scrubComponent(0, 1);
    expect(vec.value[0]).toBeCloseTo(0.1, 5);
    pressKey(vec, "ArrowUp", { alt: true });
    expect(vec.value[0]).toBeCloseTo(0.11, 5);
    pressKey(vec, "ArrowDown");
    expect(vec.value[0]).toBeCloseTo(0.01, 5);
    pressKey(vec, "Home");
    pressKey(vec, "End");
    const other = pressKey(vec, "KeyA");
    expect(other.propagationStopped).toBe(false);
    vec.dispose();

    const oneSided = new VectorInput({ value: [5], min: 0, step: 2 });
    oneSided.setComponent(0, -10);
    expect(oneSided.value[0]).toBe(0);
    oneSided.dispose();

    const upperOnly = new VectorInput({ value: [5], max: 4, step: 1 });
    upperOnly.setComponent(0, 10);
    expect(upperOnly.value[0]).toBe(4);
    upperOnly.dispose();
  });
});

describe("CurveEditorWidget", () => {
  it("evaluates linear, smooth Hermite, and step segments and samples curves", () => {
    const curve = new CurveEditorWidget({
      points: [
        { x: 0, y: 0, mode: "linear" },
        { x: 0.5, y: 1, mode: "smooth", inTangent: 0, outTangent: 0 },
        { x: 1, y: 0.25, mode: "step" },
      ],
    });
    expect(curve.points).toHaveLength(3);
    expect(curve.evaluate(-1)).toBe(0);
    expect(curve.evaluate(0.25)).toBeCloseTo(0.5, 5);
    expect(curve.evaluate(0.5)).toBe(1);
    expect(curve.evaluate(0.75)).toBeCloseTo(0.625, 5);
    expect(curve.evaluate(2)).toBe(0.25);

    curve.setPointMode(0, "step");
    expect(curve.evaluate(0.25)).toBe(0);

    const samples = curve.sample(4);
    expect(samples).toHaveLength(5);
    expect(samples[0]).toEqual([0, 0]);
    expect(samples[4]).toEqual([1, 0.25]);
    expect(() => curve.sample(0)).toThrow(RangeError);
    expect(() => new CurveEditorWidget({ domainX: [2, 1] })).toThrow(
      RangeError,
    );
    expect(() => new CurveEditorWidget({ domainY: [2, 1] })).toThrow(
      RangeError,
    );
    expect(() => new CurveEditorWidget({ points: [{ x: 0, y: 0 }] })).toThrow(
      RangeError,
    );
    curve.dispose();
  });

  it("supports adding, moving, selecting, deleting, and keyboard-nudging control points", () => {
    const curve = new CurveEditorWidget();
    const onChange = vi.fn();
    curve.on("uivaluechange", onChange);

    const idx = curve.addPoint({ x: 0.5, y: 0.8, mode: "smooth" });
    expect(idx).toBe(1);
    expect(curve.selectedIndex).toBe(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    // Appending at domainX max appends after last point
    const endIdx = curve.addPoint({ x: 1, y: 0.9 });
    expect(endIdx).toBe(3);
    curve.removePoint(2);

    curve.movePoint(1, 0.99, 2.0);
    expect(curve.points[1].x).toBeLessThan(1);
    expect(curve.points[1].y).toBe(1);

    curve.movePoint(0, 0.4, 0.2);
    expect(curve.points[0].x).toBe(0);
    expect(curve.points[0].y).toBeCloseTo(0.2, 5);
    curve.movePoint(2, 0.4, 0.9);
    expect(curve.points[2].x).toBe(1);

    curve.selectPoint(1);
    const beforeY = curve.points[1].y;
    pressKey(curve, "ArrowDown", { shift: true });
    expect(curve.points[1].y).toBeLessThan(beforeY);
    pressKey(curve, "ArrowLeft");
    pressKey(curve, "ArrowRight");
    pressKey(curve, "ArrowUp", { alt: true });
    pressKey(curve, "]");
    expect(curve.selectedIndex).toBe(2);
    pressKey(curve, "[");
    expect(curve.selectedIndex).toBe(1);

    pressKey(curve, "Delete");
    expect(curve.points).toHaveLength(2);
    expect(curve.removePoint(0)).toBe(false);
    expect(curve.removePoint(99)).toBe(false);
    const ignored = pressKey(curve, "KeyZ");
    expect(ignored.propagationStopped).toBe(false);

    expect(() => curve.selectPoint(10)).toThrow(RangeError);
    expect(() => curve.movePoint(10, 0.5, 0.5)).toThrow(RangeError);
    expect(() => curve.setPointMode(10, "linear")).toThrow(RangeError);

    curve.disabled = true;
    const prevCount = curve.points.length;
    pressKey(curve, "ArrowUp");
    expect(curve.points).toHaveLength(prevCount);
    curve.dispose();
  });
});

describe("SplitPane", () => {
  it("computes horizontal and vertical pane rects with min sizes, drag, collapse, and keyboard", () => {
    const split = new SplitPane({
      orientation: "horizontal",
      ratio: 0.3,
      minFirst: 100,
      minSecond: 120,
      gutterSize: 8,
    });
    const onChange = vi.fn();
    split.on("uivaluechange", onChange);

    const layout = split.computePanes(1000, 600);
    expect(layout.gutter).toEqual({ x: 298, y: 0, width: 8, height: 600 });
    expect(layout.first.width).toBeCloseTo(298, 3);
    expect(layout.second.width).toBeCloseTo(694, 3);

    split.dragBy(100, 1000);
    expect(split.ratio).toBeGreaterThan(0.35);
    expect(onChange).toHaveBeenCalled();
    split.dragBy(-5000, 1000);
    expect(split.computePanes(1000, 600).first.width).toBeGreaterThanOrEqual(
      100,
    );

    // Same ratio is a no-op
    const prevCalls = onChange.mock.calls.length;
    const unchangedRatio = split.ratio;
    split.ratio = unchangedRatio;
    expect(onChange).toHaveBeenCalledTimes(prevCalls);

    split.toggleCollapse("first");
    expect(split.collapsed).toBe("first");
    expect(split.computePanes(1000, 600).first.width).toBe(0);
    split.toggleCollapse("first");
    expect(split.collapsed).toBe("none");
    split.toggleCollapse("second");
    expect(split.computePanes(1000, 600).second.width).toBe(0);
    split.toggleCollapse("second");

    pressKey(split, "ArrowRight", { shift: true });
    pressKey(split, "ArrowLeft");
    pressKey(split, "Home");
    expect(split.ratio).toBe(0);
    pressKey(split, "End");
    expect(split.ratio).toBe(1);
    pressKey(split, "Enter");
    expect(split.collapsed).toBe("first");
    pressKey(split, "Enter");
    expect(split.collapsed).toBe("none");

    const vSplit = new SplitPane({
      orientation: "vertical",
      ratio: 0.5,
      gutterSize: 6,
      collapsible: false,
    });
    const vLayout = vSplit.computePanes(800, 400);
    expect(vLayout.gutter).toEqual({ x: 0, y: 197, width: 800, height: 6 });
    pressKey(vSplit, "ArrowDown");
    expect(vSplit.ratio).toBeGreaterThan(0.5);
    pressKey(vSplit, "ArrowUp");
    vSplit.toggleCollapse("first");
    expect(vSplit.collapsed).toBe("none");
    pressKey(vSplit, "Enter");
    expect(vSplit.collapsed).toBe("none");

    expect(() => new SplitPane({ ratio: 2 })).toThrow(RangeError);
    expect(() => new SplitPane({ gutterSize: -1 })).toThrow(RangeError);
    expect(() => split.computePanes(0, 100)).toThrow(RangeError);
    split.disabled = true;
    const savedRatio = split.ratio;
    split.dragBy(-50, 1000);
    pressKey(split, "ArrowLeft");
    expect(split.ratio).toBe(savedRatio);
    split.dispose();
    vSplit.dispose();

    const defaultSplit = new SplitPane();
    expect(defaultSplit.ratio).toBe(0.5);
    defaultSplit.dispose();
  });
});
