import { describe, expect, it, vi } from "vitest";
import {
  ColorPicker,
  NumberInput,
  TreeView,
  type ColorPickerState,
  type TreeNodeItem,
} from "../src/index.js";

function keyEvent(
  target: object,
  key: string,
  modifiers: {
    alt?: boolean;
    ctrl?: boolean;
    meta?: boolean;
    shift?: boolean;
  } = {},
) {
  let prevented = false;
  return {
    target,
    key,
    modifiers: {
      alt: modifiers.alt ?? false,
      ctrl: modifiers.ctrl ?? false,
      meta: modifiers.meta ?? false,
      shift: modifiers.shift ?? false,
    },
    preventDefault() {
      prevented = true;
    },
    get defaultPrevented() {
      return prevented;
    },
  };
}

describe("NumberInput", () => {
  it("validates options, formats values with precision and unit, and clamps/snaps", () => {
    const input = new NumberInput({
      value: 1.25,
      min: -10,
      max: 10,
      step: 0.25,
      precision: 2,
      unit: "m",
      scrubSensitivity: 0.5,
    });
    expect(input.value).toBe(1.25);
    expect(input.formattedValue).toBe("1.25m");
    expect(input.min).toBe(-10);
    expect(input.max).toBe(10);
    expect(input.step).toBe(0.25);
    expect(input.precision).toBe(2);
    expect(input.unit).toBe("m");

    const changes: Array<{ previous: number; current: number }> = [];
    input.on("uivaluechange", (e) =>
      changes.push({ previous: e.previous, current: e.current }),
    );

    input.value = 12;
    expect(input.value).toBe(10);
    expect(changes).toEqual([{ previous: 1.25, current: 10 }]);

    // Assigning same resolved value does not emit
    input.value = 10;
    expect(changes).toHaveLength(1);

    // Unbounded & half-bounded input defaults
    const free = new NumberInput();
    expect(free.value).toBe(0);
    expect(free.formattedValue).toBe("0.00");
    free.value = 42.126;
    expect(free.formattedValue).toBe("42.13");
    const halfLow = new NumberInput({ min: 0, step: 2, value: -3 });
    expect(halfLow.value).toBe(0);
    halfLow.value = 3;
    expect(halfLow.value).toBe(4);
    const halfHigh = new NumberInput({ max: 5, step: 2, value: 9 });
    expect(halfHigh.value).toBe(4);
    halfHigh.value = -1.5;
    expect(halfHigh.value).toBe(-2);

    // Validation errors
    expect(() => new NumberInput({ min: 5, max: 1 })).toThrow(RangeError);
    expect(() => new NumberInput({ min: Number.POSITIVE_INFINITY })).toThrow(
      RangeError,
    );
    expect(() => new NumberInput({ max: Number.NEGATIVE_INFINITY })).toThrow(
      RangeError,
    );
    expect(
      () =>
        new NumberInput({
          min: Number.NEGATIVE_INFINITY,
          max: Number.NEGATIVE_INFINITY,
        }),
    ).toThrow(RangeError);
    expect(() => new NumberInput({ step: -1 })).toThrow(RangeError);
    expect(() => new NumberInput({ precision: -1 })).toThrow(RangeError);
    expect(() => new NumberInput({ scrubSensitivity: 0 })).toThrow(RangeError);
    expect(() => new NumberInput({ value: Number.NaN })).toThrow(RangeError);
  });

  it.each([0, Number.NEGATIVE_INFINITY])(
    "keeps an aligned decimal at the upper bound with minimum %s",
    (min) => {
      const input = new NumberInput({ min, max: 0.3, step: 0.1, value: 0.3 });
      expect(input.value).toBe(0.3);
    },
  );

  it.each([-Number.MAX_VALUE, Number.NEGATIVE_INFINITY])(
    "keeps the snapped value finite with minimum %s",
    (min) => {
      const input = new NumberInput({
        min,
        max: Number.MAX_VALUE,
        step: min === Number.NEGATIVE_INFINITY ? 0.5 : 1,
        value: Number.MAX_VALUE,
      });
      expect(input.value).toBe(Number.MAX_VALUE);
    },
  );

  it("keeps a negative value finite when stepping back would overflow", () => {
    const input = new NumberInput({
      max: -1.2e308,
      step: 1e308,
      value: -1.2e308,
    });
    expect(input.value).toBe(-1.2e308);
  });

  it("supports keyboard stepping, modifier multipliers, Home/End, scrubbing, and text parsing", () => {
    const input = new NumberInput({
      value: 2,
      min: 0,
      max: 20,
      step: 0.5,
      precision: 1,
      scrubSensitivity: 1,
    });

    const up = keyEvent(input, "ArrowUp");
    input.emit("keydown", up as never);
    expect(input.value).toBe(2.5);
    expect(up.defaultPrevented).toBe(true);

    const shiftUp = keyEvent(input, "ArrowUp", { shift: true });
    input.emit("keydown", shiftUp as never);
    expect(input.value).toBe(7.5); // + 0.5 * 10

    const altDown = keyEvent(input, "ArrowDown", { alt: true });
    input.emit("keydown", altDown as never);
    expect(input.value).toBeCloseTo(7.45, 9); // 0.1 of the 0.5 step

    const continuous = new NumberInput({ value: 5, step: 0, precision: 3 });
    continuous.emit(
      "keydown",
      keyEvent(continuous, "ArrowDown", { alt: true }) as never,
    );
    expect(continuous.value).toBeCloseTo(4.9, 6);
    continuous.emit("keydown", keyEvent(continuous, "ArrowUp") as never);
    expect(continuous.value).toBeCloseTo(5.9, 6);
    continuous.emit("keydown", keyEvent(continuous, "Home") as never);
    expect(continuous.value).toBeCloseTo(5.9, 6); // unbounded Home is a no-op
    continuous.emit("keydown", keyEvent(continuous, "End") as never);
    expect(continuous.value).toBeCloseTo(5.9, 6); // unbounded End is a no-op

    input.emit("keydown", keyEvent(input, "Home") as never);
    expect(input.value).toBe(0);
    input.emit("keydown", keyEvent(input, "End") as never);
    expect(input.value).toBe(20);

    // Unhandled keys & modifiers do not preventDefault
    const ignoredCtrl = keyEvent(input, "ArrowUp", { ctrl: true });
    input.emit("keydown", ignoredCtrl as never);
    expect(ignoredCtrl.defaultPrevented).toBe(false);
    const ignoredOther = keyEvent(input, "KeyA");
    input.emit("keydown", ignoredOther as never);
    expect(ignoredOther.defaultPrevented).toBe(false);

    // Pointer scrub
    input.value = 4;
    input.scrubBy(3);
    expect(input.value).toBe(5.5); // 4 + 3 * 0.5 * 1
    expect(() => input.scrubBy(Number.NaN)).toThrow(RangeError);

    // Deltas below half a step add up, and a bound does not store the overshoot.
    const slow = new NumberInput({ step: 1, max: 3, scrubSensitivity: 0.1 });
    for (let i = 0; i < 10; i++) slow.scrubBy(1);
    expect(slow.value).toBe(1);
    slow.scrubBy(500);
    expect(slow.value).toBe(3);
    slow.scrubBy(-10);
    expect(slow.value).toBe(2);
    slow.value = 0;
    slow.scrubBy(4);
    expect(slow.value).toBe(0);

    // Text commit (with and without unit suffix)
    const metered = new NumberInput({ value: 0, min: 0, max: 20, unit: "m" });
    expect(metered.commitText(" 12.5 m ")).toBe(true);
    expect(metered.value).toBe(12.5);
    expect(metered.commitText("   ")).toBe(false);
    expect(input.commitText(" 12.5 ")).toBe(true);
    expect(input.value).toBe(12.5);
    expect(input.commitText("not-a-number")).toBe(false);
    expect(input.value).toBe(12.5);

    // Disabled guard
    input.disabled = true;
    input.scrubBy(10);
    expect(input.value).toBe(12.5);
    expect(input.commitText("1")).toBe(false);
    input.emit("keydown", keyEvent(input, "ArrowDown") as never);
    expect(input.value).toBe(12.5);
  });
});

