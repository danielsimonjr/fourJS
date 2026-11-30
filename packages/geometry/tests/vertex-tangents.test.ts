import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import {
  BufferGeometry,
  CpuSkinning,
  CpuMorphing,
  mergeGeometries,
  mergeVertices,
  tessellateMesh,
  transformGeometry,
} from "../src/index.js";

it("owns tangent streams, updates versions and rejects mismatched vertex counts", () => {
  const mesh = new BufferGeometry({
    mode: "points",
    positions: new Float32Array(3),
  });
  const version = mesh.version;
  mesh.tangents = new Float32Array([1, 0, 0, -1]);
  expect(mesh.version).toBeGreaterThan(version);
  expect(mesh.byteLength).toBe(28);
  expect(mesh.clone().tangents).not.toBe(mesh.tangents);
  expect(() => {
    mesh.positions = new Float32Array(6);
  }).toThrow();
  expect(() => {
    mesh.tangents = new Float32Array(3);
  }).toThrow();
  mesh.dispose();
  expect(mesh.tangents).toBeUndefined();
});
it("applies a reflected joint and baked shear consistently to tangent XYZ and handedness", () => {
  const mesh = new BufferGeometry({
    mode: "points",
    positions: new Float32Array([0, 0, 0]),
    normals: new Float32Array([0, 0, 1]),
    tangents: new Float32Array([1, 0, 0, 1]),
    joints: new Uint16Array(4),
    weights: new Float32Array([1, 0, 0, 0]),
  });
  const m = new Matrix4().makeScale(-2, 1, 3);
  m.elements[1] = 2;
  const baked = transformGeometry(mesh, m);
  const skinned = new CpuSkinning(mesh).update(new Float32Array(m.elements));
  expect(baked.tangents).toEqual(
    new Float32Array([-Math.SQRT1_2, Math.SQRT1_2, 0, -1]),
  );
  expect(skinned.tangents).toEqual(baked.tangents);
  expect(mesh.tangents).toEqual(new Float32Array([1, 0, 0, 1]));
});

it("subdivides an authored frame with normalized midpoint XYZ and a discrete handedness", () => {
  const mesh = new BufferGeometry({
    positions: new Float32Array([-2, 0, 0, 2, 0, 0, 0, 1, 0]),
    tangents: new Float32Array([1, 0, 0, -1, 0, 1, 0, -1, 1, 0, 0, -1]),
  });
  const out = tessellateMesh(mesh, 3, 1);
  expect(out.tangents?.slice(4, 8)).toEqual(
    new Float32Array([Math.SQRT1_2, Math.SQRT1_2, 0, -1]),
  );
});

it("preserves independently weighted tangent targets through topology changes and skinning", () => {
  const mesh = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 0, 0, 0, 0, 1, 0]),
    tangents: new Float32Array([1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, -1]),
    joints: new Uint16Array(12),
    weights: Float32Array.from({ length: 12 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
  });
  const target = new Float32Array([0, 1, 0, 0, -1, 0, 0, 1, 0]);
  mesh.tangents1 = target;
  mesh.extraMorphTargets = [{ positions: mesh.positions, tangents: target }];
  expect(() => {
    mesh.tangents = undefined;
  }).toThrow(/base tangents/);
  expect(() => {
    mesh.tangents1 = new Float32Array(1);
  }).toThrow();
  expect(mesh.clone().extraMorphTargets![0].tangents).toEqual(target);
  expect(mergeVertices(mesh).vertexCount).toBe(3);
  expect(mergeGeometries([mesh, mesh]).tangents1!.length).toBe(18);
  expect(
    tessellateMesh(mesh, 0.75, 1).extraMorphTargets![0].tangents!.length,
  ).toBeGreaterThan(9);
  const reflected = new Matrix4().makeScale(1, -1, 1);
  const baked = transformGeometry(mesh, reflected);
  expect(baked.tangents1![1]).toBe(-1);
  expect(baked.extraMorphTargets![0].tangents![1]).toBe(-1);
  const skin = new CpuSkinning(mesh);
  const palette = new Float32Array(reflected.elements);
  expect(
    Array.from(
      skin.update(palette, Float32Array.of(0.5, 0.5)).tangents!.slice(0, 4),
    ),
  ).toEqual([0, -1, 0, 1]);
  mesh.uvs1 = new Float32Array(6).fill(0.25);
  expect(skin.update(palette).uvs1).toEqual(mesh.uvs1);
  const morph = new CpuMorphing(mesh);
  const pose = morph.update(Float32Array.of(1));
  expect(pose.tangents![1]).toBe(1);
  expect(morph.update(Float32Array.of(1)).version).toBe(pose.version);
  expect(() => morph.update(Float32Array.of(NaN))).toThrow(/finite/);
  const refreshed = morph.update(Float32Array.of(0, 0.5));
  expect(refreshed).toBe(pose);
  expect(refreshed.tangents![0]).toBe(0.5);
  mesh.markDirty();
  expect(morph.update(Float32Array.of(1))).not.toBe(pose);
  expect(pose.disposed).toBe(true);
  morph.dispose();
  expect(morph.update(Float32Array.of(1)).disposed).toBe(false);
  mesh.dispose();
  expect(() => morph.update(Float32Array.of(1))).toThrow(/disposed/);
});

it("rejects tangent-only morphs without a rest frame and counts each independent stream", () => {
  const positions = new Float32Array(3),
    tangents = Float32Array.of(1, 0, 0, 1);
  const g = new BufferGeometry({ mode: "points", positions });
  expect(() => {
    g.extraMorphTargets = [{ positions, tangents: positions }];
  }).toThrow(/base tangents/);
  g.tangents = tangents;
  const before = g.byteLength;
  g.tangents1 = positions;
  g.extraMorphTargets = [{ positions, tangents: positions }];
  expect(g.byteLength - before).toBe(36);
  g.tangents1 = undefined;
  g.extraMorphTargets = undefined;
  g.tangents = undefined;
  expect(g.byteLength).toBe(12);
  const morph = new CpuMorphing(g);
  expect(morph.update(Float32Array.of(1)).tangents).toBeUndefined();
  morph.dispose();
});

it("combines matching tangent layouts and rejects mixed layouts", () => {
  const a = new BufferGeometry({
    mode: "points",
    positions: new Float32Array(3),
    tangents: new Float32Array([1, 0, 0, 1]),
  });
  const b = a.clone();
  b.tangents![3] = -1;
  const result = mergeGeometries([a, b]);
  expect(result.tangents).toEqual(new Float32Array([1, 0, 0, 1, 1, 0, 0, -1]));
  b.tangents = undefined;
  expect(() => mergeGeometries([a, b])).toThrow(/matching vertex attributes/);
});
