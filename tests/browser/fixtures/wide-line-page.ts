import { wideLineGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Returns observed raster thickness for horizontal lines at two camera depths. */
export async function probeWideLines(backend: "webgl" | "webgpu") {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const target = new RenderTarget({ width: 64, height: 64 });
  const scene = new Scene(),
    camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: 1,
      near: 1,
      far: 20,
    });
  camera.updateProjectionMatrix();
  const options = {
    clipFromLocal: camera.projectionMatrix,
    viewportWidth: 64,
    viewportHeight: 64,
    width: 8,
  };
  const build = (depth: number, y: number) =>
    wideLineGeometry(
      [
        { x: -depth / 2, y, z: -depth },
        { x: depth / 2, y, z: -depth },
      ],
      options,
    );
  const near = build(2, 0.75),
    far = build(8, -3),
    red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    green = new UnlitMaterial({ color: [0, 1, 0, 1] });
  try {
    scene.add(camera, new Mesh(near, red), new Mesh(far, green));
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    let r = 0,
      g = 0;
    for (let y = 0; y < 64; y++) {
      const i = 4 * (y * 64 + 32);
      if (bytes[i] > 200) r++;
      if (bytes[i + 1] > 200) g++;
    }
    return [r, g];
  } finally {
    near.dispose();
    far.dispose();
    green.dispose();
    red.dispose();
    target.dispose();
    renderer.dispose();
  }
}
