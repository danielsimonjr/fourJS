import { Group } from "@fourjs/scene";
import { it, expect } from "vitest";
import {
  ScenePointerEvent,
  dispatchPointerEvent,
  bindGestures,
  bindGamepadConnections,
  type GamepadConnectionSource,
  routeDoubleClick,
  routeGamepad,
  routeWheel,
  type ScenePointerEventType,
} from "../src/index.js";

it("routes wheel deltas and native double clicks through capture and bubble", () => {
  const root = new Group(),
    child = new Group();
  root.add(child);
  const seen: string[] = [];
  root.on("capture:wheel", () => seen.push("capture"));
  child.on("wheel", (e) => seen.push(String(e.sample.deltaY)));
  root.on("wheel", () => seen.push("bubble"));
  routeWheel(child, { deltaX: 0, deltaY: -2, deltaMode: 1 });
  root.on("capture:dblclick", (e) => {
    seen.push(String(e.sample.button));
    e.stopPropagation();
  });
  child.on("dblclick", () => seen.push("unexpected"));
  routeDoubleClick(child, { button: 2 });
  expect(seen).toEqual(["capture", "-2", "bubble", "2"]);
});

it("snapshots host gamepads before dispatch", () => {
  const target = new Group();
  const pad = { index: 3, axes: [0.5], buttons: [{ value: 0.75 }] };
  let copy: unknown;
  target.on("gamepad", (e) => {
    copy = e.sample;
  });
  routeGamepad(target, pad);
  pad.axes[0] = 0;
  pad.buttons[0].value = 0;
  expect(copy).toEqual({ index: 3, axes: [0.5], buttons: [0.75] });
});

it("projects two pointers into viewport units and releases on cancel and detach", () => {
  const target = new Group();
  const send = (
    type: ScenePointerEventType,
    pointerId: number,
    ndcX: number,
    ndcY: number,
  ) =>
    dispatchPointerEvent(
      new ScenePointerEvent({ type, pointerId, ndcX, ndcY, target }),
      [target],
    );
  expect(() => bindGestures(target, 0)).toThrow(RangeError);
  const detach = bindGestures(target, 2);
  const seen: number[] = [];
  target.on("pinch", (e) => seen.push(e.sample.scale));
  target.on("rotate", (e) => seen.push(e.sample.radians));
  send("pointerdown", 1, 0, 0);
  send("pointermove", 1, 0, 0);
  send("pointerdown", 2, 0, 0);
  send("pointermove", 2, 0.25, 0);
  send("pointermove", 2, 0, 1);
  send("pointercancel", 1, 0, 0);
  send("pointermove", 2, 0.25, 0);
  send("pointerup", 2, 0.25, 0);
  detach();
  send("pointerdown", 1, 0, 0);
  send("pointerdown", 2, 0.25, 0);
  send("pointermove", 2, 0, 1);
  expect(seen).toEqual([2, Math.PI / 2]);
});

it("routes connection changes to current focus and releases both host listeners", () => {
  type Listener = Parameters<GamepadConnectionSource["addEventListener"]>[1];
  const listeners = new Map<string, Listener>();
  const root = new Group(),
    child = new Group();
  root.add(child);
  let focus: Group | null = null;
  const off = bindGamepadConnections(
    {
      addEventListener(type, listener) {
        listeners.set(type, listener);
      },
      removeEventListener(type, listener) {
        if (listeners.get(type) === listener) listeners.delete(type);
      },
    },
    () => focus,
  );
  const log: unknown[] = [];
  root.on("capture:gamepadconnection", () => log.push("capture"));
  child.on("gamepadconnection", (e) => log.push(e.sample));
  root.on("gamepadconnection", (e) =>
    log.push(e.target === root ? "root" : "bubble"),
  );
  const gamepad = { index: 0, id: "one" };
  listeners.get("gamepadconnected")!({ gamepad });
  expect(log).toEqual([]);
  focus = child;
  listeners.get("gamepadconnected")!({ gamepad });
  listeners.get("gamepaddisconnected")!({ gamepad });
  gamepad.id = "two";
  focus = root;
  listeners.get("gamepadconnected")!({ gamepad });
  expect(log).toEqual([
    "capture",
    { index: 0, id: "one", connected: true },
    "bubble",
    "capture",
    { index: 0, id: "one", connected: false },
    "bubble",
    "capture",
    "root",
  ]);
  off();
  off();
  expect(listeners.size).toBe(0);
});
