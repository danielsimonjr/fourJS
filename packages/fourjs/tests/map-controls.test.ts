import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";
import { MapControls } from "../src/map-controls.js";
class Surface extends EventTarget {
  style = { touchAction: "manipulation" };
  readonly ownerDocument = new EventTarget();
  width = 300;
  height = 200;
  getBoundingClientRect() {
    return { left: 20, top: 30, width: this.width, height: this.height };
  }
  pointer(
    type: string,
    x: number,
    y: number,
    button = 0,
    id = 1,
    touch = false,
    shift = false,
  ) {
    this.dispatchEvent(
      Object.assign(new Event(type), {
        clientX: x,
        clientY: y,
        button,
        pointerId: id,
        pointerType: touch ? "touch" : "mouse",
        shiftKey: shift,
        ctrlKey: false,
        metaKey: false,
      }),
    );
  }
  wheel(deltaY: number, deltaMode = 0, ctrlKey = false) {
    this.dispatchEvent(
      Object.assign(new Event("wheel"), { deltaY, deltaMode, ctrlKey }),
    );
  }
}
it.each([false, true])(
  "pans a ground anchor, orbits with modifiers, dollies and releases its surface (orthographic=%s)",
  (orthographic) => {
    const s = new Surface(),
      c = orthographic ? new OrthographicCamera() : new PerspectiveCamera();
    c.position.set(0, 5, 5);
    const controller = new MapControls(c, undefined, s),
      radius = controller.rig.distance;
    expect(s.style.touchAction).toBe("none");
    s.dispatchEvent(new Event("contextmenu"));
    s.pointer("pointerdown", 120, 120);
    s.pointer("pointermove", 140, 145);
    expect(controller.target.y).toBe(0);
    expect(controller.target.x).toBeLessThan(0);
    const last = controller.target.clone();
    s.pointer("pointermove", 140, 145);
    expect(controller.target.distanceTo(last)).toBeLessThan(1e-10);
    s.wheel(100);
    expect(controller.rig.distance).toBe(radius);
    s.pointer("pointercancel", 140, 145);
    s.pointer("pointerdown", 140, 145, 0, 1, false, true);
    s.pointer("pointermove", 155, 150);
    expect(controller.rig.yaw).toBeLessThan(0);
    s.pointer("pointerup", 155, 150);
    s.pointer("pointerdown", 155, 150, 1);
    s.pointer("pointermove", 155, 155);
    s.pointer("pointerup", 155, 155);
    s.wheel(-2, 1);
    s.wheel(-1, 2, true);
    const initialZoom = orthographic ? c.zoom : 1 / controller.rig.distance;
    s.ownerDocument.dispatchEvent(
      Object.assign(new Event("keydown"), { key: "Control" }),
    );
    s.wheel(-100, 0, true);
    expect(
      (orthographic ? c.zoom : 1 / controller.rig.distance) / initialZoom,
    ).toBeCloseTo(1 / 0.95);
    s.ownerDocument.dispatchEvent(
      Object.assign(new Event("keyup"), { key: "Control" }),
    );
    expect(
      orthographic ? c.zoom : radius / controller.rig.distance,
    ).toBeGreaterThan(1);
    controller.screenSpacePanning = true;
    s.pointer("pointerdown", 120, 120);
    s.pointer("pointermove", 120, 130);
    s.pointer("pointerup", 120, 130);
    expect(controller.target.y).toBeGreaterThan(0);
    controller.enabled = false;
    const fixed = controller.target.clone();
    s.pointer("pointerdown", 100, 100);
    s.pointer("pointermove", 110, 110);
    s.wheel(1);
    expect(controller.target.toArray()).toEqual(fixed.toArray());
    controller.dispose();
    controller.disconnect();
    expect(s.style.touchAction).toBe("manipulation");
  },
);
it("resumes one-finger ground pan after two-finger dolly and rotation and ignores a stationary pinch", () => {
  const c = new PerspectiveCamera(),
    s = new Surface();
  c.position.set(4, 7, 10);
  const n = new MapControls(c, undefined, s);
  s.pointer("pointerdown", 100, 100, 0, 1, true);
  s.pointer("pointermove", 110, 108, 0, 1, true);
  expect(n.target.y).toBeCloseTo(0, 12);
  const distance = n.rig.distance;
  s.pointer("pointerdown", 110, 108, 0, 2, true);
  s.pointer("pointermove", 150, 125, 0, 2, true);
  expect(n.rig.distance).toBe(distance);
  s.pointer("pointermove", 175, 140, 0, 2, true);
  expect(n.rig.distance).toBeLessThan(distance);
  expect(n.rig.yaw).not.toBe(0);
  s.pointer("pointerdown", 200, 150, 0, 3, true);
  s.pointer("pointermove", 210, 150, 0, 3, true);
  s.pointer("pointerup", 210, 150, 0, 3, true);
  s.pointer("pointerup", 175, 140, 0, 2, true);
  const prev = n.target.clone();
  s.pointer("pointermove", 125, 125, 0, 1, true);
  expect(n.target.distanceTo(prev)).toBeGreaterThan(0);
});
it("keeps ground targets finite at the horizon, for empty viewports and when reconnected", () => {
  const c = new PerspectiveCamera(),
    s = new Surface(),
    n = new MapControls(c, new Vector3());
  c.position.set(0, 0, 1);
  n.connect(s);
  s.pointer("pointerdown", 170, 130, 5);
  s.pointer("pointerdown", 170, 130);
  s.pointer("pointermove", 190, 130);
  s.width = 0;
  s.pointer("pointermove", 200, 140);
  s.pointer("pointerup", 200, 140);
  s.pointer("pointerdown", 170, 130);
  n.connect(new Surface());
  expect(n.target.toArray()).toEqual([0, 0, 0]);
  expect(s.style.touchAction).toBe("manipulation");
});

it.each([true, false])(
  "keeps the enabled half of a two-finger dolly-orbit gesture (zoom=%s)",
  (zoom) => {
    const camera = new PerspectiveCamera();
    camera.position.set(0, 5, 6);
    const screen = new Surface(),
      controls = new MapControls(camera, undefined, screen);
    controls.enablePan = false;
    controls.enableZoom = zoom;
    controls.enableRotate = !zoom;
    const radius = controls.rig.distance,
      yaw = controls.rig.yaw;
    screen.pointer("pointerdown", 80, 80, 0, 1, true);
    screen.pointer("pointermove", 90, 90, 0, 1, true);
    expect(controls.target.toArray()).toEqual([0, 0, 0]);
    screen.pointer("pointerdown", 160, 90, 0, 2, true);
    screen.pointer("pointermove", 185, 100, 0, 2, true);
    expect(controls.rig.distance !== radius).toBe(zoom);
    expect(controls.rig.yaw !== yaw).toBe(!zoom);
    expect(camera.position.length()).toBeCloseTo(controls.rig.distance);
  },
);
