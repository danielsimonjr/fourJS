import { expect, it, vi, afterEach } from "vitest";
import * as Three from "three";
import { ArcballControls as Reference } from "three/addons/controls/ArcballControls.js";
import { PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";
import { ArcballControls } from "../src/arcball-controls.js";
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])(
  "clamps wheel zoom at the same limits as r187 (orthographic=%s)",
  (ortho) => {
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), { devicePixelRatio: 1 }),
    );
    const surface = Object.assign(new EventTarget(), {
      style: {},
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 300,
        height: 200,
      }),
    });
    const c = ortho
      ? new OrthographicCamera()
      : new PerspectiveCamera({ fieldOfView: Math.PI / 3 });
    const r = ortho
      ? new Three.OrthographicCamera(-1, 1, 1, -1)
      : new Three.PerspectiveCamera(60, 1.5);
    c.position.z = r.position.z = 10;
    const n = new ArcballControls(c, () => [], undefined, surface),
      ref = new Reference(r, surface);
    n.minDistance = ref.minDistance = 9;
    n.maxDistance = ref.maxDistance = 10.5;
    n.minZoom = ref.minZoom = 0.9;
    n.maxZoom = ref.maxZoom = 1.15;
    n.minFov = (58 * Math.PI) / 180;
    ref.minFov = 58;
    n.maxFov = (61 * Math.PI) / 180;
    ref.maxFov = 61;
    for (const [deltaY, deltaX, shiftKey] of [
      [-1000, 0, false],
      [2000, 0, false],
      [-125, 0, false],
      [125, 1000, true],
      [-125, -1000, true],
    ]) {
      surface.dispatchEvent(
        Object.assign(new Event("wheel", { cancelable: true }), {
          deltaY,
          deltaX,
          shiftKey,
          clientX: 150,
          clientY: 100,
        }),
      );
      expect(c.zoom).toBeCloseTo(r.zoom, 9);
      expect(c.position.z).toBeCloseTo(r.position.z, 9);
      if (!ortho) expect(c.fieldOfView).toBeCloseTo((r.fov * Math.PI) / 180, 9);
    }
    n.dispose();
    ref.dispose();
  },
);

it.each([true, false])(
  "pans the orbit pivot and camera with right/modified drag like r187 (orthographic=%s)",
  (ortho) => {
    const win = new EventTarget();
    vi.stubGlobal("window", Object.assign(win, { devicePixelRatio: 1 }));
    const surface = Object.assign(new EventTarget(), {
      style: {},
      getBoundingClientRect: () => ({
        left: 22,
        top: 15,
        bottom: 215,
        width: 300,
        height: 200,
      }),
    });
    const c = ortho
      ? new OrthographicCamera({
          left: -3,
          right: 3,
          top: 2,
          bottom: -2,
          zoom: 1.3,
        })
      : new PerspectiveCamera({
          fieldOfView: Math.PI / 3,
          aspect: 1.5,
          zoom: 1.3,
        });
    const r = ortho
      ? new Three.OrthographicCamera(-3, 3, 2, -2)
      : new Three.PerspectiveCamera(60, 1.5);
    r.zoom = 1.3;
    r.updateProjectionMatrix();
    c.position.set(2, 4, 8);
    r.position.set(2, 4, 8);
    const n = new ArcballControls(c, () => [], undefined, surface),
      ref = new Reference(r, surface);
    n.enableAnimations = ref.enableAnimations = false;
    function send(type, x, y, button, ctrlKey) {
      const event = () =>
        Object.assign(new Event(type), {
          clientX: x,
          clientY: y,
          button,
          ctrlKey,
          pointerType: "mouse",
          pointerId: 3,
        });
      surface.dispatchEvent(event());
      if (type !== "pointerdown") win.dispatchEvent(event());
      for (const k of ["x", "y", "z"]) {
        expect(c.position[k]).toBeCloseTo(r.position[k], 8);
        expect(n.rig.target[k]).toBeCloseTo(ref._gizmos.position[k], 8);
      }
    }
    for (const [button, ctrl] of [
      [2, false],
      [0, true],
    ]) {
      send("pointerdown", 142, 112, button, ctrl);
      send("pointermove", 177, 93, button, ctrl);
      send("pointermove", 129, 141, button, ctrl);
      send("pointerup", 129, 141, button, ctrl);
    }
    n.enablePan = ref.enablePan = false;
    send("pointerdown", 142, 112, 2, false);
    send("pointermove", 159, 118, 2, false);
    send("pointerup", 159, 118, 2, false);
    n.dispose();
    ref.dispose();
  },
);
