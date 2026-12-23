import { expect, it } from "vitest";
import {
  Box3,
  Capsule,
  Matrix3,
  Matrix4,
  OBB,
  Ray,
  Sphere,
  Vector3,
} from "@fourjs/math";
import { StaticTriangleIndex } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([false, true])(
  "prunes spatial queries and preserves all r187 triangle hits (indexed=%s)",
  (indexed) => {
    const positions: number[] = [];
    for (let i = 0; i < 48; i++) {
      const x = i * 2;
      positions.push(x, 0, 0, x + 1, 0, 0, x, 1, 0);
    }
    const indices = indexed
      ? Uint16Array.from(
          { length: positions.length / 3 },
          (_, i) => positions.length / 3 - 1 - i,
        )
      : undefined;
    const native = new StaticTriangleIndex({
      positions: Float32Array.from(positions),
      indices,
    });
    const origin = new Vector3(38.1, 0.1, 0);
    const sphere = new Sphere(origin.clone(), 0.25),
      box = new Box3(
        origin.clone().addScalar(-0.25),
        origin.clone().addScalar(0.25),
      ),
      capsule = new Capsule(
        origin.clone(),
        origin.clone().addScalar(0.1),
        0.25,
      ),
      ray = new Ray(
        origin.clone().add(new Vector3(0, 0, 2)),
        new Vector3(0, 0, -2),
      );
    // The face r187 Triangle.containsPoint finds at the origin, and the faces
    // containing it among the triangles r187 Octree gathers for each shape.
    const reference = recording(`indexed=${indexed}`);
    const expected = reference.face;
    expect(expected).toBeGreaterThanOrEqual(0);
    for (const [name, shape] of Object.entries({ ray, box, capsule, sphere })) {
      const candidates: number[] = [],
        hits: number[] = [];
      native.forEachCandidate(shape, (t, i) => {
        candidates.push(i);
        const corner = 3 * (indices?.[i * 3] ?? i * 3);
        expect(t.a.toArray()).toEqual(positions.slice(corner, corner + 3));
        if (t.containsPoint(origin)) hits.push(i);
      });
      expect(candidates.length).toBeLessThan(48);
      expect(new Set(candidates).size).toBe(candidates.length);
      expect(hits).toEqual([expected]);
      expect(hits).toEqual(reference.hits[name]);
    }
    const oriented = new OBB(
      origin.clone(),
      new Vector3(0.5, 0.3, 0.3),
      new Matrix3().setFromMatrix4(new Matrix4().makeRotationZ(0.7)),
    );
    const ids: number[] = [];
    native.forEachCandidate(oriented, (_t, i) => ids.push(i));
    expect(ids).toContain(expected);
    expect(ids.length).toBeLessThan(48);
    const empty = new StaticTriangleIndex({ positions: new Float32Array() });
    empty.forEachCandidate(box, () => {
      throw new Error("Empty index returned a candidate.");
    });
  },
);
