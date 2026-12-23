import { expect, it } from "vitest";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { MapControls } from "../src/map-controls.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([true, false])(
  "restores initial and saved map views including zoom (orthographic=%s)",
  (ortho) => {
    const r187 = recording.inOrder(`orthographic=${ortho}`);
    const camera = ortho ? new OrthographicCamera() : new PerspectiveCamera();
    camera.position.set(2, 5, 8);
    const controls = new MapControls(camera);
    function compare() {
      const { position, target, zoom } = r187("view");
      for (const [i, k] of ["x", "y", "z"].entries()) {
        expect(camera.position[k]).toBeCloseTo(position[i], 10);
        expect(controls.target[k]).toBeCloseTo(target[i], 10);
      }
      expect(camera.zoom).toBe(zoom);
    }
    function change(offset) {
      controls.target.set(offset, 1, -2);
      controls.rig.yaw += 0.3;
      controls.rig.pitch -= 0.1;
      controls.rig.distance += offset;
      camera.zoom = 2 + offset;
      controls.update();
    }
    change(2);
    controls.reset();
    compare();
    change(3);
    controls.saveState();
    change(5);
    controls.reset();
    compare();
    controls.update();
    compare();
  },
);
