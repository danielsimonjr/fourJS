import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransform,
} from "@fourjs/scene";
import { CameraHelper } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches all r187 guide vertices and five mutable color components for transformed perspective and orthographic cameras", () => {
  const r187 = recording.inOrder("camera guide vertices");
  for (const camera of [
    new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1.4,
      near: 0.5,
      far: 12,
    }),
    new OrthographicCamera({
      left: -3,
      right: 2,
      top: 1,
      bottom: -2,
      near: 0.5,
      far: 12,
    }),
  ]) {
    const parent = new Group();
    parent.add(camera);
    parent.position.set(3, -2, 1);
    parent.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.4);
    camera.position.set(2, 1, -4);
    camera.updateProjectionMatrix();
    const helper = new CameraHelper(camera);
    const helperParent = new Group();
    helperParent.position.set(-8, 5, 2);
    helperParent.add(helper);
    const mesh = helper.geometry;
    for (const [index, range] of [
      "negative-one-to-one",
      "zero-to-one",
      "reversed-zero-to-one",
    ].entries()) {
      camera.zoom = 1 + index * 0.2;
      camera.far = 12 + index;
      camera.setViewOffset(300, 200, 30, 20, 210, 160);
      camera.updateProjectionMatrix(range);
      helper.update();
      expect(helper.geometry).toBe(mesh);
      expect(mesh.vertexCount).toBe(r187("count"));
      if (index === 1) {
        const palette = [
          [1, 0.1, 0],
          [0.4, 0.2, 0.3],
          [0.6, 0.3, 0.5],
          [0, 0.9, 0.4],
          [0.2, 0.3, 0.4],
        ];
        helper.setColors(...palette);
      }
      const world = resolveWorldTransform(helper);
      const { points, colors } = r187("guide");
      for (let i = 0; i < mesh.vertexCount; i++) {
        const a = new Vector3()
          .fromArray(mesh.positions, 3 * i)
          .applyMatrix4(world);
        const b = new Vector3().fromArray(points, 3 * i);
        expect(a.distanceTo(b)).toBeLessThan(0.0001);
        expect([...mesh.colors.slice(i * 4, i * 4 + 3)]).toEqual([
          ...colors.slice(i * 3, i * 3 + 3),
        ]);
      }
    }
    helper.dispose();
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
