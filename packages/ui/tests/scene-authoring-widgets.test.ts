import {
  SceneKeyEvent,
  buildPropagationPath,
  dispatchKeyEvent,
  type KeyModifiers,
} from "@fourjs/input";
import type { Node } from "@fourjs/scene";
import { describe, expect, it, vi } from "vitest";
import {
  installAccessibilityMirror,
  type ElementLike,
} from "../src/accessibility.js";
import {
  CurveEditorWidget,
  SplitPane,
  VectorInput,
} from "../src/scene-authoring-widgets.js";
import { UIWidget, type WidgetAccessibilityItem } from "../src/widget.js";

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
    expect(vec.value[1]).toBeCloseTo(8.45, 9);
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

describe("scene-authoring widget edge cases", () => {
  it("accumulates small scrub deltas and resets them after an external edit", () => {
    const vector = new VectorInput({
      value: [0, 0],
      step: 1,
      scrubSensitivity: 0.1,
    });
    for (let i = 0; i < 10; i++) vector.scrubComponent(0, 1);
    expect(vector.value).toEqual([1, 0]);

    vector.scrubComponent(0, 4);
    vector.setComponent(0, 1);
    vector.scrubComponent(0, 2);
    expect(vector.value).toEqual([1, 0]);
  });

  it.each([0, Number.NEGATIVE_INFINITY])(
    "keeps an aligned decimal component at the upper bound with minimum %s",
    (min) => {
      const vector = new VectorInput({
        value: [0.3],
        min,
        max: 0.3,
        step: 0.1,
      });
      expect(vector.value).toEqual([0.3]);
    },
  );

  it("keeps snapped and linked vector values inside the bounds", () => {
    expect(new VectorInput({ value: [10], max: 0.8, step: 1 }).value).toEqual([
      0,
    ]);
    const linked = new VectorInput({ value: [2, 4, 6], max: 20, linked: true });
    linked.setComponent(0, 10);
    const [x, y, z] = linked.value;
    expect(z).toBeCloseTo(20, 9);
    expect(y / x).toBeCloseTo(2, 9);
    expect(z / x).toBeCloseTo(3, 9);

    const mixed = new VectorInput({
      value: [1, -2, 0],
      min: -4,
      max: 10,
      linked: true,
    });
    mixed.setComponent(0, 9);
    expect(mixed.value[0]).toBeCloseTo(2, 9);
    expect(mixed.value[1]).toBeCloseTo(-4, 9);
  });

  it("cancels the browser default only for the keys that it uses", () => {
    const vec = new VectorInput({ value: [0], min: 0, max: 1 });
    const curve = new CurveEditorWidget();
    const split = new SplitPane({ ratio: 0 });
    for (const [widget, key] of [
      [vec, "ArrowDown"],
      [vec, "Home"],
      [curve, "ArrowUp"],
      [curve, "Delete"],
      [split, "ArrowLeft"],
      [split, "Home"],
    ] as const)
      expect(pressKey(widget, key).defaultPrevented, key).toBe(true);
    for (const widget of [vec, curve, split])
      expect(pressKey(widget, "a").defaultPrevented).toBe(false);
    expect(
      pressKey(new VectorInput({ value: [0] }), "Home").defaultPrevented,
    ).toBe(false);
  });

  it("ignores keys that bubble from a child control", () => {
    for (const parent of [
      new VectorInput({ value: [1], min: 0 }),
      new CurveEditorWidget(),
      new SplitPane(),
    ]) {
      const child = new VectorInput({ value: [0] });
      parent.add(child);
      const changed = vi.fn();
      parent.on("uivaluechange", changed);
      const event = pressKey(child, "Home");
      expect(event.propagationStopped).toBe(false);
      expect(event.defaultPrevented).toBe(false);
      expect(changed).not.toHaveBeenCalled();
    }
  });

  it("keeps the curve ordered and the selected point selected", () => {
    const curve = new CurveEditorWidget({
      points: [0, 0.25, 0.5, 0.75, 1].map((x) => ({ x, y: x })),
    });
    expect(curve.removePoint(Number.NaN)).toBe(false);
    expect(curve.removePoint(1.5)).toBe(false);
    curve.selectPoint(2);
    curve.removePoint(1);
    expect(curve.points[curve.selectedIndex].x).toBe(0.5);
    curve.removePoint(2);
    expect(curve.points[curve.selectedIndex].x).toBe(0.5);

    const stacked = new CurveEditorWidget({
      points: [0, 0, 0, 1].map((x) => ({ x, y: 0 })),
    });
    stacked.movePoint(1, 0.5, 0);
    const xs = stacked.points.map((p) => p.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));

    // Constructor pins caller-provided endpoints to domainX boundaries
    const interior = new CurveEditorWidget({
      domainX: [1, 5],
      points: [
        { x: 2, y: 0.2 },
        { x: 4, y: 0.8 },
      ],
    });
    expect(interior.points[0].x).toBe(1);
    expect(interior.points[1].x).toBe(5);
  });

  it("keeps the point and change event unchanged when a move is invalid", () => {
    const curve = new CurveEditorWidget({
      points: [0, 0.5, 1].map((x) => ({ x, y: x })),
    });
    const previous = curve.points;
    const onChange = vi.fn();
    curve.on("uivaluechange", onChange);

    expect(() => curve.movePoint(1, 0.75, Number.NaN)).toThrow(RangeError);
    expect(curve.points).toEqual(previous);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("interpolates across the full span of a short segment", () => {
    const curve = new CurveEditorWidget({
      domainX: [0, 1e-13],
      points: [
        { x: 0, y: 0 },
        { x: 1e-13, y: 1 },
      ],
    });
    expect(curve.evaluate(5e-14)).toBe(0.5);
  });

  it("changes a step segment at its key", () => {
    const curve = new CurveEditorWidget({
      points: [
        { x: 0, y: 0, mode: "step" },
        { x: 0.5, y: 1 },
        { x: 1, y: 0 },
      ],
    });
    expect(curve.evaluate(0.499)).toBe(0);
    expect(curve.evaluate(0.5)).toBe(1);
  });

  it("drags the divider from the position that it shows", () => {
    const split = new SplitPane({ ratio: 0, minFirst: 100, gutterSize: 0 });
    const width = () => split.computePanes(1000, 10).first.width;
    split.dragBy(10, 1000);
    expect(width()).toBe(110);

    split.toggleCollapse("first");
    split.dragBy(-10, 1000);
    split.dragBy(0, 1000);
    expect(split.collapsed).toBe("first");
    split.dragBy(150, 1000);
    expect(split.collapsed).toBe("none");
    expect(width()).toBe(150);
    split.toggleCollapse("second");
    split.dragBy(10, 1000);
    expect(split.collapsed).toBe("second");
    split.dragBy(-200, 1000);
    expect(width()).toBe(800);

    // The same ratio still opens a collapsed pane, without a value change.
    const changed = vi.fn();
    split.on("uivaluechange", changed);
    split.toggleCollapse("first");
    split.ratio = 0.8;
    expect(split.collapsed).toBe("none");
    expect(changed).not.toHaveBeenCalled();

    // Keyboard movement starts from the displayed edge when collapsed
    const kbSplit = new SplitPane({ ratio: 0.4 });
    kbSplit.toggleCollapse("second");
    pressKey(kbSplit, "ArrowRight");
    expect(kbSplit.collapsed).toBe("second");
    pressKey(kbSplit, "ArrowLeft");
    expect(kbSplit.collapsed).toBe("none");
    expect(kbSplit.ratio).toBeCloseTo(0.98, 6);

    kbSplit.ratio = 0.6;
    kbSplit.toggleCollapse("first");
    pressKey(kbSplit, "ArrowLeft");
    expect(kbSplit.collapsed).toBe("first");
    pressKey(kbSplit, "ArrowRight", { shift: true });
    expect(kbSplit.collapsed).toBe("none");
    expect(kbSplit.ratio).toBeCloseTo(0.1, 6);
  });

  it("uses the measured divider position for accessibility and keyboard movement", () => {
    const split = new SplitPane({ ratio: 0, minFirst: 100, gutterSize: 0 });
    split.setMeasuredSize(1000, 10);
    expect(split.computePanes(1000, 10).first.width).toBe(100);
    expect(split.accessibilityValue.now).toBe(10);

    pressKey(split, "ArrowRight");
    expect(split.computePanes(1000, 10).first.width).toBe(120);
    expect(split.accessibilityValue.now).toBe(12);
  });

  it("reports the divider position to assistive technology", () => {
    const split = new SplitPane({ ratio: 0.3 });
    expect(split.accessibilityValue).toEqual({
      min: 0,
      max: 100,
      now: 30,
      orientation: "vertical",
    });
    split.toggleCollapse("first");
    expect(split.accessibilityValue.now).toBe(0);
    split.toggleCollapse("second");
    expect(split.accessibilityValue.now).toBe(100);
    expect(
      new SplitPane({ orientation: "vertical" }).accessibilityValue.orientation,
    ).toBe("horizontal");
  });

  it("projects a divider value and self-drawn rows into the DOM mirror", () => {
    class Element implements ElementLike {
      readonly attributes = new Map<string, string>();
      children: Element[] = [];
      parentNode: Element | null = null;
      id = "";
      setAttribute(name: string, value: string): void {
        this.attributes.set(name, value);
      }
      removeAttribute(name: string): void {
        this.attributes.delete(name);
      }
      appendChild(child: Element): void {
        child.parentNode?.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
      }
      removeChild(child: Element): void {
        this.children = this.children.filter((c) => c !== child);
      }
    }
    class Rows extends UIWidget {
      rows: WidgetAccessibilityItem[] = [];
      override get accessibilityItems(): readonly WidgetAccessibilityItem[] {
        return this.rows;
      }
      show(...keys: string[]): void {
        this.rows = keys.map((key, i) => ({
          key,
          role: "option",
          label: key,
          selected: i === 0,
          disabled: key === "b",
        }));
        this.notifyContentChange();
      }
    }
    const split = new SplitPane({ ratio: 0.25, minFirst: 100, gutterSize: 0 });
    const list = new Rows({ focusable: true, role: "listbox" });
    const mirror = installAccessibilityMirror([split, list], {
      document: {
        body: null,
        createElement: () => new Element(),
        getElementById: () => null,
      },
    });
    const divider = mirror.elementFor(split) as Element;
    expect(divider.attributes.get("aria-valuenow")).toBe("25");
    expect(divider.attributes.get("aria-orientation")).toBe("vertical");
    split.setMeasuredSize(200, 10);
    expect(divider.attributes.get("aria-valuenow")).toBe("50");

    const box = mirror.elementFor(list) as Element;
    const labels = () =>
      box.children.map((row) => row.attributes.get("aria-label"));
    list.show("a", "b");
    expect(labels()).toEqual(["a", "b"]);
    const [a, b] = box.children;
    expect(b.attributes.get("aria-disabled")).toBe("true");
    expect(box.attributes.get("aria-activedescendant")).toBe(a.id);
    list.show("b", "c", "a");
    expect(labels()).toEqual(["b", "c", "a"]);
    expect(box.children[0]).toBe(b);
    list.show("b");
    expect(labels()).toEqual(["b"]);
    list.show();
    expect(labels()).toEqual([]);
    mirror.dispose();
  });
});
