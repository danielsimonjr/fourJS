import { expect, it } from "vitest";
import * as T from "three";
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

it("derives array-camera eye draw lists like r187 with shared and per-camera culling", () => {
  const scene = new Scene(),
    geometry = boxGeometry(),
    material = new UnlitMaterial();
  const reference = new T.ArrayCamera(),
    eyes = [],
    meshes = [],
    oracles = [];
  for (const x of [-3, 3]) {
    const camera = new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: 1,
        near: 0.1,
        far: 10,
      }),
      ref = new T.PerspectiveCamera(60, 1, 0.1, 10);
    camera.position.set(x, 0, 0);
    ref.position.set(x, 0, 0);
    ref.updateMatrixWorld();
    eyes.push(createFullscreenViewport(camera));
    reference.cameras.push(ref);
  }
  for (const x of [-3, 3, 25]) {
    const m = new Mesh(geometry, material),
      o = new T.Mesh(new T.BoxGeometry());
    m.position.set(x, 0, -3);
    scene.add(m);
    meshes.push(m);
    o.position.set(x, 0, -3);
    o.updateMatrixWorld();
    oracles.push(o);
  }
  const union = new FrustumArray().setFromCameras(eyes),
    expected = new T.FrustumArray().setFromArrayCamera(reference);
  resolveWorldTransforms(scene);
  const list = buildRenderList(scene, []);
  for (const separate of [false, true]) {
    reference.perCameraFrustumCulled = separate;
    for (const [i, eye] of eyes.entries()) {
      if (separate) delete eye.cullingFrustum;
      else eye.cullingFrustum = union;
      const selected = buildViewRenderList(list, eye, [], {
        frustum: union.getFrustum(i),
      });
      const ids = oracles.flatMap((o, j) =>
        expected.intersectsObject(o) &&
        (!reference.perCameraFrustumCulled ||
          expected.getFrustum(i).intersectsObject(o))
          ? [meshes[j].position.x]
          : [],
      );
      expect(selected.map((item) => item.worldMatrix.elements[12])).toEqual(
        ids,
      );
    }
  }
  geometry.dispose();
  material.dispose();
  for (const o of oracles) {
    o.geometry.dispose();
    o.material.dispose();
  }
});
