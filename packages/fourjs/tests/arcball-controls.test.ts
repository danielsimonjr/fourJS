import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { ArcballControls } from "../src/arcball-controls.js";
class Surface extends EventTarget {
  style = { touchAction: "pan-y" };
  width = 300;
  getBoundingClientRect() {
    return { left: 10, top: 20, width: this.width, height: 200 };
  }
  pointer(type: string, x: number, y: number, time: number, button = 0) {
    const ev = Object.assign(new Event(type), {
      clientX: x,
      clientY: y,
      pointerId: 1,
      button,
    });
    Object.defineProperty(ev, "timeStamp", { value: time });
    this.dispatchEvent(ev);
  }
  wheel(deltaY: number, shiftKey = false, deltaX = 0) {
    this.dispatchEvent(
      Object.assign(new Event("wheel"), { deltaY, deltaX, shiftKey }),
    );
  }
}
it.each([false, true])(
  "picks the nearest surface on double tap and rotates around the new pivot (orthographic=%s)",
  (ortho) => {
    const camera = ortho
      ? new OrthographicCamera({ left: -6, right: 6, top: 4, bottom: -4 })
      : new PerspectiveCamera();
    camera.position.set(0, 0, 10);
    const viewport = new Surface(),
      near = new Group(),
      far = new Group();
    near.position.z = 3;
    const candidates = [far, near].map((node) => ({
      node,
      boundsMin: new Vector3(-2, -2, 0),
      boundsMax: new Vector3(2, 2, 0),
    }));
    const n = new ArcballControls(
      camera,
      () => candidates,
      undefined,
      viewport,
    );
    expect(viewport.style.touchAction).toBe("none");
    for (const t of [0, 110]) {
      viewport.pointer("pointerdown", 160, 120, t);
      viewport.pointer("pointerup", 160, 120, t + 20);
    }
    expect(n.rig.target.z).toBeCloseTo(3);
    expect(ortho ? camera.zoom : 10 / n.rig.distance).toBeCloseTo(1.1);
    const initial = camera.rotation.clone(),
      pivot = n.rig.target.clone();
    viewport.pointer("pointerdown", 160, 120, 300);
    viewport.pointer("pointermove", 180, 100, 310);
    expect(camera.rotation.angleTo(initial)).toBeGreaterThan(0.01);
    viewport.pointer("pointermove", 293, 59, 320);
    expect(camera.position.distanceTo(pivot)).toBeCloseTo(n.rig.distance);
    viewport.pointer("pointermove", 160, 120, 330);
    expect(camera.rotation.angleTo(initial)).toBeCloseTo(0);
    viewport.pointer("pointercancel", 160, 120, 340);
    viewport.wheel(-125);
    expect(ortho ? camera.zoom : 10 / n.rig.distance).toBeCloseTo(1.21);
    if (camera instanceof PerspectiveCamera) {
      const height = Math.tan(camera.fieldOfView / 2) * n.rig.distance;
      viewport.wheel(-125, true);
      viewport.wheel(0, true, 250);
      expect(Math.tan(camera.fieldOfView / 2) * n.rig.distance).toBeCloseTo(
        height,
      );
    } else {
      const before = camera.zoom;
      viewport.wheel(125, true);
      expect(camera.zoom).toBe(before);
    }
    expect(n.focusAt(-100, 20)).toBe(false);
    n.enableFocus = false;
    expect(n.focusAt(160, 120)).toBe(false);
    viewport.width = 0;
    viewport.pointer("pointerdown", 1, 1, 500);
    n.disconnect();
    expect(viewport.style.touchAction).toBe("pan-y");
    expect(n.focusAt(0, 0)).toBe(false);
  },
);
it("converts world hits into the parent frame and suppresses zoom and invalid clicks", () => {
  const parent = new Group(),
    camera = new PerspectiveCamera(),
    s = new Surface();
  parent.position.x = 3;
  parent.add(camera);
  camera.position.z = 5;
  const n = new ArcballControls(camera, () => [], new Vector3(3, 0, 0), s);
  n.enableZoom = false;
  n.focus(new Vector3(6, 2, 0));
  expect(n.rig.target.toArray()).toEqual([3, 2, 0]);
  expect(n.rig.distance).toBe(5);
  s.pointer("pointerdown", 10, 10, 5, 2);
  s.pointer("pointerdown", 40, 40, 10);
  s.pointer("pointerup", 40, 40, 350);
  s.pointer("pointerdown", 40, 40, 500);
  s.pointer("pointerup", 40, 40, 510);
  s.pointer("pointerdown", 190, 40, 520);
  s.pointer("pointerup", 190, 40, 530);
  n.enabled = false;
  s.pointer("pointerdown", 10, 10, 600);
  s.wheel(125);
  expect(n.rig.distance).toBe(5);
  n.connect(new Surface());
  n.dispose();
  n.dispose();
});
