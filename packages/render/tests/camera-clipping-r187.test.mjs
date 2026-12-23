import { expect, it } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches recorded r187 Camera aim and inverse world transform with scale removal enabled", () => {
  const native = new PerspectiveCamera();
  native.ignoreViewScale = true;
  for (const ratio of [1, 3]) {
    native.position.set(0.5, 2, 4);
    native.scale.set(ratio, 1, 2);
    native.lookAt(new Vector3(-1, ratio, 0));
    native.updateViewMatrix();
    const { aim, viewMatrix } = reference(`camera with x scale ${ratio}`);
    native
      .getWorldDirection(new Vector3())
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(aim[i], 6));
    viewMatrix.forEach((v, i) =>
      expect(native.viewMatrix.elements[i]).toBeCloseTo(v, 6),
    );
  }
});

it("matches recorded r187 CubeCamera WebGL projections for off-center points on all six faces", () => {
  const native = new CubeCamera({ near: 0.25, far: 19, size: 1 });
  try {
    // r187 uses negative FOV and the opposite up axis. Compare final NDC,
    // since the intermediate face view and projection matrices both differ.
    for (const x of [0, 3]) {
      native.position.set(x, 1.5, -2);
      const faces = reference(`cube camera at x ${x}`);
      for (const [i, face] of native.cameras.entries()) {
        face.updateViewMatrix();
        const { point, ndc } = faces[i];
        const actual = new Vector3(...point)
          .applyMatrix4(face.viewMatrix)
          .applyProjection(face.projectionMatrix);
        actual.toArray().forEach((v, k) => expect(v).toBeCloseTo(ndc[k], 6));
      }
    }
  } finally {
    native.dispose();
  }
});

it("matches recorded r187 ClippingGroup plane rejection for color and shadow draws", () => {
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
  try {
    for (const normal of [
      [1, 0, 0],
      [0, 1, 0],
    ]) {
      group.clippingPlanes.push(new Plane(new Vector3(...normal), 0));
    }
    for (const intersection of [false, true])
      for (const shadows of [false, true]) {
        group.clipIntersection = intersection;
        group.clipShadows = shadows;
        const item = buildRenderList(scene, [])[0];
        for (const shadowPass of [false, true]) {
          const pass = shadowPass ? "shadow" : "color";
          const expected = reference(
            `${pass} pass, intersection ${intersection}, shadows ${shadows}`,
          );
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
