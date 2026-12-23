import { describe, expect, it } from "vitest";
import { forwardCanvasInput, WorkerCanvasInput } from "../src/index.js";

class Port extends EventTarget {
  starts = 0;
  start() {
    this.starts++;
  }
  postMessage(data: unknown) {
    this.dispatchEvent(
      new MessageEvent("message", { data: structuredClone(data) }),
    );
  }
}
class Canvas extends EventTarget {
  rect = { left: 2, top: 3, width: 4, height: 5 };
  captured = new Set<number>();
  setPointerCapture(id: number) {
    this.captured.add(id);
  }
  hasPointerCapture(id: number) {
    return this.captured.has(id);
  }
  releasePointerCapture(id: number) {
    this.captured.delete(id);
  }
  getBoundingClientRect() {
    return this.rect;
  }
}
function fire(target: EventTarget, type: string, data: object) {
  const event = Object.assign(new Event(type, { cancelable: true }), data);
  target.dispatchEvent(event);
  return event;
}
describe("worker canvas input", () => {
  it("delivers event-time CSS bounds, pointer identity, key modifiers and wheel data", () => {
    const canvas = new Canvas(),
      keyboard = new EventTarget(),
      port = new Port();
    const worker = new WorkerCanvasInput(port);
    expect(worker.getBoundingClientRect()).toEqual({
      left: 0,
      top: 0,
      width: 0,
      height: 0,
    });
    const host = forwardCanvasInput(canvas, port, {
      keyboardTarget: keyboard,
      preventDefault: ["wheel"],
      capturePointers: true,
    });
    expect(port.starts).toBe(2);
    expect(worker.getBoundingClientRect()).toEqual(canvas.rect);
    const received: unknown[] = [];
    const listen = (event: Event) =>
      received.push([event, worker.getBoundingClientRect()]);
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "pointerleave",
      "keydown",
      "keyup",
      "wheel",
      "blur",
    ])
      worker.addEventListener(type, listen);
    port.postMessage(null);
    port.postMessage({ type: "unrelated" });
    canvas.rect.left = 10;
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointerdown",
      "pointercancel",
      "pointerleave",
    ]) {
      fire(canvas, type, {
        pointerId: 7,
        pointerType: "pen",
        clientX: 22,
        clientY: 3,
        buttons: 1,
        pressure: 0.75,
      });
      expect(received.at(-1)).toEqual([
        expect.objectContaining({
          type,
          pointerId: 7,
          pointerType: "pen",
          clientX: 22,
          pressure: 0.75,
        }),
        canvas.rect,
      ]);
    }
    fire(canvas, "keydown", { key: "x" });
    expect(received).toHaveLength(6);
    for (const type of ["keydown", "keyup"]) {
      fire(keyboard, type, {
        key: "X",
        code: "KeyX",
        ctrlKey: true,
        shiftKey: true,
        repeat: false,
      });
      expect(received.at(-1)).toEqual([
        expect.objectContaining({
          type,
          key: "X",
          code: "KeyX",
          ctrlKey: true,
          shiftKey: true,
          repeat: false,
        }),
        canvas.rect,
      ]);
    }
    fire(keyboard, "blur", {});
    expect(received.at(-1)).toEqual([
      expect.objectContaining({ type: "blur" }),
      canvas.rect,
    ]);
    const wheel = fire(canvas, "wheel", {
      deltaMode: 1,
      deltaX: 2,
      deltaY: -3,
    });
    expect(wheel.defaultPrevented).toBe(true);
    expect(received.at(-1)).toEqual([
      expect.objectContaining({
        type: "wheel",
        deltaMode: 1,
        deltaX: 2,
        deltaY: -3,
      }),
      canvas.rect,
    ]);
    canvas.rect.width = 20;
    expect(worker.getBoundingClientRect().width).toBe(4);
    host.syncBounds();
    expect(worker.getBoundingClientRect().width).toBe(20);
    worker.removeEventListener("pointerdown", listen);
    fire(canvas, "pointerdown", { pointerId: 10 });
    fire(canvas, "pointerdown", { pointerId: 11 });
    canvas.captured.delete(11);
    fire(canvas, "lostpointercapture", { pointerId: 11 });
    fire(canvas, "pointerdown", { pointerId: 12 });
    canvas.captured.delete(12);
    expect(received).toHaveLength(10);
    host.dispose();
    host.dispose();
    expect(canvas.captured.has(10)).toBe(false);
    canvas.rect.width = 42;
    host.syncBounds();
    fire(keyboard, "keydown", { key: "x" });
    expect(worker.getBoundingClientRect().width).toBe(20);
    expect(received).toHaveLength(10);
    worker.dispose();
  });
  it("routes secondary-button menus with independently controlled host defaults", () => {
    const canvas = new Canvas(),
      port = new Port(),
      worker = new WorkerCanvasInput(port);
    const menus: number[][] = [];
    worker.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      menus.push([
        event.button,
        event.buttons,
        event.clientX,
        event.clientY,
        Number(event.ctrlKey),
      ]);
    });
    for (const suppress of [false, true]) {
      const host = forwardCanvasInput(canvas, port, {
        preventDefault: suppress ? ["contextmenu"] : [],
      });
      const menu = () =>
        fire(canvas, "contextmenu", {
          button: 2,
          buttons: 2,
          clientX: 16,
          clientY: 23,
          ctrlKey: true,
        });
      expect(menu().defaultPrevented).toBe(suppress);
      expect(menus.pop()).toEqual([2, 2, 16, 23, 1]);
      host.dispose();
      expect(menu().defaultPrevented).toBe(false);
      expect(menus).toHaveLength(0);
    }
    worker.dispose();
  });
  it("allows a port without start, ordinary focused-canvas keys and independent teardown", () => {
    const events = new EventTarget(),
      canvas = new Canvas();
    const worker = new WorkerCanvasInput(events);
    const host = forwardCanvasInput(canvas, {
      postMessage(data) {
        events.dispatchEvent(new MessageEvent("message", { data }));
      },
    });
    const keys: string[] = [];
    worker.addEventListener("keydown", (event: Event) =>
      keys.push((event as Event & { key: string }).key),
    );
    fire(canvas, "keydown", { key: "a" });
    fire(canvas, "pointerdown", { pointerId: 2 });
    expect(canvas.captured.size).toBe(0);
    worker.dispose();
    fire(canvas, "keydown", { key: "b" });
    expect(keys).toEqual(["a"]);
    host.dispose();
  });
});

