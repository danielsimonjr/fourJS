import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  BufferGeometry,
  CpuMorphing,
  transformGeometry,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
