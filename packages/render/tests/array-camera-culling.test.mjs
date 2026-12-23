import { expect, it } from "vitest";
import { boxGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  FrustumArray,
  Mesh,
  buildRenderList,
  buildViewRenderList,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("derives array-camera eye draw lists like recorded r187 with shared and per-camera culling", () => {
  const scene = new Scene(),
    geometry = boxGeometry(),
    material = new UnlitMaterial();
  const eyes = [];
  for (const x of [-3, 3]) {
    const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1,
      near: 0.1,
      far: 10,
    });
    camera.position.set(x, 0, 0);
    eyes.push(createFullscreenViewport(camera));
  }
  for (const x of [-3, 3, 25]) {
    const m = new Mesh(geometry, material);
    m.position.set(x, 0, -3);
    scene.add(m);
  }
  const union = new FrustumArray().setFromCameras(eyes);
  resolveWorldTransforms(scene);
  const list = buildRenderList(scene, []);
  for (const separate of [false, true]) {
    for (const [i, eye] of eyes.entries()) {
      if (separate) delete eye.cullingFrustum;
      else eye.cullingFrustum = union;
      const selected = buildViewRenderList(list, eye, [], {
        frustum: union.getFrustum(i),
      });
      const ids = reference(`eye ${i}, per-camera culling ${separate}`);
      expect(selected.map((item) => item.worldMatrix.elements[12])).toEqual(
        ids,
      );
    }
  }
  geometry.dispose();
  material.dispose();
});