it("mirrors control styles to the browser and preserves application changes across teardown", () => {
  const canvas = Object.assign(new Canvas(), {
    style: { touchAction: "pan-y" },
  });
  const port = new Port();
  const bridge = forwardCanvasInput(canvas, port);
  const source = new WorkerCanvasInput(port);
  bridge.syncBounds();
  expect(source.clientWidth).toBe(canvas.rect.width);
  expect(source.clientHeight).toBe(canvas.rect.height);
  expect(source.ownerDocument).toBe(source);
  expect(source.style.touchAction).toBe("");
  source.style.touchAction = "none";
  source.style.touchAction = "none";
  expect(canvas.style.touchAction).toBe("none");
  source.style.touchAction = "pinch-zoom";
  expect(canvas.style.touchAction).toBe("pinch-zoom");
  canvas.style.touchAction = "manipulation";
  source.style.touchAction = "pan-x";
  source.style.touchAction = "";
  expect(canvas.style.touchAction).toBe("manipulation");
  source.style.touchAction = "none";
  canvas.style.touchAction = "pan-y";
  source.dispose();
  expect(canvas.style.touchAction).toBe("pan-y");
  source.style.touchAction = "pan-x";
  expect(canvas.style.touchAction).toBe("pan-y");
  const next = new WorkerCanvasInput(port);
  next.style.touchAction = "none";
  bridge.dispose();
  expect(canvas.style.touchAction).toBe("pan-y");
  next.dispose();
  const readOnlyPort = new EventTarget();
  const local = new WorkerCanvasInput(readOnlyPort);
  local.style.touchAction = "none";
  expect(local.style.touchAction).toBe("none");
  local.dispose();
  const noStyle = forwardCanvasInput(new Canvas(), port);
  port.postMessage({ protocol: "fourjs/canvas-style", touchAction: "none" });
  port.postMessage({ protocol: "fourjs/canvas-style", touchAction: 123 });
  noStyle.dispose();
});

describe("worker canvas input ignores packets forwardCanvasInput does not write", () => {
  const good = { left: 1, top: 2, width: 3, height: 4 };
  function receiver() {
    const port = new Port();
    const input = new WorkerCanvasInput(port);
    port.postMessage({ protocol: "fourjs/canvas-input", bounds: good });
    const seen: Event[] = [];
    for (const type of ["pointerdown", "message", "error", "toString"])
      input.addEventListener(type, (event: Event) => seen.push(event));
    return { port, input, seen };
  }

  it.each([
    ["no bounds", { type: "pointerdown" }],
    ["null bounds", { bounds: null, type: "pointerdown" }],
    ["bounds that are a string", { bounds: "0,0,1,1", type: "pointerdown" }],
    [
      "a bound that is not a finite number",
      { bounds: { ...good, width: Number.NaN }, type: "pointerdown" },
    ],
    [
      "a bound that is missing",
      { bounds: { left: 0, top: 0, width: 1 }, type: "pointerdown" },
    ],
  ])("drops a packet with %s and keeps its last bounds", (_label, packet) => {
    const { port, input, seen } = receiver();
    expect(() =>
      port.postMessage({ protocol: "fourjs/canvas-input", ...packet }),
    ).not.toThrow();
    expect(seen).toEqual([]);
    expect(input.getBoundingClientRect()).toEqual(good);
    expect(input.clientWidth).toBe(3);
  });

  it("dispatches only the listed event types", () => {
    const { port, seen } = receiver();
    for (const type of ["message", "error", "toString", 7, { a: 1 }])
      port.postMessage({ protocol: "fourjs/canvas-input", bounds: good, type });
    expect(seen).toEqual([]);
  });

  it("copies only listed fields that hold primitives", () => {
    const { port, input, seen } = receiver();
    port.postMessage({
      protocol: "fourjs/canvas-input",
      bounds: { ...good, extra: 9 },
      type: "pointerdown",
      fields: {
        clientX: 5,
        pointerId: { valueOf: 1 },
        key: ["a"],
        type: "error",
        target: "spoofed",
        cancelBubble: true,
        polluted: 1,
      },
    });
    expect(seen).toHaveLength(1);
    const event = seen[0] as Event & Record<string, unknown>;
    expect(event.type).toBe("pointerdown");
    expect(event.clientX).toBe(5);
    expect(event.pointerId).toBeUndefined();
    expect(event.key).toBeUndefined();
    expect(event.polluted).toBeUndefined();
    expect(event.cancelBubble).toBe(false);
    expect(input.getBoundingClientRect()).toEqual(good);
  });

  it("dispatches a listed event whose fields are missing or not a record", () => {
    const { port, seen } = receiver();
    for (const fields of [undefined, null, 3, "x"])
      port.postMessage({
        protocol: "fourjs/canvas-input",
        bounds: good,
        type: "pointerdown",
        fields,
      });
    expect(seen).toHaveLength(4);
  });
});
