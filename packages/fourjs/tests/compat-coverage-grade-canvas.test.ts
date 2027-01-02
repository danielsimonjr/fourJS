import { afterEach, describe, expect, it, vi } from "vitest";
import { ColorWheel } from "../src/compat/addons/inspector/extensions/color-grading/ColorWheel.js";
import { CurveEditor } from "../src/compat/addons/inspector/extensions/color-grading/CurveEditor.js";
import { bindGradeCanvasInput } from "../src/compat/addons/inspector/extensions/color-grading/GradeCanvasInput.js";

const context = () => ({
  clearRect() {},
  beginPath() {},
  moveTo() {},
  lineTo() {},
  stroke() {},
  arc() {},
  fill() {},
  fillStyle: "",
  strokeStyle: "",
  lineWidth: 0,
});

/** A 100 × 100 canvas that receives the events the editors listen for. */
class Canvas extends EventTarget {
  width = 0;
  height = 0;
  className = "";
  rect = { left: 0, top: 0, width: 100, height: 100 };
  readonly captured = new Set<number>();
  readonly style = { touchAction: "" };
  readonly context = context();
  getContext() {
    return this.context;
  }
  getBoundingClientRect() {
    return this.rect;
  }
  setPointerCapture(id: number) {
    this.captured.add(id);
  }
  releasePointerCapture(id: number) {
    this.captured.delete(id);
  }
  send(type: string, init: Record<string, unknown> = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1,
      button: 0,
      clientX: 0,
      clientY: 0,
      ...init,
    });
    this.dispatchEvent(event);
    return event;
  }
}

function host(canvas = new Canvas()) {
  return { canvas, document: { createElement: () => canvas } };
}

afterEach(() => vi.unstubAllGlobals());

describe("grade canvas pointer input", () => {
  const bind = (canvas: Canvas) => {
    const moves: [number, number, boolean][] = [];
    const dispose = bindGradeCanvasInput(
      canvas,
      "Test",
      (x, y, start) => moves.push([x, y, start]),
      () => {},
    );
    return { moves, dispose };
  };

  it("follows only the primary button of the first pointer", () => {
    const canvas = new Canvas();
    const { moves } = bind(canvas);
    canvas.send("pointerdown", { button: 2 });
    canvas.send("pointerdown", { clientX: 50, clientY: 25 });
    canvas.send("pointerdown", { pointerId: 2 });
    canvas.send("pointermove", { pointerId: 2 });
    canvas.send("pointerup", { pointerId: 2 });
    canvas.send("pointermove", { clientX: 10 });
    canvas.send("pointercancel");
    canvas.send("pointermove");
    expect(moves).toEqual([
      [0.5, 0.25, true],
      [0.1, 0, false],
    ]);
  });

  it("ignores pointers while the canvas has no size", () => {
    const canvas = new Canvas();
    const { moves } = bind(canvas);
    canvas.rect = { left: 0, top: 0, width: 0, height: 100 };
    canvas.send("pointerdown");
    canvas.rect = { left: 0, top: 0, width: 100, height: 0 };
    canvas.send("pointermove");
    expect(moves).toEqual([]);
  });

  it("releases a captured pointer on dispose", () => {
    const canvas = new Canvas();
    const { moves, dispose } = bind(canvas);
    canvas.send("pointerdown");
    expect(canvas.captured.size).toBe(1);
    dispose();
    canvas.send("pointermove");
    expect(canvas.captured.size).toBe(0);
    expect(moves).toHaveLength(1);
  });

  it("accepts an element without the optional members", () => {
    const moves: number[] = [];
    const dispose = bindGradeCanvasInput(
      {},
      "Test",
      (x) => moves.push(x),
      () => {},
    );
    expect(dispose).not.toThrow();
    expect(moves).toEqual([]);
  });
});

