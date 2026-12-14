import { Path, PathStrokeSegments } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

window.pathSegmentsProbe = async (gpu) => {
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 2,
    bottom: -2,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const scene = new Scene(),
    target = new RenderTarget({ width: 128, height: 128 });
  const material = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const stroke = new PathStrokeSegments(
    new Path().moveTo(-1.5, 0).lineTo(-0.5, 0).lineTo(0.5, 0).lineTo(1.5, 0),
    0.25,
    0.01,
  );
  try {
    scene.add(camera);
    for (const part of stroke.segments)
      scene.add(new Mesh(part.geometry, material));
    resolveWorldTransforms(scene);
    const paint = async () => {
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const pixels = new Uint8Array(await renderer.readPixels(target));
      const red = (x, y) => pixels[4 * (128 * y + x)];
      // Read both reflected rows so the test is independent of target origin.
      return [
        red(32, 64),
        red(64, 64),
        red(96, 64),
        Math.max(red(96, 80), red(96, 47)),
      ];
    };
    const before = await paint();
    stroke.setEndpoint(2, 1.5, 1);
    return [before, await paint()];
  } finally {
    target.dispose();
    stroke.dispose();
    material.dispose();
    renderer.dispose();
  }
};
document.body.dataset.pathSegments = "ready";
