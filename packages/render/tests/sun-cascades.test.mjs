import { CSM } from "three/addons/csm/CSM.js";
import { expect, it } from "vitest";
import { Group as ThreeGroup, PerspectiveCamera as ThreeCamera } from "three";
import { SunLight as ThreeSunLight } from "three/addons/lights/SunLight.js";
import { SunLight, PerspectiveCamera, Scene } from "@fourjs/scene";
import {
  collectSceneLights,
  createSceneLights,
  computeCascadeSplits,
} from "../src/index.js";

it("matches the r187 camera-dependent sunlight split depths and atlas dimensions", () => {
  const scene = new Scene();
  const sun = new SunLight({ castShadow: true });
  scene.add(sun);
  const reference = new ThreeSunLight();
  reference.position.set(3, 6, 2);
  reference.updateMatrixWorld();
  sun.position.set(3, 6, 2);
  for (const [near, far] of [
    [0.1, 100],
    [3, 700],
    [15, 60],
  ]) {
    const camera = new PerspectiveCamera({
      near,
      far,
      aspect: 1.5,
      fieldOfView: Math.PI / 3,
    });
    camera.updateProjectionMatrix();
    const upstreamCamera = new ThreeCamera(60, 1.5, near, far);
    reference.shadow.updateMatrices(reference, upstreamCamera);
    const lights = collectSceneLights(
      scene,
      createSceneLights(),
      undefined,
      camera,
    );
    expect(lights.shadowCascadeCount).toBe(reference.shadow.getViewportCount());
    const extents = reference.shadow.getFrameExtents();
    expect([lights.shadowAtlasWidth, lights.shadowAtlasHeight]).toEqual([
      extents.x * reference.shadow.mapSize.x,
      extents.y * reference.shadow.mapSize.y,
    ]);
    for (let i = 0; i < lights.shadowCascadeCount; i++) {
      expect(lights.shadowCascadeSplits[i]).toBeCloseTo(
        reference.shadow._cascadeData[i].y,
        4,
      );
    }
  }
  reference.dispose();
});

it.each([
  ["uniform", 0],
  ["logarithmic", 1],
  ["practical", 0.5],
])(
  "tracks r187 CSM %s splits when the camera and shadow range change",
  (mode, lambda) => {
    const camera = new ThreeCamera(60, 1.5, 1, 120);
    const csm = new CSM({
      camera,
      parent: new ThreeGroup(),
      mode,
      cascades: 3,
      maxFar: 100,
    });
    const splits = new Float32Array(4);
    for (const [near, far] of [
      [1, 120],
      [0.5, 50],
      [5, 500],
    ]) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
      csm.updateFrustums();
      const end = Math.min(far, csm.maxFar);
      computeCascadeSplits(near, end, 3, lambda, splits);
      expect(csm.breaks).toHaveLength(3);
      csm.breaks.forEach((fraction, i) =>
        expect(splits[i]).toBeCloseTo(fraction * end, 4),
      );
    }
    csm.remove();
    csm.dispose();
  },
);
