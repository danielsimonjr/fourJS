import { Path } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { PathShape, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

// 20 pixels per unit, with the origin and both horizontal edges on pixel centres.
window.pathFringeProbe = async (gpu) => {
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const camera = new OrthographicCamera({
    left: -1.575,
    right: 1.575,
    top: 1.575,
    bottom: -1.575,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const scene = new Scene(),
    target = new RenderTarget({ width: 63, height: 63 });
  const material = new UnlitMaterial({ vertexColors: true, transparent: true });
  const shape = new PathShape({
    path: new Path()
      .moveTo(-0.5, -0.5)
      .lineTo(0.5, -0.5)
      .lineTo(0.5, 0.5)
      .lineTo(-0.5, 0.5)
      .close(),
    fill: { kind: "solid", color: [1, 0, 0, 1] },
    material,
    fringeWidth: 1 / 20,
  });
  try {
    scene.add(camera, shape);
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const pixels = new Uint8Array(await renderer.readPixels(target));
    return Array.from({ length: 63 }, (_, i) => pixels[4 * (63 * i + 31)]);
  } finally {
    target.dispose();
    shape.dispose();
    material.dispose();
    renderer.dispose();
  }
};
document.body.dataset.pathFringe = "ready";
