import { expect, it, vi } from "vitest";
import { mountCurveCanvas } from "../src/inspector-curve-canvas.js";

it("scales the plot to its CSS size, captures drags and releases listeners and resize observation", () => {
  let width = 140;
  const calls = {
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
  };
  let resize = () => {};
  const disconnected = vi.fn(),
    captured = vi.fn();
  class Canvas extends EventTarget {
    ownerDocument = {
      createElement: () => this,
      defaultView: {
        devicePixelRatio: 2,
        ResizeObserver: class {
          constructor(fn: () => void) {
            resize = fn;
          }
          observe() {}
          disconnect = disconnected;
        },
      },
    };
    width = 0;
    height = 0;
    textContent = null;
    setAttribute() {}
    append() {}
    remove() {}
    focus() {}
    setPointerCapture = captured;
    getContext() {
      return calls;
    }
    getBoundingClientRect() {
      return { width, height: 100, left: 10, top: 12 };
    }
  }
  const canvas = new Canvas();
  let points = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    writes = 0;
  const plot = mountCurveCanvas(
    canvas,
    "green",
    () => points,
    () => (v) => v,
    (next) => {
      points = next;
      ++writes;
      plot.draw();
    },
  )!;
  expect(canvas.width).toBe(280);
  expect(calls.lineTo).toHaveBeenCalled();
  function fire(type: string, props: Record<string, unknown> = {}) {
    canvas.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), props),
    );
  }
  function pointer(type: string, x: number, y: number, id = 5, button = 0) {
    fire(type, {
      clientX: 10 + (28 + x * (canvas.width - 38)) / 2,
      clientY: 12 + (10 + (1 - y) * (canvas.height - 26)) / 2,
      pointerId: id,
      button,
    });
  }
  pointer("pointerdown", 0.4, 0.6, 5, 1);
  pointer("pointermove", 0.2, 0.1);
  expect(writes).toBe(0);
  pointer("pointerdown", 0.4, 0.6);
  expect(points).toHaveLength(3);
  expect(captured).toHaveBeenCalledWith(5);
  pointer("pointerdown", 0.1, 0.2, 8);
  pointer("pointermove", 0.1, 0.2, 8);
  expect(writes).toBe(1);
  pointer("pointermove", 0.8, 0.4);
  pointer("pointerup", 0.8, 0.4);
  expect(points[1].x).toBeCloseTo(0.8);
  fire("keydown", { key: "Escape" });
  expect(points).toHaveLength(2);
  pointer("pointerdown", 0, 0);
  pointer("pointermove", 0.5, 0.75);
  pointer("pointercancel", 0.5, 0.75);
  expect(points[0]).toEqual({ x: 0, y: 0.75 });
  fire("keydown", { key: "Backspace" });
  pointer("dblclick", 0, 0.75);
  expect(points).toHaveLength(2);
  pointer("pointerdown", 0.5, 0.5);
  pointer("pointerup", 0.5, 0.5);
  fire("keydown", { key: "Delete" });
  expect(points).toHaveLength(2);
  pointer("pointerdown", 0.6, 0.25);
  pointer("pointerup", 0.6, 0.25);
  pointer("dblclick", 0.6, 0.25);
  expect(points).toHaveLength(2);
  // Clicking at an endpoint's input but away from its knot never duplicates the input.
  pointer("pointerdown", 0, 0.1);
  pointer("pointerup", 0, 0.1);
  expect(points).toHaveLength(2);
  fire("blur");
  width = 0;
  resize();
  expect(canvas.width).toBe(280);
  width = 160;
  resize();
  expect(canvas.width).toBe(320);
  const before = writes;
  plot.dispose();
  expect(disconnected).toHaveBeenCalledOnce();
  pointer("pointerdown", 0.4, 0.6);
  expect(writes).toBe(before);
});
