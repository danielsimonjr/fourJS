import {
  Capsule,
  CapsuleTriangleContact,
  Matrix4,
  Triangle,
  Vector3,
  capsuleTriangleContact,
} from "@fourjs/math";
import { Group, resolveWorldTransform } from "@fourjs/scene";
import { expect, it } from "vitest";
import { StaticMeshContact, StaticTriangleIndex } from "../src/index.js";
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

it.each([true, false])(
  "queries exact world-space contacts on a transformed indexed hierarchy (%s)",
  (indexed) => {
    const raw: number[] = [];
    for (let x = -8; x <= 8; x++)
      for (let y = -4; y <= 4; y++)
        raw.push(x - 0.4, y - 0.4, 0, x + 0.4, y - 0.4, 0, x, y + 0.4, 0);
    const positions = new Float32Array(raw);
    const indices = indexed
      ? Uint16Array.from(
          { length: raw.length / 3 },
          (_, i) => raw.length / 3 - 1 - i,
        )
      : undefined;
    const index = new StaticTriangleIndex({ positions, indices }),
      out = new StaticMeshContact();
    const parent = new Group(),
      child = new Group();
    parent.add(child);
    parent.transform.scale.set(1.7, 0.65, 1.4);
    parent.transform.position.set(1, -2, 0.5);
    parent.transform.rotation.setFromAxisAngle(v(1, 0, 0), 0.2);
    child.transform.rotation.setFromAxisAngle(v(0, 1, 0), 0.35);
    child.transform.scale.set(-1, 1.3, 0.75);
    const world = resolveWorldTransform(child);
    for (const matrix of [world, new Matrix4().makeScale(1, 1, 0), undefined]) {
      const tris: Triangle[] = [];
      const read = (k: number) => {
        const p = v().fromArray(positions, (indices?.[k] ?? k) * 3);
        return matrix ? p.applyMatrix4(matrix) : p;
      };
      for (let i = 0; i < raw.length / 3; i += 3)
        tris.push(new Triangle(read(i), read(i + 1), read(i + 2)));
      for (let i = 0; i < 25; i++) {
        const near = tris[(i * 7) % tris.length].getMidpoint(v()),
          a = near.clone().add(v(-0.1, 0.02, 0.23)),
          b = near.clone().add(v(0.08, -0.03, 0.1));
        const capsule = new Capsule(a, b, 0.45),
          probe = new CapsuleTriangleContact();
        let best = -1,
          ordinal = -1;
        tris.forEach((tri, j) => {
          if (
            capsuleTriangleContact(capsule, tri, probe) &&
            probe.depth > best
          ) {
            best = probe.depth;
            ordinal = j;
          }
        });
        expect(index.intersectCapsule(capsule, out, matrix)).toBe(out);
        expect(out.depth).toBeCloseTo(best, 12);
        expect(out.triangleIndex).toBe(ordinal);
        expect(index.lastTriangleTests).toBeLessThan(tris.length / 2);
      }
    }
    const saved = out.pointOnAxis.clone();
    expect(
      index.intersectCapsule(new Capsule(v(200), v(200, 1), 1), out, world),
    ).toBeNull();
    expect(index.lastTriangleTests).toBe(0);
    expect(out.pointOnAxis.equals(saved)).toBe(true);
  },
);

it("breaks equal-distance ties in source order and handles empty sources", () => {
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]);
  const idx = new StaticTriangleIndex({
    positions,
    indices: Uint16Array.from({ length: 48 }, (_, i) => i % 3),
  });
  const out = new StaticMeshContact(),
    cap = new Capsule(v(), v(0, 0, 1), 1);
  expect(idx.intersectCapsule(cap, out)?.triangleIndex).toBe(0);
  cap.radius = -1;
  expect(idx.intersectCapsule(cap, out)).toBeNull();
  expect(
    new StaticTriangleIndex({ positions: new Float32Array() }).intersectCapsule(
      new Capsule(),
      out,
    ),
  ).toBeNull();
});
