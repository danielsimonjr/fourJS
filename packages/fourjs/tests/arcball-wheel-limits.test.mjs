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
