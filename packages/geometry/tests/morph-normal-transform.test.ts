import { expect, it } from "vitest";
import * as Three from "three";
import { computeMorphedAttributes } from "three/addons/utils/BufferGeometryUtils.js";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  BufferGeometry,
  CpuMorphing,
  transformGeometry,
} from "../src/index.js";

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
  const ref = new Three.BufferGeometry();
  ref.setAttribute("position", new Three.BufferAttribute(positions, 3));
  ref.setAttribute("normal", new Three.BufferAttribute(normals, 3));
  ref.morphAttributes.normal = [first, second].map(
    (stream) => new Three.BufferAttribute(stream, 3),
  );
  const mesh = new Three.Mesh(ref);
  const normalMatrix = new Three.Matrix3().getNormalMatrix(
    new Three.Matrix4().fromArray([...matrix.elements]),
  );
  for (const weights of [
    [0.3, 0.2],
    [1.25, -0.5],
    [0, 1],
  ]) {
    mesh.morphTargetInfluences = weights;
    const actual = pose.update(new Float32Array(weights)).normals!;
    const { morphedNormalAttribute } = computeMorphedAttributes(mesh) as {
      morphedNormalAttribute: Three.BufferAttribute;
    };
    for (let i = 0; i < 3; i++) {
      const normal = new Vector3().fromArray(actual, 3 * i).normalize();
      const expected = new Three.Vector3()
        .fromBufferAttribute(morphedNormalAttribute, i)
        .applyNormalMatrix(normalMatrix);
      for (const axis of ["x", "y", "z"] as const)
        expect(normal[axis]).toBeCloseTo(expected[axis], 6);
    }
  }
});
