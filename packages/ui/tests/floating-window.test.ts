import {
  SceneKeyEvent,
  ScenePointerEvent,
  buildPropagationPath,
  dispatchKeyEvent,
  dispatchPointerEvent,
  type ScenePointerEventType,
} from "@fourjs/input";
import type { Node } from "@fourjs/scene";
import { expect, it, vi } from "vitest";
import { Button } from "../src/button.js";
import {
  FloatingWindow,
  WindowStack,
  topMostZIndex,
  type WindowGrip,
} from "../src/floating-window.js";
import { Panel } from "../src/panel.js";
import { collectPickables, focusedWidget } from "../src/widget.js";

function pointer(
  target: Node,
  type: ScenePointerEventType,
  ndcX = 0,
  ndcY = 0,
  pointerId = 1,
  button?: number,
) {
  const event = new ScenePointerEvent({
    target,
    type,
    ndcX,
    ndcY,
    pointerId,
    button,
  });
  dispatchPointerEvent(event, buildPropagationPath(target));
}

function key(target: Node, name: string, shift = false, ctrl = false) {
  const event = new SceneKeyEvent({
    type: "keydown",
    target,
    key: name,
    code: name,
    modifiers: { shift, ctrl },
  });
  dispatchKeyEvent(event, buildPropagationPath(target));
  return event.defaultPrevented;
}

function capture() {
  return {
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  };
}

it("lays out native chrome and content under an absolute panel", () => {
  const host = new Panel({ width: 800, height: 600, padding: 4 });
  const frame = new FloatingWindow({ title: "Diagram" });
  const child = new Button();
  frame.content.add(child);
  host.add(frame);
  host.layout();
  expect(frame.role).toBe("dialog");
  expect(frame.header.label).toBe("Diagram");
  expect(frame.closeCross).toBe("×");
  expect(frame.closeButton.label).toBe("Close");
  expect([frame.layoutLeft, frame.layoutTop]).toEqual([104, 104]);
  expect(frame.header.measuredWidth).toBe(266);
  expect(frame.closeButton.layoutLeft).toBe(271);
  expect(frame.content.layoutTop).toBe(29);
  expect(frame.content.measuredHeight).toBe(166);
  expect(frame.grips.size).toBe(8);
  expect(frame.grips.get("top")?.measuredWidth).toBe(290);
  expect(frame.grips.get("left")?.measuredHeight).toBe(190);
  expect(frame.grips.get("bottom-right")?.layoutTop).toBe(195);
  expect(collectPickables(host)).toContain(child.hitArea);
  frame.moveTo(6, 8);
  expect(frame.layoutTop).toBe(12);
  host.layout();
  expect([frame.layoutLeft, frame.layoutTop]).toEqual([10, 12]);
  pointer(frame.header, "pointerdown");
  pointer(frame.header, "pointermove", 0.25, -0.5);
  pointer(frame.header, "pointerup");
  expect([frame.x, frame.y]).toEqual([106, 158]);
});

it("raises on presses including content and respects custom order", () => {
  const stack = new WindowStack();
  const first = new FloatingWindow({ stack });
  const second = new FloatingWindow({ stack });
  const fixed = new FloatingWindow({ stack, customStacking: true, zIndex: 9 });
  expect(first.zIndex).toBe(1);
  expect(second.zIndex).toBe(2);
  expect(fixed.zIndex).toBe(9);
  pointer(first.content, "pointerdown");
  expect(first.zIndex).toBe(10);
  expect(first.position.z).toBeGreaterThan(fixed.position.z);
  pointer(fixed.content, "pointerdown");
  expect(fixed.zIndex).toBe(9);
  fixed.zIndex = 12;
  second.bringToFront();
  expect(second.zIndex).toBe(13);
  expect(topMostZIndex(stack)).toBe(14);
  expect(topMostZIndex()).toBeLessThan(topMostZIndex());
  const manual = new FloatingWindow({ customStacking: true, closed: true });
  manual.open();
  expect(manual.zIndex).toBe(1);
});

it("captures one pointer and rolls back cancelled moves", () => {
  const input = capture();
  const frame = new FloatingWindow({
    pointerInput: input,
    viewport: { width: 400, height: 200 },
    x: 40,
    y: 80,
  });
  frame.layout();
  const changes: (WindowGrip | "move" | null)[] = [];
  frame.skin = { onContentChange: () => changes.push(frame.gesture) };
  const h = frame.header;
  pointer(h, "pointerdown", 0, 0, 1, 2);
  expect(frame.gesture).toBeNull();
  pointer(h, "pointerdown", 0, 0, 1, 0);
  expect(input.setPointerCapture).toHaveBeenCalledWith(h, 1);
  expect(frame.gesture).toBe("move");
  pointer(h, "pointerdown", 0, 0, 2);
  pointer(h, "pointermove", 1, 1, 2);
  pointer(h, "pointerup", 1, 1, 2);
  expect([frame.x, frame.y]).toEqual([40, 80]);
  expect(input.releasePointerCapture).not.toHaveBeenCalled();
  pointer(h, "pointermove", 0.5, 0.25);
  expect([frame.x, frame.y]).toEqual([140, 55]);
  pointer(h, "pointercancel");
  expect([frame.x, frame.y]).toEqual([40, 80]);
  expect(frame.gesture).toBeNull();
  expect(h.pressed).toBe(false);
  expect(changes).toContain("move");
  expect(changes.at(-1)).toBeNull();
  expect(input.releasePointerCapture).toHaveBeenCalledWith(1);
  pointer(h, "pointerup");
  pointer(h, "pointermove");
  expect(input.releasePointerCapture).toHaveBeenCalledOnce();
});

