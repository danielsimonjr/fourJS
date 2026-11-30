import { expect, it } from "vitest";
import * as Three from "three";
import { Vector3 } from "@fourjs/math";
import {
  triangleParameter,
  TrianglePickSurface,
} from "../src/triangle-data.js";

it("picks shared edges with r187 sidedness and interpolates the hit on its source face", () => {
  const a = new Three.Vector3(66, 148, -15),
    b = new Three.Vector3(-121, -93, -16),
    c = new Three.Vector3(-112, 81, 28);
  const vertices = [a, b, c, a.clone().add(b).sub(c)];
  const geometry = {
    positions: Float32Array.from(vertices.flatMap((v) => v.toArray())),
    indices: new Uint16Array([2, 0, 1, 3, 1, 0]),
  };
  const origin = new Three.Vector3(-33, -86, -69);
  const direction = a
    .clone()
    .lerp(b, 0.8046440596226603)
    .sub(origin)
    .normalize()
    .multiplyScalar(4);
  const ray = new Three.Ray(origin, direction);
  for (const side of ["front", "double", "back"]) {
    for (const corner of [0, 3]) {
      const [p, q, r] = geometry.indices.slice(corner, corner + 3);
      const expected = ray.intersectTriangle(
        vertices[side === "back" ? r : p],
        vertices[q],
        vertices[side === "back" ? p : r],
        side !== "double",
        new Three.Vector3(),
      );
      const hit = new TrianglePickSurface();
      const t = triangleParameter(
        geometry,
        corner,
        new Vector3(...origin.toArray()),
        new Vector3(...direction.toArray()),
        hit,
        Infinity,
        side,
      );
      expect(t >= 0).toBe(!!expected);
      if (expected) {
        expect(
          ray.at(t, new Three.Vector3()).distanceTo(expected),
        ).toBeLessThan(1e-10);
        const point = new Three.Vector3()
          .addScaledVector(vertices[p], hit.weightA)
          .addScaledVector(vertices[q], hit.weightB)
          .addScaledVector(vertices[r], hit.weightC);
        expect(point.distanceTo(expected)).toBeLessThan(1e-10);
      }
    }
  }
});
