import { expect, it } from "vitest";
import * as Three from "three";
import { MapControls as Reference } from "three/addons/controls/MapControls.js";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { MapControls } from "../src/map-controls.js";

it.each([true, false])(
  "restores initial and saved map views including zoom (orthographic=%s)",
  (ortho) => {
    const camera = ortho ? new OrthographicCamera() : new PerspectiveCamera();
    const rc = ortho
      ? new Three.OrthographicCamera()
      : new Three.PerspectiveCamera();
    camera.position.set(2, 5, 8);
    rc.position.set(2, 5, 8);
    const controls = new MapControls(camera),
      ref = new Reference(rc);
    function compare() {
      for (const k of ["x", "y", "z"]) {
        expect(camera.position[k]).toBeCloseTo(rc.position[k], 10);
        expect(controls.target[k]).toBeCloseTo(ref.target[k], 10);
      }
      expect(camera.zoom).toBe(rc.zoom);
    }
    function change(offset) {
      controls.target.set(offset, 1, -2);
      ref.target.set(offset, 1, -2);
      controls.rig.yaw += 0.3;
      controls.rig.pitch -= 0.1;
      controls.rig.distance += offset;
      camera.zoom = rc.zoom = 2 + offset;
      controls.update();
      rc.position.set(camera.position.x, camera.position.y, camera.position.z);
      ref.update();
    }
    change(2);
    controls.reset();
    ref.reset();
    compare();
    change(3);
    controls.saveState();
    ref.saveState();
    change(5);
    controls.reset();
    ref.reset();
    compare();
    controls.update();
    ref.update();
    compare();
  },
);
