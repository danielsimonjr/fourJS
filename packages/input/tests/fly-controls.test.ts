import { expect, it } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import { FlyControls } from "../src/index.js";
type TestEvent = {
  code: string;
  altKey: boolean;
  clientX: number;
  clientY: number;
  button: number;
  pointerId: number;
  defaultPrevented: boolean;
  preventDefault(): void;
};
class Surface {
  listeners = new Map<string, Set<(event: TestEvent) => void>>();
  addEventListener(type: string, listener: (event: TestEvent) => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: (event: TestEvent) => void) {
    this.listeners.get(type)?.delete(listener);
  }
  style = { touchAction: "pan-x" };
  width = 100;
  getBoundingClientRect() {
    return { left: 10, top: 0, width: this.width, height: 100 };
  }
  send(type: string, fields: Record<string, number | string | boolean> = {}) {
    const e: TestEvent = {
      code: "",
      altKey: false,
      clientX: 0,
      clientY: 0,
      button: 0,
      pointerId: 0,
      ...fields,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    for (const listener of this.listeners.get(type) ?? []) listener(e);
    return e;
  }
}
it("moves along rolled local axes, with opposing keys cancelling", () => {
  const camera = new PerspectiveCamera(),
    controls = new FlyControls(camera);
  controls.rollSpeed = 1;
  controls.key("KeyQ", true);
  controls.update(1);
  controls.key("KeyQ", false);
  controls.key("KeyF", true);
  controls.update(1);
  expect(camera.position.x).toBeCloseTo(1);
  expect(camera.position.y).toBeCloseTo(0);
  controls.key("KeyR", true);
  controls.update(1);
  expect(camera.position.x).toBeCloseTo(1);
  controls.disconnect();
  controls.autoForward = true;
  controls.update(1);
  expect(camera.position.z).toBeCloseTo(-1);
  controls.key("KeyS", true);
  controls.update(1);
  expect(camera.position.z).toBeCloseTo(0);
});
it("clears captured inputs on cancellation, focus loss, reconnect and disposal", () => {
  const c = new PerspectiveCamera(),
    f = new FlyControls(c),
    s = new Surface(),
    keys = new Surface();
  f.connect(s, keys);
  expect(s.style.touchAction).toBe("none");
  keys.send("keydown", { code: "KeyW", altKey: true });
  f.update(1);
  expect(c.position.z).toBe(0);
  keys.send("keydown", { code: "KeyW" });
  f.update(1);
  expect(c.position.z).toBe(-1);
  keys.send("keyup", { code: "KeyW" });
  keys.send("keydown", { code: "KeyD" });
  keys.send("blur");
  f.update(1);
  expect(c.position.x).toBe(0);
  const pointer = { button: 0, pointerId: 3, clientX: 90, clientY: 25 };
  s.send("pointerdown", pointer);
  f.update(1);
  expect(c.position.z).toBe(-2);
  s.send("pointercancel", pointer);
  f.update(1);
  expect(c.position.z).toBe(-2);
  s.send("pointerdown", { ...pointer, button: 2 });
  s.send("pointerup", { ...pointer, button: 2 });
  f.dragToLook = true;
  s.send("pointermove", pointer);
  f.update(1);
  expect(c.transform.rotation.w).toBe(1);
  s.send("pointerdown", pointer);
  s.width = 0;
  s.send("pointermove", pointer);
  f.update(1);
  expect(c.transform.rotation.w).toBe(1);
  s.width = 100;
  s.send("pointermove", pointer);
  f.update(1);
  expect(c.transform.rotation.w).toBeLessThan(1);
  s.send("pointerup", pointer);
  const q = c.transform.rotation.toArray();
  f.update(1);
  expect(c.transform.rotation.toArray()).toEqual(q);
  expect(s.send("contextmenu").defaultPrevented).toBe(true);
  f.enabled = false;
  expect(s.send("contextmenu").defaultPrevented).toBe(false);
  s.send("pointerdown", pointer);
  f.key("KeyW", true);
  f.update(1);
  const replacement = new Surface();
  f.connect(replacement, keys);
  expect(s.style.touchAction).toBe("pan-x");
  f.dispose();
  f.dispose();
  expect(replacement.style.touchAction).toBe("pan-x");
});