describe("ColorPicker", () => {
  it("converts between HSV, RGB, CSS/hex strings, and packed hex using @fourjs/math", () => {
    const picker = new ColorPicker({ hex: "#ff8000", alpha: 0.5 });
    expect(picker.hex).toBe("#ff8000");
    expect(picker.packedHex).toBe(0xff8000);
    expect(picker.alpha).toBeCloseTo(0.5, 6);
    expect(picker.rgb[0]).toBeCloseTo(1, 3);
    expect(picker.rgb[1]).toBeCloseTo(128 / 255, 3);
    expect(picker.rgb[2]).toBeCloseTo(0, 3);
    expect(picker.linearRgb[0]).toBeCloseTo(1, 3);
    expect(picker.linearRgb[1]).toBeLessThan(0.25);
    expect(picker.linearRgb[2]).toBeCloseTo(0, 3);
    expect(picker.hue).toBeCloseTo(30.117, 1);
    expect(picker.saturation).toBeCloseTo(1, 3);
    expect(picker.value).toBeCloseTo(1, 3);

    const onChange = vi.fn();
    picker.on("uivaluechange", onChange);

    picker.setHsv(240, 1, 1, 1);
    expect(picker.hex).toBe("#0000ff");
    expect(picker.alpha).toBe(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    // Duplicate assignment is silent
    picker.setHsv(240, 1, 1, 1);
    expect(onChange).toHaveBeenCalledTimes(1);

    picker.setRgb(0, 1, 0, 0.75);
    expect(picker.hex).toBe("#00ff00");
    expect(picker.alpha).toBe(0.75);

    picker.setHex(0x336699);
    expect(picker.hex).toBe("#336699");
    picker.setHex("#abcdef");
    expect(picker.hex).toBe("#abcdef");

    const defaultPicker = new ColorPicker();
    expect(defaultPicker.hex).toBe("#ffffff");
    expect(defaultPicker.alpha).toBe(1);

    expect(() => picker.setHsv(Number.NaN, 1, 1)).toThrow(RangeError);
    expect(() => picker.setRgb(0, Number.POSITIVE_INFINITY, 0)).toThrow(
      RangeError,
    );
    expect(() => picker.setHex("not-a-color")).toThrow();
    expect(() => picker.setHex(-1)).toThrow(RangeError);
    expect(() => picker.setHex(0x1000000)).toThrow(RangeError);
    expect(() => picker.setHex(1.5)).toThrow(RangeError);
    expect(() => picker.setHex(Number.NaN)).toThrow(RangeError);
    expect(() => new ColorPicker({ hex: -1 })).toThrow(RangeError);
  });

  it("reports nested color transitions in the order they happened", () => {
    const onColorChange = vi.fn();
    const picker = new ColorPicker({ hex: "#ff0000", onColorChange });
    picker.on("uivaluechange", ({ current }) => {
      if (current === 0x00ff00) picker.setHex("#0000ff");
    });

    picker.setHex("#00ff00");

    expect(picker.hex).toBe("#0000ff");
    expect(onColorChange).toHaveBeenCalledTimes(2);
    expect(onColorChange).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ hue: 120 }),
      expect.objectContaining({ hue: 0 }),
    );
    expect(onColorChange).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ hue: 240 }),
      expect.objectContaining({ hue: 120 }),
    );
  });

  it("publishes a nested change after a listener throws", () => {
    const colors: string[] = [];
    const picker: ColorPicker = new ColorPicker({
      hex: "#000000",
      onColorChange: () => {
        colors.push(picker.hex);
        if (colors.length > 1) return;
        picker.setHex("#00ff00");
        throw new Error("listener");
      },
    });
    expect(() => picker.setHex("#ff0000")).toThrow("listener");
    expect(colors).toEqual(["#ff0000", "#00ff00"]);
    picker.setHex("#0000ff");
    expect(colors).toHaveLength(3);
  });

  it("publishes no nested change after a listener disposes the widget", () => {
    const onColorChange = vi.fn(() => {
      picker.setHex("#00ff00");
      picker.dispose();
    });
    const picker: ColorPicker = new ColorPicker({
      hex: "#000000",
      onColorChange,
    });
    picker.setHex("#ff0000");
    expect(onColorChange).toHaveBeenCalledTimes(1);
  });

  it("maps wheel points, SV square points, and keyboard nudges", () => {
    const picker = new ColorPicker({
      width: 100,
      height: 100,
      hex: "#ff0000",
    });
    picker.layout();

    // Right edge of wheel => angle 0 deg, radius 1 => pure red
    picker.setFromWheelPoint(100, -50);
    expect(picker.hue).toBeCloseTo(0, 2);
    expect(picker.saturation).toBeCloseTo(1, 2);

    // Center of wheel => saturation 0
    picker.setFromWheelPoint(50, -50);
    expect(picker.saturation).toBeCloseTo(0, 2);

    // SV square: x=100 (S=1), y=-100 (V=0 bottom)
    picker.setFromSquarePoint(100, -100);
    expect(picker.saturation).toBeCloseTo(1, 2);
    expect(picker.value).toBeCloseTo(0, 2);

    // SV square: x=50 (S=0.5), y=0 (V=1 top)
    picker.setFromSquarePoint(50, 0);
    expect(picker.saturation).toBeCloseTo(0.5, 2);
    expect(picker.value).toBeCloseTo(1, 2);

    // Zero-size box is safely ignored
    const zero = new ColorPicker({ width: 0, height: 0 });
    zero.setFromWheelPoint(10, -10);
    zero.setFromSquarePoint(10, -10);
    expect(zero.hex).toBe("#ffffff");

    // Keyboard adjustments: Left/Right adjust hue, Up/Down adjust value, Shift+Left/Right adjust saturation
    picker.setHsv(10, 0.5, 0.5);
    picker.emit("keydown", keyEvent(picker, "ArrowRight") as never);
    expect(picker.hue).toBeCloseTo(15, 3);
    picker.emit("keydown", keyEvent(picker, "ArrowLeft") as never);
    expect(picker.hue).toBeCloseTo(10, 3);
    picker.emit("keydown", keyEvent(picker, "ArrowUp") as never);
    expect(picker.value).toBeCloseTo(0.55, 3);
    picker.emit("keydown", keyEvent(picker, "ArrowDown") as never);
    expect(picker.value).toBeCloseTo(0.5, 3);
    picker.emit(
      "keydown",
      keyEvent(picker, "ArrowRight", { shift: true }) as never,
    );
    expect(picker.saturation).toBeCloseTo(0.55, 3);
    picker.emit(
      "keydown",
      keyEvent(picker, "ArrowLeft", { shift: true }) as never,
    );
    expect(picker.saturation).toBeCloseTo(0.5, 3);

    const ignored = keyEvent(picker, "Tab");
    picker.emit("keydown", ignored as never);
    expect(ignored.defaultPrevented).toBe(false);

    picker.disabled = true;
    picker.emit("keydown", keyEvent(picker, "ArrowRight") as never);
    expect(picker.hue).toBeCloseTo(10, 3);
  });
});

