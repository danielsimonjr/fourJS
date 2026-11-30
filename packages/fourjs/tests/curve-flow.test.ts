import { BufferGeometry, liveGeometryCount } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { ArcLengthPath, LinearTrajectory } from "@fourjs/motion";
import { expect, it } from "vitest";
import { CurveFlow } from "../src/curve-flow.js";

function circle() {
  return {
    length: 2 * Math.PI,
    getPointAt(t: number, out = new Vector3()) {
      return out.set(Math.cos(2 * Math.PI * t), Math.sin(2 * Math.PI * t), 0);
    },
    getTangentAt(t: number, out = new Vector3()) {
      return out.set(-Math.sin(2 * Math.PI * t), Math.cos(2 * Math.PI * t), 0);
    },
  };
}
it("bends closed meshes, wraps signed distances and places rigid sections on a single frame", () => {
  const path = circle();
  const geometry = new BufferGeometry({
    mode: "points",
    positions: new Float32Array([0, 0, 0, Math.PI / 2, 0, 0, Math.PI, 0, 0]),
    normals: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
    uvs1: new Float32Array([0, 0, 0.5, 1, 1, 0]),
  });
  const flow = new CurveFlow(path, 32, true);
  const bent = flow.deform(geometry, { distance: -2 * Math.PI });
  for (let i = 0; i < 3; i++) {
    const p = new Vector3().fromArray(bent.positions, i * 3),
      n = new Vector3().fromArray(bent.normals!, i * 3);
    expect(p.distanceTo(path.getPointAt(i / 4))).toBeLessThan(1e-6);
    expect(n.distanceTo(path.getTangentAt(i / 4))).toBeLessThan(1e-6);
  }
  const rigid = flow.deform(geometry, {
    distance: Math.PI / 2,
    originX: Math.PI / 2,
    bend: false,
  });
  expect(rigid.positions[0]).toBeCloseTo(Math.PI / 2);
  expect(rigid.positions[4]).toBeCloseTo(1);
  expect(bent.uvs1).toEqual(geometry.uvs1);
  expect(bent.uvs1).not.toBe(geometry.uvs1);
  expect(geometry.positions[0]).toBe(0);
  for (const g of [geometry, bent, rigid]) g.dispose();
});

it("extends open ends while preserving primary and additional absolute morph poses", () => {
  const path = new ArcLengthPath([
    new LinearTrajectory({
      from: new Vector3(1, 2, 3),
      to: new Vector3(1, 7, 3),
      duration: 1,
    }),
  ]);
  const flow = new CurveFlow(path);
  const p = new Float32Array([-2, 0, 0]);
  const n = new Float32Array([1, 0, 0]);
  const g = new BufferGeometry({
    mode: "points",
    positions: p,
    positions1: new Float32Array([8, 0, 0]),
    tangents: new Float32Array([1, 0, 0, -1]),
    normals1: n,
    tangents1: n,
    extraMorphTargets: [
      { positions: new Float32Array([1, 0, 0]), normals: n, tangents: n },
    ],
  });
  const result = flow.deform(g);
  expect([...result.positions]).toEqual([1, 0, 3]);
  expect([...result.tangents!]).toEqual([0, 1, 0, -1]);
  expect(result.tangents1).toEqual(result.normals1);
  expect(result.extraMorphTargets![0].tangents).toEqual(result.normals1);
  expect([...result.positions1!]).toEqual([1, 10, 3]);
  expect([...result.normals1!]).toEqual([0, 1, 0]);
  expect([...result.extraMorphTargets![0].positions]).toEqual([1, 3, 3]);
  expect([...result.extraMorphTargets![0].normals!]).toEqual([0, 1, 0]);
  const normalsOnly = new BufferGeometry({
    mode: "points",
    positions: p,
    normals1: n,
  });
  const rotated = flow.deform(normalsOnly);
  expect([...rotated.normals1!]).toEqual([0, 1, 0]);
  for (const value of [rotated, normalsOnly, result, g]) value.dispose();
});
it("rejects nonfinite outputs and releases partially baked geometry", () => {
  expect(() => new CurveFlow({ ...circle(), length: 0 })).toThrow();
  const source = new BufferGeometry({
    mode: "points",
    positions: new Float32Array([0, 0, 0]),
  });
  const path = circle(),
    flow = new CurveFlow(path);
  const live = liveGeometryCount();
  expect(() => flow.deform(source, { distance: Infinity })).toThrow();
  path.getPointAt = () => new Vector3(Infinity, 0, 0);
  expect(() => flow.deform(source)).toThrow(/finite/);
  path.getTangentAt = () => new Vector3();
  expect(() => flow.deform(source)).toThrow(/tangent/);
  expect(liveGeometryCount()).toBe(live);
  source.dispose();
});
