import { expect, it } from "vitest";
import * as T from "three";
import { ClippingGroup as ThreeClippingGroup } from "three/webgpu";
import ClippingContext from "three/src/renderers/common/ClippingContext.js";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Vector3, Plane } from "@fourjs/math";
import {
  PerspectiveCamera,
  Scene,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  CubeCamera,
  ClippingGroup,
  Mesh,
  buildRenderList,
} from "../src/index.js";

it("matches r187 Camera aim and inverse world transform with scale removal enabled", () => {
  const reference = new T.Camera();
  const native = new PerspectiveCamera();
  native.ignoreViewScale = true;
  for (const ratio of [1, 3]) {
    reference.position.set(0.5, 2, 4);
    native.position.set(0.5, 2, 4);
    reference.scale.set(ratio, 1, 2);
    native.scale.set(ratio, 1, 2);
    reference.lookAt(-1, ratio, 0);
    native.lookAt(new Vector3(-1, ratio, 0));
    reference.updateMatrixWorld();
    native.updateViewMatrix();
    const aim = reference.getWorldDirection(new T.Vector3()).toArray();
    native
      .getWorldDirection(new Vector3())
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(aim[i], 6));
    reference.matrixWorldInverse.elements.forEach((v, i) =>
      expect(native.viewMatrix.elements[i]).toBeCloseTo(v, 6),
    );
  }
});

it("matches r187 CubeCamera WebGL projections for off-center points on all six faces", () => {
  const native = new CubeCamera({ near: 0.25, far: 19, size: 1 });
  const target = new T.WebGLCubeRenderTarget(1);
  const reference = new T.CubeCamera(0.25, 19, target);
  reference.coordinateSystem = T.WebGLCoordinateSystem;
  reference.updateCoordinateSystem();
  try {
    // r187 uses negative FOV and the opposite up axis. Compare final NDC,
    // since the intermediate face view and projection matrices both differ.
    for (const x of [0, 3]) {
      native.position.set(x, 1.5, -2);
      reference.position.set(x, 1.5, -2);
      reference.updateMatrixWorld(true);
      for (const [i, face] of native.cameras.entries()) {
        face.updateViewMatrix();
        const ref = reference.children[i];
        const world = ref.localToWorld(new T.Vector3(0.2, -0.7, -3));
        const actual = new Vector3(...world.toArray())
          .applyMatrix4(face.viewMatrix)
          .applyProjection(face.projectionMatrix);
        const expected = world.project(ref);
        for (const axis of ["x", "y", "z"])
          expect(actual[axis]).toBeCloseTo(expected[axis], 6);
      }
    }
  } finally {
    native.dispose();
    target.dispose();
  }
});

it("matches r187 ClippingGroup plane rejection for color and shadow draws", () => {
  const reference = new ThreeClippingGroup();
  const group = new ClippingGroup();
  const positions = [-1, -1, 0, -1, 2, 0, 2, -1, 0, 2, 2, 0, 0, 0, 0];
  const geometry = new BufferGeometry({
    mode: "points",
    positions: Float32Array.from(positions),
  });
  const material = new UnlitMaterial();
  const scene = new Scene();
  group.add(new Mesh(geometry, material));
  scene.add(group);
  resolveWorldTransforms(scene);
  const rScene = new T.Scene(),
    camera = new T.Camera();
  camera.position.set(2, 3, 5);
  camera.updateMatrixWorld();
  try {
    for (const normal of [
      [1, 0, 0],
      [0, 1, 0],
    ]) {
      reference.clippingPlanes.push(new T.Plane(new T.Vector3(...normal), 0));
      group.clippingPlanes.push(new Plane(new Vector3(...normal), 0));
    }
    for (const intersection of [false, true])
      for (const shadows of [false, true]) {
        group.clipIntersection = reference.clipIntersection = intersection;
        group.clipShadows = reference.clipShadows = shadows;
        const item = buildRenderList(scene, [])[0];
        for (const shadowPass of [false, true]) {
          rScene.overrideMaterial = shadowPass
            ? { isShadowPassMaterial: true }
            : null;
          const context = new ClippingContext();
          context.updateGlobal(rScene, camera);
          const planes = context.getGroupContext(reference);
          const expected = [];
          for (let i = 0; i < positions.length; i += 3) {
            const p = new T.Vector3()
              .fromArray(positions, i)
              .applyMatrix4(camera.matrixWorldInverse);
            const outside = (v) => p.x * v.x + p.y * v.y + p.z * v.z > v.w;
            if (planes.unionPlanes.some(outside)) continue;
            if (
              planes.intersectionPlanes.length &&
              planes.intersectionPlanes.every(outside)
            )
              continue;
            expected.push(...positions.slice(i, i + 3));
          }
          const draw = shadowPass ? (item.shadowDraw ?? item) : item;
          expect(Array.from(draw.geometry.positions)).toEqual(expected);
        }
      }
  } finally {
    group.dispose();
    material.dispose();
    geometry.dispose();
  }
});
