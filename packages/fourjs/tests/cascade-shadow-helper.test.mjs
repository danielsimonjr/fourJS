import { expect, it } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import { collectSceneLights, createSceneLights } from "@fourjs/render";
import {
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  resolveWorldTransform,
} from "@fourjs/scene";
import { CascadeShadowHelper } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("draws the r187 camera frustum and split boundaries and the native fitted shadow boxes", () => {
  const r187 = recording.inOrder("draws camera frustum and split boundaries");

  const scene = new Scene(),
    camera = new PerspectiveCamera({
      near: 0.5,
      far: 50,
      aspect: 1.5,
      fieldOfView: Math.PI / 3,
    });
  camera.position.set(3, 2, -1);
  camera.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.3);
  camera.updateProjectionMatrix();
  const sun = new DirectionalLight({
    castShadow: true,
    shadow: { cascades: 3, cascadeDistance: 25 },
  });
  scene.add(camera, sun);
  const record = collectSceneLights(
    scene,
    createSceneLights(),
    undefined,
    camera,
  );
  const helper = new CascadeShadowHelper(camera, record);
  helper.position.set(-3, 1, 2);
  helper.scale.set(2, 0.5, 1);
  helper.update();
  const world = resolveWorldTransform(helper, new Matrix4());
  const vertex = (mesh, i) =>
    new Vector3().fromArray(mesh.geometry.positions, 3 * i).applyMatrix4(world);
  for (let i = 0; i < 8; i++) {
    const expected = r187("expected");
    expect(
      vertex(helper.frustumLines, i).distanceTo(
        new Vector3(expected.x, expected.y, expected.z),
      ),
    ).toBeLessThan(0.0001);
  }
  for (let i = 0; i < 3; i++) {
    const center = new Vector3();
    for (let j = 0; j < 4; j++)
      center.add(vertex(helper.cascadePlanes, i * 4 + j));
    center.multiplyScalar(0.25);
    const point = r187("point");
    expect(
      center.distanceTo(new Vector3(point.x, point.y, point.z)),
    ).toBeLessThan(0.0001);
    for (let j = 0; j < 8; j++) {
      const p = vertex(helper.shadowLines, i * 8 + j).applyMatrix4(
        record.shadowTileMatrices[i],
      );
      for (const v of [p.x, p.y, p.z]) expect(Math.abs(v)).toBeCloseTo(1, 4);
    }
  }
  helper.displayPlanes = false;
  helper.updateVisibility();
  expect(helper.cascadePlanes.visible).toBe(false);
  expect(helper.cascadeLines.visible).toBe(true);
  helper.displayFrustum = false;
  helper.updateVisibility();
  expect(helper.shadowLines.visible).toBe(true);
  expect(helper.frustumLines.visible).toBe(false);
  sun.shadow.cascades = 1;
  collectSceneLights(scene, record, undefined, camera);
  helper.update();
  expect(helper.shadowLines.geometry.drawRange.count).toBe(24);
  sun.castShadow = false;
  collectSceneLights(scene, record, undefined, camera);
  helper.update();
  expect(helper.shadowLines.visible).toBe(false);
  helper.scale.set(0, 1, 1);
  expect(() => helper.update()).toThrow(/invertible/);
  helper.dispose();
  expect(helper.shadowLines.geometry.disposed).toBe(true);
  expect(helper.cascadePlanes.material.disposed).toBe(true);
});