describe("CurveEditor canvas editing", () => {
  const make = () => {
    const { canvas, document } = host();
    const changes = vi.fn();
    const editor = new CurveEditor({
      document,
      width: 100,
      height: 100,
      onChange: changes,
    });
    return { canvas, editor, changes };
  };
  const down = (canvas: Canvas, x: number, y: number) => {
    canvas.send("pointerdown", { clientX: x * 100, clientY: (1 - y) * 100 });
    canvas.send("pointerup");
  };

  it("uses the global document when none is given", () => {
    const { canvas, document } = host();
    vi.stubGlobal("document", document);
    expect(new CurveEditor().domElement).toBe(canvas);
    expect(canvas.width).toBe(220);
  });

  it("selects a near point, adds a far one and appends past the end", () => {
    const { canvas, editor } = make();
    down(canvas, 0.5, 0.5);
    down(canvas, 0.52, 0.54);
    expect(editor.getCurves().rgb).toHaveLength(3);
    down(canvas, 0.5, 0.9);
    expect(editor.getCurves().rgb[1]?.y).toBeCloseTo(0.9);
    editor.setCurves({ rgb: [{ x: 0.2, y: 0.2 }] });
    down(canvas, 0.8, 0.8);
    expect(editor.getCurves().rgb).toHaveLength(2);
  });

  it("stops a drag when the channel changes under the pointer", () => {
    const { canvas, editor, changes } = make();
    canvas.send("pointerdown", { clientX: 50, clientY: 50 });
    editor.setChannel("red");
    changes.mockClear();
    canvas.send("pointermove", { clientX: 60, clientY: 40 });
    expect(changes).not.toHaveBeenCalled();
    expect(editor.getCurves().red).toHaveLength(2);
    expect(canvas.context.strokeStyle).toBe("#ff5c5c");
  });

  it("moves the selected point with the arrow keys", () => {
    const { canvas, editor } = make();
    down(canvas, 0.5, 0.5);
    for (const key of ["ArrowUp", "ArrowRight"])
      canvas.send("keydown", { key });
    canvas.send("keydown", { key: "ArrowDown", shiftKey: true });
    canvas.send("keydown", { key: "ArrowLeft", shiftKey: true });
    const point = editor.getCurves().rgb[1];
    expect(point?.x).toBeCloseTo(0.42);
    expect(point?.y).toBeCloseTo(0.42);
  });

  it("deletes interior points but never the endpoints", () => {
    const { canvas, editor } = make();
    expect(canvas.send("keydown", { key: "Delete" }).defaultPrevented).toBe(
      false,
    );
    down(canvas, 0.5, 0.5);
    expect(canvas.send("keydown", { key: "Backspace" }).defaultPrevented).toBe(
      true,
    );
    expect(editor.getCurves().rgb).toHaveLength(2);
    down(canvas, 1, 1);
    expect(canvas.send("keydown", { key: "Delete" }).defaultPrevented).toBe(
      false,
    );
    expect(canvas.send("keydown", { key: "a" }).defaultPrevented).toBe(false);
    expect(editor.getCurves().rgb).toHaveLength(2);
  });

  it("keeps working without an onChange listener or 2D context", () => {
    const canvas = new Canvas();
    canvas.getContext = () => null as unknown as ReturnType<typeof context>;
    const editor = new CurveEditor({ document: host(canvas).document });
    down(canvas, 0.5, 0.8);
    expect(editor.getCurves().rgb).toHaveLength(3);
    editor.dispose();
    down(canvas, 0.2, 0.2);
    expect(editor.getCurves().rgb).toHaveLength(3);
  });

  it("has no element without a document", () => {
    const editor = new CurveEditor();
    expect(editor.domElement).toBeNull();
    expect(() => editor.dispose()).not.toThrow();
  });
});

describe("ColorWheel canvas editing", () => {
  it("uses the global document and default options", () => {
    const { canvas, document } = host();
    vi.stubGlobal("document", document);
    const wheel = new ColorWheel();
    expect(wheel.label).toBe("Color Wheel");
    expect(wheel.domElement).toBe(canvas);
    expect(canvas.width).toBe(110);
  });

  it("maps drags inside and outside the disc to RGB offsets", () => {
    const { canvas, document } = host();
    const changes = vi.fn();
    const wheel = new ColorWheel({ document, size: 100, onChange: changes });
    canvas.send("pointerdown", { clientX: 50, clientY: 50 });
    expect(wheel.values.r).toBeCloseTo(0);
    canvas.send("pointermove", { clientX: 1000, clientY: 50 });
    expect(wheel.values.r).toBeCloseTo(1 / 3);
    expect(wheel.values.g).toBeCloseTo(-1 / 6);
    expect(changes).toHaveBeenLastCalledWith(wheel.values);
  });

  it("nudges with arrow keys and ignores other keys", () => {
    const { canvas, document } = host();
    const wheel = new ColorWheel({ document });
    canvas.send("keydown", { key: "ArrowRight", shiftKey: true });
    expect(wheel.values.r).toBeCloseTo(0.1 / 3);
    canvas.send("keydown", { key: "ArrowLeft" });
    expect(wheel.values.r).toBeCloseTo(0.08 / 3);
    canvas.send("keydown", { key: "ArrowDown" });
    expect(wheel.values.g).toBeGreaterThan(wheel.values.b);
    canvas.send("keydown", { key: "ArrowUp", shiftKey: true });
    expect(wheel.values.g).toBeLessThan(wheel.values.b);
    expect(canvas.send("keydown", { key: "a" }).defaultPrevented).toBe(false);
    wheel.dispose();
    canvas.send("keydown", { key: "ArrowDown", shiftKey: true });
    expect(wheel.values.g).toBeLessThan(wheel.values.b);
  });

  it("keeps values without a document", () => {
    const wheel = new ColorWheel();
    wheel.setValues(2, -2, 0.5, 0.25);
    expect(wheel.values).toEqual({ r: 1, g: -1, b: 0.5, master: 0.25 });
    expect(wheel.domElement).toBeNull();
    expect(() => wheel.dispose()).not.toThrow();
  });
});

describe("CurveEditor channel assignment", () => {
  it("ignores keys when the assigned channel lacks the selected point", () => {
    const { canvas, document } = host();
    const editor = new CurveEditor({ document, width: 100, height: 100 });
    canvas.send("pointerdown", { clientX: 30, clientY: 30 });
    canvas.send("pointerup");
    canvas.send("pointerdown", { clientX: 60, clientY: 60 });
    canvas.send("pointerup");
    editor.channel = "red";
    expect(canvas.send("keydown", { key: "ArrowUp" }).defaultPrevented).toBe(
      false,
    );
    expect(editor.getCurves().red).toHaveLength(2);
  });
});