const sizes: [WindowGrip, number, number, number, number][] = [
  ["left", 110, 100, 290, 200],
  ["right", 100, 100, 310, 200],
  ["top", 100, 120, 300, 180],
  ["bottom", 100, 100, 300, 220],
  ["top-left", 110, 120, 290, 180],
  ["top-right", 100, 120, 310, 180],
  ["bottom-left", 110, 100, 290, 220],
  ["bottom-right", 100, 100, 310, 220],
];

it.each(sizes)(
  "resizes %s while anchoring the opposite edges",
  (edge, x, y, w, h) => {
    const frame = new FloatingWindow({
      viewport: { width: 200, height: 400 },
    });
    frame.layout();
    const grip = frame.grips.get(edge)!;
    pointer(grip, "pointerdown");
    expect(frame.gesture).toBe(edge);
    pointer(grip, "pointermove", 0.1, -0.1);
    expect([frame.x, frame.y]).toEqual([x, y]);
    expect([frame.width, frame.height]).toEqual([w, h]);
    pointer(grip, "pointerup");
    expect(frame.gesture).toBeNull();
  },
);

it("ends uncaptured drags on leave for a standalone window", () => {
  const frame = new FloatingWindow();
  frame.layout();
  pointer(frame.header, "pointerdown");
  pointer(frame.header, "pointermove", -0.5, 0.5);
  pointer(frame.header, "pointerleave");
  expect(frame.gesture).toBeNull();
  expect([frame.x, frame.y]).toEqual([25, 50]);
});

it("applies bounds before adjusting the top-left position", () => {
  const frame = new FloatingWindow({
    minWidth: 80,
    minHeight: 50,
    maxWidth: 320,
    maxHeight: 250,
    viewport: { width: 800, height: 600 },
  });
  frame.layout();
  const grip = frame.grips.get("top-left")!;
  pointer(grip, "pointerdown");
  pointer(grip, "pointermove", 1, -1);
  expect([frame.width, frame.height]).toEqual([80, 50]);
  expect([frame.x, frame.y]).toEqual([320, 250]);
  pointer(grip, "pointermove", -1, 1);
  expect([frame.width, frame.height]).toEqual([320, 250]);
  expect([frame.x, frame.y]).toEqual([80, 50]);
  pointer(grip, "pointercancel");
  expect([frame.width, frame.height]).toEqual([300, 200]);
  expect([frame.x, frame.y]).toEqual([100, 100]);
});

it("moves and resizes by keyboard without claiming child arrows", () => {
  const frame = new FloatingWindow({ offset: [0, 1] });
  frame.layout();
  const h = frame.header;
  expect(key(h, "ArrowLeft")).toBe(true);
  expect(key(h, "ArrowUp")).toBe(true);
  expect([frame.x, frame.y]).toEqual([-1, 0]);
  expect(key(h, "ArrowDown", true)).toBe(true);
  expect(key(h, "ArrowRight", true)).toBe(true);
  expect([frame.width, frame.height]).toEqual([301, 201]);
  expect(key(h, "Tab")).toBe(false);
  expect(key(h, "Escape", false, true)).toBe(false);
  expect(key(frame.content, "ArrowLeft")).toBe(false);
  const stop = h.on("keydown", (e) => e.preventDefault());
  key(h, "ArrowUp");
  stop();
  expect(frame.y).toBe(0);
  expect(key(frame, "Escape")).toBe(true);
  expect(frame.closed).toBe(true);
  expect(key(h, "ArrowUp")).toBe(false);
});

it("honours movement, resize and close affordance options", () => {
  const frame = new FloatingWindow({
    disableMove: true,
    disableResize: true,
    closeCross: null,
    width: null,
    height: null,
  });
  frame.layout();
  expect(frame.header.measuredWidth).toBe(300);
  expect(frame.header.visible).toBe(false);
  expect(frame.content.layoutTop).toBe(0);
  expect(frame.grips.size).toBe(0);
  expect(frame.closeButton.activate()).toBe(false);
  pointer(frame.header, "pointerdown");
  expect(frame.gesture).toBeNull();
  expect(key(frame.header, "ArrowLeft")).toBe(false);
  expect(key(frame.header, "ArrowUp", true)).toBe(false);
  frame.moveTo(8, 4);
  frame.resizeTo(40, 50);
  expect([frame.x, frame.y]).toEqual([100, 100]);
  expect([frame.width, frame.height]).toEqual([300, 200]);
  frame.disabled = true;
  pointer(frame.header, "pointerdown");
  expect(frame.gesture).toBeNull();
  frame.enabled = false;
  frame.close();
  frame.open();
  expect(frame.header.focused).toBe(false);
});

