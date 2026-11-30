import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { frameCameraWindow, PerspectiveCamera } from "../src/index.js";
it("frames tilted windows from an offset eye across projection rebuilds", () => {
  const a = new Vector3(4, -2, -3),
    b = new Vector3(8, 2, -3),
    c = new Vector3(4, -2, 0),
    eye = new Vector3(9, -2, 4);
  for (const manual of [true, false]) {
    const camera = new PerspectiveCamera({
      near: 0.3,
      far: Infinity,
      zoom: 2,
      filmOffset: 3,
    });
    camera.transform.matrixAutoUpdate = !manual;
    frameCameraWindow(camera, eye, a, b, c);
    for (const depth of ["zero-to-one", "negative-one-to-one"] as const) {
      camera.updateProjectionMatrix(depth);
      for (const [point, x, y] of [
        [a, -1, -1],
        [b, 1, -1],
        [c, -1, 1],
        [b.clone().add(c).sub(a), 1, 1],
      ] as const) {
        const ndc = point
          .clone()
          .applyMatrix4(camera.viewMatrix)
          .applyProjection(camera.projectionMatrix);
        expect(ndc.x).toBeCloseTo(x, 10);
        expect(ndc.y).toBeCloseTo(y, 10);
        expect(ndc.z).toBeLessThan(1);
      }
    }
  }
});
it("rejects back-facing, collapsed and skew windows before changing the pose", () => {
  const g = new PerspectiveCamera(),
    a = new Vector3(),
    b = new Vector3(1, 0, 0),
    c = new Vector3(0, 1, 0);
  for (const [eye, top] of [
    [new Vector3(0, 0, -1), c],
    [new Vector3(0, 0, 1), a],
    [new Vector3(0, 0, 1), b.clone().add(c)],
  ])
    expect(() => frameCameraWindow(g, eye, a, b, top)).toThrow();
  expect(g.position.lengthSq()).toBe(0);
});
