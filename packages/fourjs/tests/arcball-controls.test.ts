import { ArcballGizmo } from "../src/arcball-gizmo.js";
import type { Mesh } from "@fourjs/render";
import type { UnlitMaterial } from "@fourjs/materials";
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

class Clock {
  time = 0;
  next = 0;
  pending = new Map<number, (time: number) => void>();
  now() {
    return this.time;
  }
  request(f: (time: number) => void) {
    const id = ++this.next;
    this.pending.set(id, f);
    return id;
  }
  cancel(id: number) {
    this.pending.delete(id);
  }
  step(t: number) {
    this.time = t;
    const calls = [...this.pending.values()];
    this.pending.clear();
    for (const f of calls) f(t);
  }
}
it.each([false, true])(
  "animates focus over 500ms and synchronizes visible rings with the view (orthographic=%s)",
  (ortho) => {
    const c = ortho ? new OrthographicCamera() : new PerspectiveCamera(),
      s = new Surface(),
      node = new Group(),
      clock = new Clock();
    c.position.z = 10;
    node.position.z = 2;
    const n = new ArcballControls(
      c,
      () => [
        {
          node,
          boundsMin: new Vector3(-2, -2, 0),
          boundsMax: new Vector3(2, 2, 0),
        },
      ],
      undefined,
      s,
      clock,
    );
    const rings = new ArcballGizmo(n),
      parent = new Group();
    parent.add(rings);
    expect(rings.children).toHaveLength(3);
    expect(n.focusAt(160, 120)).toBe(true);
    clock.step(0);
    clock.step(250);
    rings.update();
    expect(rings.position.z).toBeCloseTo(1.75);
    expect(ortho ? c.zoom : 10 / n.rig.distance).toBeCloseTo(1 + 0.1 * 0.875);
    clock.step(500);
    rings.update();
    expect(rings.position.z).toBeCloseTo(2);
    expect(clock.pending.size).toBe(0);
    expect(n.focusAt(160, 120)).toBe(true);
    s.wheel(-10);
    expect(clock.pending.size).toBe(0);
    s.pointer("pointerdown", 160, 120, 600);
    rings.update();
    expect(
      rings.children.map((r) => (r as Mesh<UnlitMaterial>).material.color[3]),
    ).toEqual([1, 1, 1]);
    s.pointer("pointercancel", 160, 120, 620);
    rings.update();
    expect(
      rings.children.map((r) => (r as Mesh<UnlitMaterial>).material.color[3]),
    ).toEqual([0.6, 0.6, 0.6]);
    expect(rings.scale.x).toBe(n.gizmoRadius);
    n.enableZoom = false;
    n.focusAt(160, 120);
    n.enabled = false;
    clock.step(550);
    expect(clock.pending.size).toBe(0);
    const ring = rings.children[0] as Mesh<UnlitMaterial>;
    rings.dispose();
    expect(ring.geometry.disposed).toBe(true);
    expect(ring.material.disposed).toBe(true);
    expect(rings.parent).toBeNull();
  },
);
it("continues quick rotations with deceleration, cancels on input and ignores slow releases", () => {
  const c = new PerspectiveCamera(),
    s = new Surface(),
    clock = new Clock();
  c.position.z = 4;
  const n = new ArcballControls(c, () => [], undefined, s, clock);
  const drag = (offset: number) => {
    clock.step(offset);
    s.pointer("pointerdown", 160, 120, offset);
    clock.step(offset + 12);
    s.pointer("pointermove", 172, 125, offset + 12);
    clock.step(offset + 24);
    s.pointer("pointermove", 190, 127, offset + 24);
  };
  drag(0);
  s.pointer("pointerup", 190, 127, 26);
  const q = c.rotation.clone();
  clock.step(30);
  clock.step(60);
  expect(n.rotating).toBe(true);
  expect(c.rotation.angleTo(q)).toBeGreaterThan(0.03);
  clock.step(2500);
  expect(n.rotating).toBe(false);
  expect(clock.pending.size).toBe(0);
  drag(3000);
  clock.step(3200);
  s.pointer("pointerup", 190, 127, 3200);
  expect(clock.pending.size).toBe(0);
  for (const [i, invalid] of [0, -1, NaN, Infinity].entries()) {
    const offset = 4000 + 1000 * i;
    n.dampingFactor = invalid;
    drag(offset);
    s.pointer("pointerup", 190, 127, offset + 26);
    expect(n.rotating).toBe(false);
    expect(clock.pending.size).toBe(0);
    n.dampingFactor = 25;
    drag(offset + 400);
    s.pointer("pointerup", 190, 127, offset + 426);
    expect(n.rotating).toBe(true);
    clock.step(offset + 430);
    n.dampingFactor = invalid;
    clock.step(offset + 460);
    expect(n.rotating).toBe(false);
    expect(clock.pending.size).toBe(0);
  }
  n.dampingFactor = 25;
  drag(8000);
  s.pointer("pointerup", 190, 127, 8030);
  n.dispose();
  expect(clock.pending.size).toBe(0);
});

it("locks arcball rotation while retaining wheel zoom", () => {
  const c = new PerspectiveCamera();
  c.position.z = 10;
  const surface = new Surface(),
    n = new ArcballControls(c, () => [], undefined, surface);
  n.enableRotate = false;
  const before = c.rotation.clone();
  surface.pointer("pointerdown", 130, 100, 0);
  surface.pointer("pointermove", 175, 110, 20);
  surface.pointer("pointerup", 175, 110, 30);
  expect(c.rotation.angleTo(before)).toBe(0);
  surface.wheel(-125);
  expect(n.rig.distance).toBeCloseTo(10 / 1.1);
});