it("hides once, restores focus on open and retains caller content", () => {
  const title = new Panel();
  const cross = new Panel();
  const child = new Button();
  const frame = new FloatingWindow({ title, closeCross: cross });
  frame.content.add(child);
  expect(title.parent).toBe(frame.header);
  expect(cross.parent).toBe(frame.closeButton);
  const closed: boolean[] = [];
  frame.on("uiwindowclose", ({ widget }) => closed.push(widget.closed));
  frame.open();
  child.focus();
  frame.closeButton.activate();
  frame.close();
  expect(closed).toEqual([true]);
  expect(focusedWidget(frame)).toBeNull();
  expect(collectPickables(frame)).toHaveLength(0);
  frame.open();
  expect(frame.header.focused).toBe(true);
  frame.disabled = true;
  frame.closeButton.activate();
  expect(frame.closed).toBe(false);
  frame.dispose();
  frame.dispose();
  frame.open();
  frame.close();
  expect(frame.closed).toBe(true);
  expect(closed).toEqual([true]);
  expect([title, cross, child].some((node) => node.disposed)).toBe(false);
  expect(frame.closeButton.disposed).toBe(true);
});

it("releases capture on disable, close, detach and disposal", () => {
  const input = capture();
  const frame = new FloatingWindow({ pointerInput: input });
  const parent = new Panel();
  parent.add(frame);
  parent.layout();
  const h = frame.header;
  pointer(h, "pointerdown");
  frame.disabled = true;
  pointer(h, "pointermove", 0.5);
  expect(frame.gesture).toBeNull();
  frame.disabled = false;
  pointer(h, "pointerdown");
  frame.enabled = false;
  pointer(h, "pointermove", 0.5);
  expect(frame.gesture).toBeNull();
  frame.enabled = true;
  pointer(h, "pointerdown");
  frame.close();
  frame.open();
  pointer(h, "pointerdown");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  try {
    parent.remove(frame);
    expect(focusedWidget(parent)).toBeNull();
  } finally {
    warn.mockRestore();
  }
  pointer(h, "pointerdown");
  frame.dispose();
  expect(input.releasePointerCapture).toHaveBeenCalledTimes(5);
  const z = frame.zIndex;
  frame.bringToFront();
  expect(frame.zIndex).toBe(z);
  frame.moveTo(0, 0);
  frame.resizeTo(100, 100);
  expect([frame.x, frame.width]).toEqual([100, 300]);
});

it("rejects invalid layers, inconsistent bounds and nonfinite updates", () => {
  const frame = new FloatingWindow();
  expect(() => new FloatingWindow({ minWidth: -1 })).toThrow(RangeError);
  expect(() => new FloatingWindow({ maxWidth: 1 })).toThrow(RangeError);
  expect(() => new FloatingWindow({ maxHeight: 1 })).toThrow(RangeError);
  expect(() => frame.moveTo(1, NaN)).toThrow(RangeError);
  expect(() => frame.resizeTo(2, Infinity)).toThrow(RangeError);
  expect(() => {
    frame.zIndex = 0.5;
  }).toThrow(RangeError);
  expect([frame.x, frame.width]).toEqual([100, 300]);
});

it("drags a custom title and retains the absolute anchor after layout", () => {
  const title = new Panel();
  const input = capture();
  const host = new Panel({ width: 800, height: 600 });
  const frame = new FloatingWindow({
    title,
    pointerInput: input,
    anchor: [0.5, 0.5],
    pivot: [0.5, 0.5],
    headerColor: "red",
  });
  host.add(frame);
  host.layout();
  expect(frame.headerColor).toBe("red");
  pointer(title, "pointerdown");
  expect(input.setPointerCapture).toHaveBeenCalledWith(frame.header, 1);
  pointer(frame.header, "pointermove", 0.5);
  pointer(frame.header, "pointerup");
  expect(frame.layoutLeft).toBe(550);
  host.layout();
  expect(frame.layoutLeft).toBe(550);
});

it("uses a stable input size for a standalone resize gesture", () => {
  const frame = new FloatingWindow();
  frame.layout();
  expect(frame.closeButton.visible).toBe(false);
  const grip = frame.grips.get("right")!;
  pointer(grip, "pointerdown");
  pointer(grip, "pointermove", 0.5);
  pointer(grip, "pointermove", 0.5);
  expect(frame.width).toBe(375);
  pointer(grip, "pointerup");
});
