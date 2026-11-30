import { expect, it } from "vitest";
import * as T from "three";
import { Octree } from "three/addons/math/Octree.js";
import { Capsule as ReferenceCapsule } from "three/addons/math/Capsule.js";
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

it.each([false, true])(
  "prunes spatial queries and preserves all r187 triangle hits (indexed=%s)",
  (indexed) => {
    const positions: number[] = [],
      oracle = new Octree(),
      source: T.Triangle[] = [];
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
    for (let face = 0; face < 48; face++) {
      const vertices = [0, 1, 2].map((c) =>
        new T.Vector3().fromArray(
          positions,
          3 * (indices?.[face * 3 + c] ?? face * 3 + c),
        ),
      );
      const triangle = new T.Triangle(vertices[0], vertices[1], vertices[2]);
      oracle.addTriangle(triangle);
      source.push(triangle);
    }
    oracle.build();
    const origin = new Vector3(38.1, 0.1, 0),
      refPoint = new T.Vector3(...origin.toArray());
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
    const refSphere = new T.Sphere(refPoint, 0.25),
      refBox = new T.Box3(
        new T.Vector3(...box.min.toArray()),
        new T.Vector3(...box.max.toArray()),
      ),
      refCapsule = new ReferenceCapsule(
        refPoint,
        refPoint.clone().addScalar(0.1),
        0.25,
      ),
      refRay = new T.Ray(
        new T.Vector3(...ray.origin.toArray()),
        new T.Vector3(0, 0, -1),
      );
    const expected = source.findIndex((t) => t.containsPoint(refPoint));
    expect(expected).toBeGreaterThanOrEqual(0);
    const queries = [
      {
        shape: ray,
        gather: (out: T.Triangle[]) => oracle.getRayTriangles(refRay, out),
      },
      {
        shape: box,
        gather: (out: T.Triangle[]) => oracle.getBoxTriangles(refBox, out),
      },
      {
        shape: capsule,
        gather: (out: T.Triangle[]) =>
          oracle.getCapsuleTriangles(refCapsule, out),
      },
      {
        shape: sphere,
        gather: (out: T.Triangle[]) =>
          oracle.getSphereTriangles(refSphere, out),
      },
    ];
    for (const { shape, gather } of queries) {
      const refs: T.Triangle[] = [];
      gather(refs);
      const candidates: number[] = [],
        hits: number[] = [];
      native.forEachCandidate(shape, (t, i) => {
        candidates.push(i);
        expect(t.a.toArray()).toEqual(source[i].a.toArray());
        if (t.containsPoint(origin)) hits.push(i);
      });
      expect(candidates.length).toBeLessThan(48);
      expect(new Set(candidates).size).toBe(candidates.length);
      expect(hits).toEqual([expected]);
      expect(refs.filter((t) => t.containsPoint(refPoint))).toEqual([
        source[expected],
      ]);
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
