import { it, expect } from "vitest";
import {
  StereoCamera,
  PerspectiveCamera,
  createStereoViewports,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("tracks r187 side-by-side eye order, viewports and frusta after resize", () => {
  const r187 = recording.inOrder("tracks side-by-side eye order, viewports");

  const rig = new StereoCamera({ eyeSeparation: 0.1 });
  const views = createStereoViewports(rig, "monitor");
  expect(views.map((view) => view.id)).toEqual([
    "monitor-left",
    "monitor-right",
  ]);
  for (const [w, h] of [
    [640, 480],
    [901, 307],
  ]) {
    rig.update(
      new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: w / h,
        near: 0.1,
        far: 100,
      }),
    );
    views.forEach(({ x, y, width, height, normalized, camera }, i) => {
      expect(normalized).toBe(true);
      expect([x * w, y * h, width * w, height * h]).toEqual(r187("rectangles"));
      r187("projectionMatrix").forEach((value, j) =>
        expect(camera.projectionMatrix.elements[j]).toBeCloseTo(value, 6),
      );
    });
  }
});
