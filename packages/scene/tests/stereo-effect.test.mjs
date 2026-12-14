import * as T from "three";
import { StereoEffect } from "three/addons/effects/StereoEffect.js";
import { it, expect } from "vitest";
import {
  StereoCamera,
  PerspectiveCamera,
  createStereoViewports,
} from "../src/index.js";

it("tracks r187 side-by-side eye order, viewports and frusta after resize", () => {
  const size = new T.Vector2(),
    draws = [],
    rectangles = [];
  const renderer = {
    setSize: (w, h) => size.set(w, h),
    getSize: (out) => out.copy(size),
    setViewport: (...args) => rectangles.push(args),
    render: (_, camera) => draws.push(camera),
    clear() {},
    setScissor() {},
    setScissorTest() {},
  };
  const effect = new StereoEffect(renderer);
  const rig = new StereoCamera({ eyeSeparation: 0.1 });
  effect.setEyeSeparation(0.1);
  const views = createStereoViewports(rig, "monitor");
  expect(views.map((view) => view.id)).toEqual([
    "monitor-left",
    "monitor-right",
  ]);
  for (const [w, h] of [
    [640, 480],
    [901, 307],
  ]) {
    draws.length = rectangles.length = 0;
    effect.setSize(w, h);
    effect.render(new T.Scene(), new T.PerspectiveCamera(60, w / h, 0.1, 100));
    rig.update(
      new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: w / h,
        near: 0.1,
        far: 100,
      }),
    );
    expect(draws).toHaveLength(2);
    views.forEach(({ x, y, width, height, normalized, camera }, i) => {
      expect(normalized).toBe(true);
      expect([x * w, y * h, width * w, height * h]).toEqual(rectangles[i]);
      draws[i].projectionMatrix.elements.forEach((value, j) =>
        expect(camera.projectionMatrix.elements[j]).toBeCloseTo(value, 6),
      );
    });
  }
});
