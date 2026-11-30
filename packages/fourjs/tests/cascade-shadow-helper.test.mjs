import { expect, it } from "vitest";
import * as Three from "three";
import { CSM } from "three/addons/csm/CSM.js";
import { CSMHelper } from "three/addons/csm/CSMHelper.js";
import { Matrix4, Vector3 } from "@fourjs/math";
import { collectSceneLights, createSceneLights } from "@fourjs/render";
import {
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  resolveWorldTransform,
} from "@fourjs/scene";
import { CascadeShadowHelper } from "../src/index.js";

it("draws the r187 camera frustum and split boundaries and the native fitted shadow boxes", () => {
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
  const refcam = new Three.PerspectiveCamera(60, 1.5, 0.5, 50);
  refcam.position.set(3, 2, -1);
  refcam.rotation.y = 0.3;
  refcam.updateMatrixWorld();
  const csm = new CSM({
    camera: refcam,
    parent: new Three.Group(),
    cascades: 3,
    maxFar: 25,
    mode: "custom",
    customSplitsCallback: (count, _near, far, out) => {
      for (let i = 0; i < count; i++)
        out.push(record.shadowCascadeSplits[i] / far);
    },
  });
  const ref = new CSMHelper(csm);
  csm.update();
  ref.update();
  ref.updateMatrixWorld(true);
  const world = resolveWorldTransform(helper, new Matrix4());
  const vertex = (mesh, i) =>
    new Vector3().fromArray(mesh.geometry.positions, 3 * i).applyMatrix4(world);
  for (let i = 0; i < 8; i++) {
    const expected = new Three.Vector3()
      .fromBufferAttribute(ref.frustumLines.geometry.attributes.position, i)
      .applyMatrix4(ref.matrixWorld);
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
    const point = ref.cascadePlanes[i].getWorldPosition(new Three.Vector3());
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
  ref.dispose();
  csm.remove();
  csm.dispose();
});
