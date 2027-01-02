import {
  SceneKeyEvent,
  buildPropagationPath,
  dispatchKeyEvent,
  type KeyModifiers,
} from "@fourjs/input";
import { describe, expect, it, vi } from "vitest";
import {
  ColorPicker,
  ColorRampEditor,
  CurveEditorWidget,
  NumberInput,
  SplitPane,
  TreeView,
  VectorInput,
  type UIWidget,
} from "../src/index.js";
import { resolveValue } from "../src/numbers.js";

function key(
  target: UIWidget,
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

function skinned(widget: UIWidget) {
  const onContentChange = vi.fn();
  widget.skin = { onContentChange };
  return onContentChange;
}

describe("Editor input widgets", () => {
  const items = [
    {
      id: "a",
      label: "A",
      expanded: true,
      children: [{ id: "b", label: "B" }],
    },
  ];

  it("accepts a frozen accessibility record", () => {
    expect(
      () => new NumberInput({ accessibility: Object.freeze({ label: "x" }) }),
    ).not.toThrow();
  });

  it("keeps widget defaults independent when options share an accessibility record", () => {
    const shared = { label: "x" };
    const a = new NumberInput({ accessibility: shared });
    new ColorPicker({ accessibility: shared });
    expect(a.role).toBe("spinbutton");
    expect(shared).toEqual({ label: "x" });
  });

  it("gives explicit accessibility roles precedence over widget defaults", () => {
    expect(new NumberInput({ accessibility: { role: "slider" } }).role).toBe(
      "slider",
    );
  });

  it("notifies its skin when adding a color stop", () => {
    const w = new ColorRampEditor();
    const s = skinned(w);
    w.addStop(0.5, [1, 0, 0, 1]);
    expect(s).toHaveBeenCalled();
  });

  it("does not update a disabled color picker through the hue wheel", () => {
    const w = new ColorPicker({ disabled: true, width: 100, height: 100 });
    w.layout();
    w.setFromWheelPoint(100, -50);
    expect(w.hex).toBe("#ffffff");
  });

  it("does not update a disabled color picker through the saturation square", () => {
    const w = new ColorPicker({ disabled: true, width: 100, height: 100 });
    w.layout();
    w.setFromSquarePoint(100, -100);
    expect(w.hex).toBe("#ffffff");
  });

  it("reports programmatic tree activation with its matching source", () => {
    const t = new TreeView({ items });
    const f = vi.fn();
    t.on("uiactivate", f);
    t.activate("a");
    expect(f.mock.calls[0]![0].source).toBe("programmatic");
  });

  it("selects the visible ancestor when a tree branch collapses", () => {
    const t = new TreeView({ items: [{ id: "z", label: "Z" }, ...items] });
    t.select("b");
    t.collapse("a");
    expect(t.selectedId).toBe("a");
  });

  it("stops tree activation when the selection callback disposes it", () => {
    const onActivate = vi.fn();
    const t: TreeView = new TreeView({
      items,
      onSelect: () => t.dispose(),
      onActivate,
    });
    t.activate("b");
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("preserves other linked vector components when changing a zero component", () => {
    const v = new VectorInput({ value: [0, 4, 6], linked: true });
    v.setComponent(0, 1);
    expect(v.value).toEqual([1, 4, 6]);
  });

  it("preserves hue when assigning an unchanged achromatic hex color", () => {
    const onColorChange = vi.fn();
    const c = new ColorPicker({ onColorChange });
    c.setHsv(200, 0, 1);
    onColorChange.mockClear();
    c.setHex(c.hex);
    expect([c.hue, onColorChange.mock.calls.length]).toEqual([200, 0]);
  });

  it("restarts numeric scrubbing after a listener changes the value", () => {
    const n = new NumberInput({ step: 1 });
    n.on("uivaluechange", ({ current }) => {
      if (current === 10) n.value = 0;
    });
    n.scrubBy(10);
    n.scrubBy(1);
    expect(n.value).toBe(1);
  });

  it("clears numeric scrub residue after external assignments", () => {
    const n = new NumberInput({ step: 1 });
    n.scrubBy(0.4);
    n.value = 5;
    n.value = 0;
    n.scrubBy(0.4);
    expect(n.value).toBe(0);
  });

  it("does not emit a value change when nudging a pinned curve endpoint", () => {
    const w = new CurveEditorWidget();
    const f = vi.fn();
    w.on("uivaluechange", f);
    key(w, "ArrowLeft");
    expect(f).not.toHaveBeenCalled();
  });

  it("keeps a curve point at the same x coordinate during a vertical move", () => {
    const w = new CurveEditorWidget({
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0 },
        { x: 0.5, y: 1 },
        { x: 1, y: 1 },
      ],
    });
    w.movePoint(2, 0.5, 0.8);
    expect(w.points[2]!.x).toBe(0.5);
  });

  it("reaches the upper bound on a grid with a negative anchor", () => {
    expect(resolveValue(0.2, -1, 0.2, 0.1)).toBe(0.2);
  });

  it("notifies its skin when selecting a color stop", () => {
    const w = new ColorRampEditor();
    const f = skinned(w);
    w.selectStop("stop-1");
    expect(f).toHaveBeenCalled();
  });

  it("does not emit when applying the current curve point mode", () => {
    const w = new CurveEditorWidget();
    const f = vi.fn();
    w.on("uivaluechange", f);
    w.setPointMode(0, "linear");
    expect(f).not.toHaveBeenCalled();
  });

  it("does not emit when moving a ramp stop to its current position", () => {
    const f = vi.fn();
    new ColorRampEditor({ onChange: f }).moveStop("stop-0", 0);
    expect(f).not.toHaveBeenCalled();
  });

  it("does not emit when assigning the current ramp interpolation", () => {
    const f = vi.fn();
    new ColorRampEditor({ onChange: f }).interpolation = "linear";
    expect(f).not.toHaveBeenCalled();
  });

  it("clears numeric scrub residue after keyboard edits", () => {
    const n = new NumberInput({ step: 1 });
    n.scrubBy(0.4);
    key(n, "ArrowUp");
    key(n, "ArrowDown");
    n.scrubBy(0.4);
    expect(n.value).toBe(0);
  });

  it("rejects non-finite ramp positions and channels before changing the stops", () => {
    const ramp = new ColorRampEditor();
    const before = ramp.stops;
    expect(() => ramp.addStop(NaN, [1, 0, 0, 1])).toThrow(RangeError);
    expect(() => ramp.moveStop("stop-0", NaN)).toThrow(RangeError);
    expect(() => ramp.setStopColor("stop-0", [NaN, 0, 0, 1])).toThrow(
      RangeError,
    );
    expect(
      () =>
        new ColorRampEditor({
          stops: [
            { position: NaN, color: [0, 0, 0, 1] },
            { position: 1, color: [1, 1, 1, 1] },
          ],
        }),
    ).toThrow(RangeError);
    expect(ramp.stops).toEqual(before);
  });

  it.each(["ctrl", "meta"] as const)(
    "leaves %s arrow shortcuts to the host",
    (modifier) => {
      for (const widget of [
        new ColorRampEditor(),
        new ColorPicker(),
        new CurveEditorWidget(),
        new SplitPane(),
        new TreeView({ items: [{ id: "a", label: "A" }] }),
        new VectorInput(),
      ]) {
        for (const arrow of ["ArrowLeft", "ArrowDown"]) {
          expect(
            key(widget, arrow, { [modifier]: true }).defaultPrevented,
          ).toBe(false);
        }
      }
    },
  );

  it("samples the end of a step curve at the exact last key", () => {
    const curve = new CurveEditorWidget({
      domainX: [-1, -0.3],
      points: [
        { x: -1, y: 0, mode: "step" },
        { x: -0.3, y: 1 },
      ],
    });
    expect(curve.sample(1)).toEqual([
      [-1, 0],
      [-0.3, 1],
    ]);
  });

  it("selects adjacent curve points with PageUp and PageDown", () => {
    const curve = new CurveEditorWidget({
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.5 },
        { x: 1, y: 1 },
      ],
    });
    expect(key(curve, "PageUp").defaultPrevented).toBe(true);
    expect(curve.selectedIndex).toBe(1);
    expect(key(curve, "PageDown").defaultPrevented).toBe(true);
    expect(curve.selectedIndex).toBe(0);
    key(curve, "PageDown");
    expect(curve.selectedIndex).toBe(2);
  });
});
