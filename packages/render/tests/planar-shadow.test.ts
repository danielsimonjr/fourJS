import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Plane, Vector3, Vector4 } from "@fourjs/math";
import {
  Bone,
  Group,
  MorphWeights,
  Skeleton,
  resolveWorldTransform,
} from "@fourjs/scene";
import { buildRenderList, Mesh, PlanarShadow } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches recorded r187 world-space projections through independently transformed parents", () => {
  const geometry = new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    }),
    material = new UnlitMaterial();
  const caster = new Mesh(geometry, material),
    a = new Group(),
    b = new Group();
  a.position.set(2, 1, -1);
  a.add(caster);
  caster.position.set(1, 2, 0);
  caster.scale.set(2, 1, 0.5);
  const shadow = new PlanarShadow(caster);
  b.position.set(-2, 1, 3);
  b.scale.set(2, 3, 1);
  b.add(shadow);
  const plane = new Plane(new Vector3(1, 2, -1), -2);
  for (const light of [new Vector4(2, 4, 1, 0), new Vector4(4, 7, 3, 1)]) {
    expect(shadow.update(plane, light)).toBe(true);
    const corners = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ];
    const expected = reference<number[][]>(
      `light ${light.toArray().join(",")}`,
    );
    for (const [i, [x, y, z]] of corners.entries()) {
      const world = new Vector4(x, y, z, 1).applyMatrix4(
        resolveWorldTransform(shadow),
      );
      expect(world.x / world.w).toBeCloseTo(expected[i][0], 5);
      expect(world.y / world.w).toBeCloseTo(expected[i][1], 5);
      expect(world.z / world.w).toBeCloseTo(expected[i][2], 5);
    }
  }
  expect(shadow.update(plane, new Vector4(2, -1, 0, 0))).toBe(false);
  expect(() => shadow.update(new Plane(new Vector3()), new Vector4())).toThrow(
    RangeError,
  );
  b.scale.set(0, 1, 1);
  expect(() => shadow.update(plane, new Vector4(0, 1, 0, 0))).toThrow(
    RangeError,
  );
  shadow.dispose();
  expect(geometry.disposed).toBe(false);
  expect(material.disposed).toBe(false);
  material.dispose();
  geometry.dispose();
});

it("borrows current morphed vertices and tracks replacement geometry", () => {
  const geometry = new BufferGeometry({
      positions: new Float32Array(9),
      positions1: new Float32Array(9).fill(2),
    }),
    material = new UnlitMaterial(),
    caster = new Mesh(geometry, material);
  const weights = caster.addComponent(new MorphWeights([0.5])).weights;
  const shadow = new PlanarShadow(caster),
    plane = new Plane(new Vector3(0, 1, 0)),
    light = new Vector4(0, 1, 0, 0);
  shadow.update(plane, light);
  expect(shadow.geometry.positions[0]).toBe(1);
  weights[0] = 1;
  shadow.update(plane, light);
  expect(shadow.geometry.positions[0]).toBe(2);
  const bone = new Bone();
  caster.skeleton = new Skeleton([bone]);
  geometry.joints = new Uint16Array(12);
  geometry.weights = Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0);
  bone.position.x = 3;
  shadow.update(plane, light);
  expect(shadow.geometry.positions[0]).toBe(5);
  const replacement = new BufferGeometry({ positions: new Float32Array(9) });
  caster.geometry = replacement;
  shadow.update(plane, light);
  expect(shadow.geometry).toBe(replacement);
  shadow.dispose();
  caster.dispose();
  material.dispose();
  geometry.dispose();
  replacement.dispose();
});

it("retains a multi-material caster’s authored draw range after morphing", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array(18),
    positions1: new Float32Array(18).fill(1),
  });
  geometry.setDrawRange(3, 3);
  const material = new UnlitMaterial(),
    caster = new Mesh(geometry, [material, material]);
  caster.addComponent(new MorphWeights([1]));
  const shadow = new PlanarShadow(caster);
  shadow.update(new Plane(new Vector3(0, 0, 1)), new Vector4(0, 0, 1, 0));
  const [item] = buildRenderList(shadow, []);
  expect([item.drawStart, item.drawCount, item.geometry.positions[0]]).toEqual([
    3, 3, 1,
  ]);
  shadow.dispose();
  caster.dispose();
  geometry.dispose();
  material.dispose();
});
