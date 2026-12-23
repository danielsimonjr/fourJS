import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  triangleParameter,
  TrianglePickSurface,
} from "../src/triangle-data.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("picks shared edges with r187 sidedness and interpolates the hit on its source face", () => {
  const vertices = [
    new Vector3(66, 148, -15),
    new Vector3(-121, -93, -16),
    new Vector3(-112, 81, 28),
    new Vector3(57, -26, -59),
  ];
  const geometry = {
    positions: Float32Array.from(vertices.flatMap((v) => v.toArray())),
    indices: new Uint16Array([2, 0, 1, 3, 1, 0]),
  };
  const origin = new Vector3(-33, -86, -69);
  // Aims at a point on the shared edge.
  const direction = new Vector3(
    -2.4458198594794136,
    1.904669605615569,
    2.5278842751242263,
  );
  for (const side of ["front", "double", "back"]) {
    for (const corner of [0, 3]) {
      const [p, q, r] = geometry.indices.slice(corner, corner + 3);
      // The point r187 Ray.intersectTriangle returns, or null.
      const point = recording(`${side} corner ${corner}`);
      const hit = new TrianglePickSurface();
      const t = triangleParameter(
        geometry,
        corner,
        origin,
        direction,
        hit,
        Infinity,
        side,
      );
      expect(t >= 0).toBe(!!point);
      if (point) {
        const expected = new Vector3(...point);
        expect(
          origin
            .clone()
            .add(direction.clone().multiplyScalar(t))
            .distanceTo(expected),
        ).toBeLessThan(1e-10);
        const blended = new Vector3()
          .add(vertices[p].clone().multiplyScalar(hit.weightA))
          .add(vertices[q].clone().multiplyScalar(hit.weightB))
          .add(vertices[r].clone().multiplyScalar(hit.weightC));
        expect(blended.distanceTo(expected)).toBeLessThan(1e-10);
      }
    }
  }
});
