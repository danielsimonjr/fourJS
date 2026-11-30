import { expect, it } from "vitest";
import { Box3, Vector3 } from "@fourjs/math";
import { StaticTriangleIndex, StaticBoxContact } from "../src/index.js";
import * as THREE from "three";
import { Octree } from "three/addons/math/Octree.js";

it("matches r187 box witnesses and ordered corrections on split octants for indexed and nonindexed meshes", () => {
  let seed = 720184;
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const values = Array.from({ length: 36 }, (_, i) => {
    const x = Math.round(random() * 10),
      y = Math.round(random() * 7),
      z = Math.round(random() * 6);
    const sign = i % 2 ? -1 : 1;
    return [x - 1, y, z, x + 2, y + sign, z - (i % 3), x + sign, y - 1, z + 2];
  }).flat();
  const positions = new Float32Array(values),
    ref = new Octree(),
    triangles: THREE.Triangle[] = [];
  for (let i = 0; i < positions.length; i += 9) {
    const triangle = new THREE.Triangle(
      ...([0, 3, 6].map((j) =>
        new THREE.Vector3().fromArray(positions, i + j),
      ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]),
    );
    triangles.push(triangle);
    ref.addTriangle(triangle);
  }
  ref.build();
  let hits = 0,
    multiple = 0,
    orderSensitive = 0;
  const index = new StaticTriangleIndex({ positions }),
    indexed = new StaticTriangleIndex({
      positions,
      indices: Uint16Array.from({ length: positions.length / 3 }, (_, i) => i),
    });
  for (let n = 0; n < 100; n++) {
    const x = random() * 12 - 1,
      y = random() * 9 - 1,
      z = random() * 8 - 1,
      size = 0.1 + random() * 2;
    const b = new Box3(
        new Vector3(x, y, z),
        new Vector3(x + size, y + size, z + size),
      ),
      saved = b.clone();
    const rb = new THREE.Box3(
      new THREE.Vector3(x, y, z),
      new THREE.Vector3(x + size, y + size, z + size),
    );
    const resolved = ref.boxIntersect(rb);
    if (resolved) {
      const candidates: THREE.Triangle[] = [];
      ref.getBoxTriangles(rb, candidates);
      const reversed = rb.clone();
      for (const t of candidates.reverse()) {
        const hit = ref.triangleBoxIntersect(reversed, t);
        if (hit) reversed.translate(hit.normal.multiplyScalar(hit.depth));
      }
      const delta = reversed.min.sub(rb.min);
      if (
        delta.distanceTo(
          resolved.normal.clone().multiplyScalar(resolved.depth),
        ) > 1e-6
      )
        orderSensitive++;
    }
    const singles = triangles
      .flatMap((triangle, i) => {
        const result = ref.triangleBoxIntersect(rb, triangle);
        return result ? [{ i, result }] : [];
      })
      .sort((a, b) => b.result.depth - a.result.depth);
    if (singles.length > 1) multiple++;
    if (resolved) hits++;
    for (const mesh of [index, indexed]) {
      const delta = new Vector3(9, 9, 9),
        out = new StaticBoxContact(),
        contact = mesh.intersectBox(b, out);
      expect(mesh.resolveBox(b, delta)).toBe(Boolean(resolved));
      expect(Boolean(contact)).toBe(singles.length > 0);
      const expected = resolved
        ? resolved.normal.clone().multiplyScalar(resolved.depth)
        : new THREE.Vector3();
      for (const axis of ["x", "y", "z"] as const)
        expect(delta[axis]).toBeCloseTo(expected[axis], 9);
      const deepest = singles[0];
      if (contact) {
        expect(contact.triangleIndex).toBe(deepest.i);
        expect(contact.depth).toBeCloseTo(deepest.result.depth, 9);
        for (const axis of ["x", "y", "z"] as const) {
          expect(contact.point[axis]).toBeCloseTo(
            deepest.result.point[axis],
            9,
          );
          expect(contact.normal[axis]).toBeCloseTo(
            deepest.result.normal[axis],
            9,
          );
        }
      }
      expect(b).toEqual(saved);
    }
  }
  expect(hits).toBeGreaterThan(25);
  expect(multiple).toBeGreaterThan(8);
  expect(orderSensitive).toBeGreaterThan(0);
});
it("retains touching and degenerate zero-depth contacts and leaves misses untouched", () => {
  const positions = new Float32Array([
    0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0,
  ]);
  const index = new StaticTriangleIndex({ positions }),
    b = new Box3(new Vector3(), new Vector3(0.1, 0.1, 0.1)),
    out = new StaticBoxContact(),
    delta = new Vector3();
  expect(index.intersectBox(b, out)?.triangleIndex).toBe(0);
  expect(index.resolveBox(b, delta)).toBe(true);
  expect(delta.length()).toBe(0);
  expect(index.intersectBox(new Box3(), out)).toBeNull();
  expect(out.triangleIndex).toBe(0);
  const degenerate = new StaticTriangleIndex({
    positions: new Float32Array(9),
  });
  expect(degenerate.intersectBox(b, out)?.normal.lengthSq()).toBe(0);
  expect(
    new StaticTriangleIndex({ positions: new Float32Array() }).resolveBox(
      b,
      delta,
    ),
  ).toBe(false);
});

it("bounds subdivision of coincident faces and tests each candidate once", () => {
  const positions = Float32Array.from(
    Array.from({ length: 11 }, () => [0, 0, 0, 1, 0, 0, 0, 1, 0]).flat(),
  );
  const index = new StaticTriangleIndex({ positions }),
    point = new Vector3(0.13, 0.17, 0),
    box = new Box3(point.clone(), point.clone());
  expect(index.intersectBox(box, new StaticBoxContact())?.triangleIndex).toBe(
    0,
  );
  expect(index.lastTriangleTests).toBe(11);
  expect(index.resolveBox(new Box3(), new Vector3())).toBe(false);
  expect(index.lastTriangleTests).toBe(0);
});