describe("TreeView", () => {
  const sampleTree: TreeNodeItem<{ kind: string }>[] = [
    {
      id: "scene",
      label: "Scene",
      expanded: true,
      data: { kind: "scene" },
      children: [
        {
          id: "rig",
          label: "CameraRig",
          expanded: false,
          data: { kind: "group" },
          children: [
            { id: "main-cam", label: "MainCamera", data: { kind: "camera" } },
          ],
        },
        { id: "sun", label: "SunLight", data: { kind: "light" } },
        {
          id: "locked",
          label: "LockedMesh",
          disabled: true,
          data: { kind: "mesh" },
        },
      ],
    },
  ];

  it("flattens visible rows, expands/collapses, filters with ancestors, and selects", () => {
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    const tree = new TreeView({
      items: sampleTree,
      onSelect,
      onActivate,
    });

    expect(
      tree.visibleRows.map((r) => [r.item.id, r.depth, r.expanded]),
    ).toEqual([
      ["scene", 0, true],
      ["rig", 1, false],
      ["sun", 1, false],
      ["locked", 1, false],
    ]);

    tree.expand("rig");
    expect(tree.visibleRows.map((r) => r.item.id)).toEqual([
      "scene",
      "rig",
      "main-cam",
      "sun",
      "locked",
    ]);

    tree.toggle("rig");
    expect(tree.visibleRows.map((r) => r.item.id)).toEqual([
      "scene",
      "rig",
      "sun",
      "locked",
    ]);

    tree.expandAll();
    expect(tree.isExpanded("rig")).toBe(true);
    tree.collapseAll();
    expect(tree.visibleRows.map((r) => r.item.id)).toEqual(["scene"]);

    // Filtering auto-reveals matching descendants with their ancestor chain
    tree.setFilter("maincam");
    expect(tree.filterText).toBe("maincam");
    expect(tree.visibleRows.map((r) => r.item.id)).toEqual([
      "scene",
      "rig",
      "main-cam",
    ]);

    tree.setFilter("");
    tree.expand("scene");
    tree.select("sun");
    expect(tree.selectedId).toBe("sun");
    expect(tree.selectedItem?.label).toBe("SunLight");
    expect(onSelect).toHaveBeenCalledTimes(1);

    // Selecting disabled or unknown item is ignored
    tree.select("locked");
    expect(tree.selectedId).toBe("sun");
    tree.select("nonexistent");
    expect(tree.selectedId).toBe("sun");
    tree.select(null);
    expect(tree.selectedId).toBeNull();
    tree.select(null); // already null
    tree.collapse("nonexistent");
    tree.expand("scene"); // already expanded
    tree.select("sun");
    tree.select("sun"); // duplicate selection
    tree.setFilter(""); // unchanged filter

    // Replacing items clears stale selection
    tree.select("sun");
    tree.setItems([{ id: "only", label: "Only" }]);
    expect(tree.selectedId).toBeNull();
    expect(tree.visibleRows).toHaveLength(1);

    // Duplicate IDs throw
    expect(
      () =>
        new TreeView({
          items: [
            { id: "dup", label: "A" },
            { id: "dup", label: "B" },
          ],
        }),
    ).toThrow(Error);
    expect(
      () => new TreeView({ items: [{ id: "   ", label: "Blank" }] }),
    ).toThrow(TypeError);
  });

  it("moves to the visible parent without collapsing a filtered branch", () => {
    const tree = new TreeView({ items: sampleTree });
    tree.expand("rig");
    tree.setFilter("maincam");
    tree.select("rig");

    tree.emit("keydown", keyEvent(tree, "ArrowLeft") as never);

    expect(tree.selectedId).toBe("scene");
    tree.setFilter("");
    expect(tree.isExpanded("rig")).toBe(true);
    expect(tree.visibleRows.map((row) => row.item.id)).toContain("main-cam");
  });

  it("supports full WAI-ARIA keyboard navigation and activation", () => {
    const onActivate = vi.fn();
    const tree = new TreeView({ items: sampleTree, onActivate });
    const uiActivate = vi.fn();
    tree.on("uiactivate", uiActivate);

    // ArrowUp from null selects last enabled row
    tree.emit("keydown", keyEvent(tree, "ArrowUp") as never);
    expect(tree.selectedId).toBe("sun");
    tree.select(null);

    // ArrowDown from null selects first row
    tree.emit("keydown", keyEvent(tree, "ArrowDown") as never);
    expect(tree.selectedId).toBe("scene");

    // ArrowDown moves to rig
    tree.emit("keydown", keyEvent(tree, "ArrowDown") as never);
    expect(tree.selectedId).toBe("rig");

    // ArrowRight expands collapsed rig
    tree.emit("keydown", keyEvent(tree, "ArrowRight") as never);
    expect(tree.isExpanded("rig")).toBe(true);

    // Second ArrowRight moves into first child main-cam
    tree.emit("keydown", keyEvent(tree, "ArrowRight") as never);
    expect(tree.selectedId).toBe("main-cam");

    // ArrowLeft on leaf moves to parent rig
    tree.emit("keydown", keyEvent(tree, "ArrowLeft") as never);
    expect(tree.selectedId).toBe("rig");

    // ArrowLeft on expanded parent collapses it
    tree.emit("keydown", keyEvent(tree, "ArrowLeft") as never);
    expect(tree.isExpanded("rig")).toBe(false);

    // End skips disabled last row and selects sun
    tree.emit("keydown", keyEvent(tree, "End") as never);
    expect(tree.selectedId).toBe("sun");

    // ArrowUp moves back to rig
    tree.emit("keydown", keyEvent(tree, "ArrowUp") as never);
    expect(tree.selectedId).toBe("rig");

    // Home jumps to scene
    tree.emit("keydown", keyEvent(tree, "Home") as never);
    expect(tree.selectedId).toBe("scene");

    // Enter & Space activate selected item
    tree.emit("keydown", keyEvent(tree, "Enter") as never);
    tree.emit("keydown", keyEvent(tree, " ") as never);
    expect(onActivate).toHaveBeenCalledTimes(2);
    expect(uiActivate).toHaveBeenCalledTimes(2);

    // Unhandled key does not preventDefault
    const other = keyEvent(tree, "Escape");
    tree.emit("keydown", other as never);
    expect(other.defaultPrevented).toBe(false);

    // Disabled tree ignores keys and activation
    tree.disabled = true;
    tree.emit("keydown", keyEvent(tree, "ArrowDown") as never);
    expect(tree.selectedId).toBe("scene");
    tree.activate("scene");
    expect(onActivate).toHaveBeenCalledTimes(2);
  });
});

