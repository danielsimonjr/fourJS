import { expect, it } from "vitest";
import { PerspectiveCamera as ThreeCamera } from "three";
import { SunLight as ThreeSunLight } from "three/addons/lights/SunLight.js";
import { SunLight, PerspectiveCamera, Scene } from "@fourjs/scene";
import { collectSceneLights, createSceneLights } from "../src/index.js";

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
