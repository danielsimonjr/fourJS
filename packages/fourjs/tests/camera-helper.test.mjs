import { expect, it } from "vitest";
import * as T from "three";
import { Vector3 } from "@fourjs/math";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransform,
} from "@fourjs/scene";
import { CameraHelper } from "../src/index.js";

it("matches all r187 guide vertices and five mutable color components for transformed perspective and orthographic cameras", () => {
  for (const [camera, reference] of [
    [
      new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: 1.4,
        near: 0.5,
        far: 12,
      }),
      new T.PerspectiveCamera(60, 1.4, 0.5, 12),
    ],
    [
      new OrthographicCamera({
        left: -3,
        right: 2,
        top: 1,
        bottom: -2,
        near: 0.5,
        far: 12,
      }),
      new T.OrthographicCamera(-3, 2, 1, -2, 0.5, 12),
    ],
  ]) {
    const parent = new Group(),
      rp = new T.Group();
    parent.add(camera);
    rp.add(reference);
    parent.position.set(3, -2, 1);
    rp.position.set(3, -2, 1);
    parent.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.4);
    rp.rotation.y = 0.4;
    camera.position.set(2, 1, -4);
    reference.position.set(2, 1, -4);
    camera.updateProjectionMatrix();
    const helper = new CameraHelper(camera),
      oracle = new T.CameraHelper(reference);
    const helperParent = new Group();
    helperParent.position.set(-8, 5, 2);
    helperParent.add(helper);
    const mesh = helper.geometry;
    for (const [index, range] of [
      "negative-one-to-one",
      "zero-to-one",
      "reversed-zero-to-one",
    ].entries()) {
      camera.zoom = reference.zoom = 1 + index * 0.2;
      camera.far = reference.far = 12 + index;
      camera.setViewOffset(300, 200, 30, 20, 210, 160);
      reference.setViewOffset(300, 200, 30, 20, 210, 160);
      camera.updateProjectionMatrix(range);
      reference.coordinateSystem = index
        ? T.WebGPUCoordinateSystem
        : T.WebGLCoordinateSystem;
      reference._reversedDepth = index === 2;
      reference.updateProjectionMatrix();
      reference.updateWorldMatrix(true, false);
      oracle.update();
      oracle.updateMatrixWorld(true);
      helper.update();
      expect(helper.geometry).toBe(mesh);
      const colors = oracle.geometry.attributes.color,
        positions = oracle.geometry.attributes.position;
      expect(mesh.vertexCount).toBe(positions.count);
      if (index === 1) {
        const palette = [
          [1, 0.1, 0],
          [0.4, 0.2, 0.3],
          [0.6, 0.3, 0.5],
          [0, 0.9, 0.4],
          [0.2, 0.3, 0.4],
        ];
        helper.setColors(...palette);
        oracle.setColors(...palette.map((rgb) => new T.Color(...rgb)));
      }
      const world = resolveWorldTransform(helper);
      for (let i = 0; i < positions.count; i++) {
        const a = new Vector3()
          .fromArray(mesh.positions, 3 * i)
          .applyMatrix4(world);
        const b = new T.Vector3()
          .fromBufferAttribute(positions, i)
          .applyMatrix4(oracle.matrixWorld);
        expect(a.distanceTo(new Vector3(b.x, b.y, b.z))).toBeLessThan(0.0001);
        expect([...mesh.colors.slice(i * 4, i * 4 + 3)]).toEqual([
          ...colors.array.slice(i * 3, i * 3 + 3),
        ]);
      }
    }
    helper.dispose();
    oracle.dispose();
    expect(mesh.disposed).toBe(true);
    expect(helper.material.disposed).toBe(true);
  }
});
it("clips infinite far guides to the requested distance and retains the last finite update on error", () => {
  const camera = new PerspectiveCamera({ near: 0.5, far: Infinity });
  camera.updateProjectionMatrix();
  const helper = new CameraHelper(camera, 40);
  expect(helper.geometry.positions[8 * 3 + 2]).toBeCloseTo(-40, 5);
  const before = helper.geometry.positions.slice();
  for (const limit of [0.25, NaN, undefined]) {
    helper.farDistance = limit;
    expect(() => helper.update()).toThrow(RangeError);
    expect(helper.geometry.positions).toEqual(before);
  }
});