describe("inspector widget change reports", () => {
  it("redraws for every color change and keeps the value event for the packed color", () => {
    const changes: [ColorPickerState, ColorPickerState][] = [];
    const picker = new ColorPicker({
      hex: "#ff0000",
      onColorChange: (current, previous) => changes.push([current, previous]),
    });
    const packed: [number, number][] = [];
    picker.on("uivaluechange", (e) => packed.push([e.previous, e.current]));

    picker.setHsv(0, 1, 1, 0.5);
    expect(packed).toEqual([]);
    expect(changes[0][1].alpha).toBe(1);
    expect(changes[0][0].alpha).toBe(0.5);

    picker.setHsv(240, 0, 1);
    expect(packed).toEqual([[0xff0000, 0xffffff]]);
    const version = picker.accessibilityVersion;
    picker.setHex("#ffffff");
    expect(picker.hue).toBe(240);
    expect(picker.accessibilityVersion).toBe(version);
    expect(packed).toHaveLength(1);
    expect(changes).toHaveLength(2);
    picker.setHex("#ffffff");
    expect(changes).toHaveLength(2);
  });

  it("reports a selection that a new model removes or disables, and ignores expanding leaves", () => {
    const onSelect = vi.fn();
    const tree = new TreeView({
      items: [
        { id: "a", label: "A", expanded: true },
        { id: "branch", label: "Branch", children: [{ id: "c", label: "C" }] },
      ],
      onSelect,
    });
    expect(tree.isExpanded("a")).toBe(false);
    tree.expand("a");
    expect(tree.isExpanded("a")).toBe(false);
    tree.toggle("a");
    expect(tree.isExpanded("a")).toBe(false);

    tree.expand("branch");
    expect(tree.isExpanded("branch")).toBe(true);

    tree.select("a");
    tree.setItems([
      { id: "a", label: "A2" },
      { id: "branch", label: "NowLeaf" },
    ]);
    expect(tree.isExpanded("branch")).toBe(false);
    expect(onSelect).toHaveBeenCalledTimes(1);

    // Disabling the selected item clears selection and notifies onSelect(null)
    tree.setItems([{ id: "a", label: "A2", disabled: true }]);
    expect(tree.selectedId).toBeNull();
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(onSelect).toHaveBeenCalledTimes(2);

    tree.setItems([{ id: "b", label: "B" }]);
    tree.select("b");
    tree.setItems([{ id: "c", label: "C" }]);
    expect(tree.selectedId).toBeNull();
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(onSelect).toHaveBeenCalledTimes(4);
  });

  it("moves right only to an enabled direct child", () => {
    const tree = new TreeView({
      items: [
        {
          id: "root",
          label: "Root",
          expanded: true,
          children: [
            {
              id: "off",
              label: "Off",
              disabled: true,
              expanded: true,
              children: [{ id: "deep", label: "Deep" }],
            },
          ],
        },
        { id: "sibling", label: "Sibling" },
      ],
    });
    tree.select("root");
    tree.emit("keydown", keyEvent(tree, "ArrowRight") as never);
    expect(tree.selectedId).toBe("root");
  });

  it("reads each label once for a filter", () => {
    let reads = 0;
    let item: TreeNodeItem = { id: "leaf", label: "needle" };
    for (let i = 0; i < 50; i++) {
      const child = item;
      item = {
        id: `n${String(i)}`,
        get label() {
          reads++;
          return "branch";
        },
        children: [child],
      };
    }
    const tree = new TreeView({ items: [item] });
    reads = 0;
    tree.setFilter("needle");
    expect(tree.visibleRows).toHaveLength(51);
    expect(reads).toBe(50);
  });
});
