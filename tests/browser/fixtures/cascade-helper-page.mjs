import { CascadeShadowHelper } from "fourJS";
import { Vector3 } from "@fourjs/math";
import {
  collectSceneLights,
  createSceneLights,
  RenderTarget,
} from "@fourjs/render";
import {
  DirectionalLight,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";

async function inspect(gpu) {
  const canvas = document.createElement("canvas");
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(64, 64);
  const camera = new PerspectiveCamera({
    near: 1,
    far: 10,
    fieldOfView: Math.PI / 3,
  });
  camera.updateProjectionMatrix();
  const sun = new DirectionalLight({
    castShadow: true,
    shadow: { cascades: 2, cascadeDistance: 8, far: 6 },
  });
  const record = collectSceneLights(
    new Scene().add(sun),
    createSceneLights(),
    undefined,
    camera,
  );
  const helper = new CascadeShadowHelper(camera, record);
  const observer = new OrthographicCamera({
    left: -12,
    right: 12,
    top: 12,
    bottom: -12,
    near: 0.1,
    far: 60,
  });
  observer.position.set(12, 9, 12);
  observer.lookAt(new Vector3(0, 0, -3));
  observer.updateProjectionMatrix();
  const scene = new Scene().add(helper, observer),
    target = new RenderTarget({ width: 64, height: 64 });
  try {
    const frames = [];
    for (const [frustum, planes, bounds] of [
      [true, true, false],
      [true, false, false],
      [false, false, true],
      [false, false, false],
    ]) {
      helper.displayFrustum = frustum;
      helper.displayPlanes = planes;
      helper.displayShadowBounds = bounds;
      helper.updateVisibility();
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(observer), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const bytes = new Uint8Array(await renderer.readPixels(target));
      let lit = 0,
        yellow = 0;
      for (let i = 0; i < bytes.length; i += 4) {
        if (bytes[i] > 3) lit++;
        if (bytes[i] > 100 && bytes[i + 1] > 100 && bytes[i + 2] < 20) yellow++;
      }
      frames.push([lit, yellow]);
    }
    return frames;
  } finally {
    helper.dispose();
    target.dispose();
    renderer.dispose();
  }
}
window.cascadeHelperProbe = inspect;
document.body.dataset.cascadeHelper = "ready";
