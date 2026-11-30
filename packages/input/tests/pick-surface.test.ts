import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, PerspectiveCamera } from "@fourjs/scene";
import {
  StaticTriangleIndex,
  TrianglePickPool,
  TrianglePickSurface,
  pick,
  pickFromNode,
  samplePickAttribute,
  type PickHit,
} from "../src/index.js";
const xyz = (x: number, y: number, z: number) => new Vector3(x, y, z);
it.each([false, true])(
  "interpolates both UV streams at transformed picking and controller-ray hits (BVH %s)",
  (indexed) => {
    const node = new Group(),
      camera = new PerspectiveCamera({
        fieldOfView: 1,
        aspect: 1,
        near: 1,
        far: 15,
      });
    const positions = Float32Array.of(1, 0, -1, -1, -1, -1, -1, 1, -1);
    const indices = Uint16Array.of(2, 1, 0);
    const triangles = { positions, indices };
    node.transform.scale.set(2, 1, 3);
    node.transform.position.set(0, 0, -2);
    const pickable = {
      node,
      boundsMin: xyz(-1, -1, -1),
      boundsMax: xyz(1, 1, -1),
      triangles: indexed ? undefined : triangles,
      triangleIndex: indexed ? new StaticTriangleIndex(triangles) : undefined,
    };
    const out: PickHit[] = [];
    const surfaces = new TrianglePickPool();
    const result = pick(camera, 0, 0, [pickable], out, undefined, surfaces)[0];
    expect(result.point.z).toBeCloseTo(-5);
    const s = result.surface!;
    expect([
      s.faceIndex,
      s.a,
      s.b,
      s.c,
      s.weightA,
      s.weightB,
      s.weightC,
    ]).toEqual([0, 2, 1, 0, 0.25, 0.25, 0.5]);
    const uv = new Float32Array(2);
    samplePickAttribute(s, [1, 0, 0, 0, 0, 1], 2, uv);
    expect([...uv]).toEqual([0.5, 0.25]);
    samplePickAttribute(s, [1, 1, 0, 1, 0, 0], 2, uv);
    expect([...uv]).toEqual([0.5, 0.75]);
    expect(pickFromNode(camera, [pickable], out, surfaces)[0].surface).toBe(s);
    node.hitTestMode = "bounds";
    expect(
      pickFromNode(camera, [pickable], out, surfaces)[0].surface,
    ).toBeUndefined();
    node.hitTestMode = "geometry";
    expect(pickFromNode(camera, [pickable], out, surfaces)[0].surface).toBe(s);
  },
);
it("selects the lowest face ordinal on equal BVH hits and preserves caller data on a miss", () => {
  const pos: number[] = [];
  for (let i = 0; i < 16; i++) {
    const x = i % 2 ? -2 : -1;
    pos.push(x, -1, -1, 2, -1, -1, 0, 2, -1);
  }
  const idx = new StaticTriangleIndex({ positions: Float32Array.from(pos) }),
    s = new TrianglePickSurface();
  expect(idx.intersectRay(xyz(0, 0, 0), xyz(0, 0, -2), s)).toBe(0.5);
  expect(s.faceIndex).toBe(0);
  expect(idx.intersectRay(xyz(8, 0, 0), xyz(0, 0, -2), s)).toBe(-1);
  expect(s.faceIndex).toBe(0);
  expect(() => samplePickAttribute(s, [], 3, new Float32Array(3))).toThrow(
    RangeError,
  );
});

it.each([false, true])(
  "picks the nearest accepted material face through mirrored parents with BVH=%s",
  (bvh) => {
    const parent = new Group(),
      node = Object.assign(new Group(), {
        material: { side: "front" as "front" | "back" | "double" },
      });
    parent.add(node);
    const triangles = {
      positions: Float32Array.of(
        -1,
        -1,
        -2,
        0,
        1,
        -2,
        1,
        -1,
        -2,
        -1,
        -1,
        -4,
        1,
        -1,
        -4,
        0,
        1,
        -4,
      ),
    };
    const pickable = {
      node,
      boundsMin: xyz(-1, -1, -4),
      boundsMax: xyz(1, 1, -2),
      triangles: bvh ? undefined : triangles,
      triangleIndex: bvh ? new StaticTriangleIndex(triangles) : undefined,
    };
    const camera = new PerspectiveCamera({ aspect: 1, near: 0.1, far: 10 });
    for (const scale of [1, -1]) {
      parent.scale.set(scale, 1, 1);
      for (const [side, z] of [
        ["front", -4],
        ["back", -2],
        ["double", -2],
      ] as const) {
        node.material.side = side;
        expect(pick(camera, 0, 0, [pickable])[0].point.z).toBeCloseTo(z);
      }
      expect(
        pick(camera, 0, 0, [{ ...pickable, side: "front" }])[0].point.z,
      ).toBeCloseTo(-4);
    }
  },
);
