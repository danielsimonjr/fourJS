import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  BufferGeometry,
  CpuMorphing,
  transformGeometry,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("rejects nonfinite matrix and normal streams without changing the bind geometry", () => {
  const source = new BufferGeometry({
    positions: new Float32Array(9),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
    positions1: new Float32Array(9),
    normals1: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
  });
  expect(() =>
    transformGeometry(source, new Matrix4().makeScale(Infinity, 1, 1)),
  ).toThrow(/finite affine/);
  // The rest direction stays unit length. Its absolute morph becomes 1e100.
  expect(() =>
    transformGeometry(source, new Matrix4().makeScale(1e-100, 1, 1)),
  ).toThrow(/finite Float32/);
  expect(source.normals1![0]).toBe(1);
  // A reciprocal larger than Number.MAX_VALUE makes even the rest pose invalid.
  expect(() =>
    transformGeometry(source, new Matrix4().makeScale(Number.MIN_VALUE, 1, 1)),
  ).toThrow(/finite Float32/);
  expect(source.disposed).toBe(false);
  source.dispose();
});

it("keeps the handedness of reflected scales whose determinant underflows or overflows", () => {
  for (const withNormals of [false, true]) {
    const source = new BufferGeometry({
      positions: new Float32Array(9),
      normals: withNormals
        ? new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0])
        : undefined,
      tangents: new Float32Array([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]),
    });
    for (const scale of [1e-180, 1e180]) {
      const out = transformGeometry(
        source,
        new Matrix4().makeScale(-scale, scale, scale),
      );
      expect(out.tangents![0]).toBe(-1);
      expect(out.tangents![3]).toBe(-1);
      if (withNormals) expect(out.normals![1]).toBe(1);
      out.dispose();
    }
    source.dispose();
  }
});

it("preserves r187 blended normal directions when baking a sheared, nonuniform transform", () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = new Float32Array([1, 0, 0, 0, 0, 0, 0, 0, 1]);
  const first = new Float32Array([0, 1, 0, 1, 0, 0, 0, 1, 0]);
  const second = new Float32Array([0, 0, 1, 0, 1, 0, 1, 0, 0]);
  const source = new BufferGeometry({
    positions,
    normals,
    positions1: positions,
    normals1: first,
    extraMorphTargets: [{ positions, normals: second }],
  });
  const matrix = new Matrix4().set(
    2,
    1,
    0,
    3,
    0,
    0.5,
    0,
    0,
    0,
    0,
    -3,
    0,
    0,
    0,
    0,
    1,
  );
  const pose = new CpuMorphing(transformGeometry(source, matrix));
  for (const weights of [
    [0.3, 0.2],
    [1.25, -0.5],
    [0, 1],
  ]) {
    const actual = pose.update(new Float32Array(weights)).normals!;
    // r187 computeMorphedAttributes followed by the transform's normal matrix.
    const expected = reference<{ x: number; y: number; z: number }[]>(
      `weights ${weights.join(",")}`,
    );
    for (let i = 0; i < 3; i++) {
      const normal = new Vector3().fromArray(actual, 3 * i).normalize();
      for (const axis of ["x", "y", "z"] as const)
        expect(normal[axis]).toBeCloseTo(expected[i][axis], 6);
    }
  }
});
