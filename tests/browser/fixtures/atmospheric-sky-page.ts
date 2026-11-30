import { referenceDisc } from "./sky-disc-reference.js";
import { Vector3 } from "@fourjs/math";
import {
  AtmosphericSky,
  RenderTarget,
  setCubeBackground,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
declare global {
  interface Window {
    fourAtmosphere(
      backend: "webgl" | "webgpu",
      disc?: boolean,
    ): Promise<number[][]>;
    skyDiscReference: typeof referenceDisc;
  }
}
window.skyDiscReference = referenceDisc;
window.fourAtmosphere = async (backend, disc) => {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const scene = new Scene(),
    camera = new PerspectiveCamera({
      aspect: 1,
      fieldOfView: 1,
      near: 0.1,
      far: 100,
    }),
    target = new RenderTarget({ width: 1, height: 1, format: "rgba16float" }),
    sky = new AtmosphericSky({ faceSize: 17, cloudCoverage: 0 });
  scene.add(camera);
  setCubeBackground(scene, sky.texture);
  const views = [createFullscreenViewport(camera)],
    axis = new Vector3(1, 0, 0);
  async function sample(zenith: boolean | Vector3) {
    if (zenith instanceof Vector3)
      camera.transform.rotation.setFromUnitVectors(
        new Vector3(0, 0, -1),
        zenith.normalize(),
      );
    else
      camera.transform.rotation.setFromAxisAngle(
        axis,
        zenith ? Math.PI / 2 : 0,
      );
    resolveWorldTransforms(scene);
    renderer.render(scene, views, undefined, target);
    return Array.from(new Float32Array(await renderer.readPixels(target)));
  }
  try {
    if (disc) {
      const result: number[][] = [];
      for (const strength of [0, 0.125, 0.5, 1]) {
        sky.update({ showSunDisc: strength });
        result.push(await sample(true));
      }
      return result;
    }
    const pixels = [await sample(true), await sample(false)];
    sky.update({
      sunPosition: [1, 0.1, -0.2],
      turbidity: 8,
      rayleigh: 2.5,
      mieCoefficient: 0.015,
      mieDirectionalG: 0.65,
    });
    pixels.push(await sample(false), await sample(true));
    sky.update({
      sunPosition: [0.1, -10000, -100000],
      turbidity: 2,
      rayleigh: 1,
      mieCoefficient: 0.005,
      mieDirectionalG: 0.8,
    });
    pixels.push(await sample(false));
    sky.update({ sunPosition: [0, 1, 0], showSunDisc: false });
    pixels.push(await sample(true));
    const cloud = {
      sunPosition: [1, 0.5, 0] as const,
      cloudCoverage: 0.85,
      cloudDensity: 0.65,
      cloudScale: 0.00035,
      cloudSpeed: 0.00012,
      cloudElevation: 0.6,
      showSunDisc: true,
    };
    sky.update(cloud);
    for (const time of [0, 8, 22]) {
      sky.update({ time });
      pixels.push(await sample(true));
    }
    sky.update({
      sunPosition: [0, 1, 0],
      cloudCoverage: 1,
      cloudDensity: 1,
      time: 0,
      cloudOccludesSunDisc: false,
    });
    pixels.push(await sample(true));
    sky.update({ cloudOccludesSunDisc: true });
    pixels.push(await sample(true));
    sky.update({ sunPosition: [1, 0.5, 0], time: 8 });
    pixels.push(await sample(false));
    sky.update(cloud);
    pixels.push(await sample(new Vector3(4 / 17, 1, -6 / 17)));
    return pixels;
  } finally {
    sky.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset["atmosphere"] = "ready";
