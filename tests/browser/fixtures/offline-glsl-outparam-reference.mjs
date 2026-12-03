import * as T from "three/webgpu";
import { uv } from "three/tsl";
import createShader from "./emitted.mjs";
import { shade } from "./upstream.mjs";

/** Renders the fourJS-emitted module and the r187-transpiled module for the same GLSL. */
export async function referenceOfflineOutparam(gpu) {
  const renderer = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const target = new T.RenderTarget(4, 4);
  target.texture.colorSpace = T.NoColorSpace;
  const geometry = new T.PlaneGeometry(2, 2),
    emittedMaterial = new T.MeshBasicNodeMaterial(),
    upstreamMaterial = new T.MeshBasicNodeMaterial();
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const mesh = new T.Mesh(geometry, emittedMaterial);
  scene.add(mesh);
  try {
    await renderer.init();
    const render = async (material) => {
      mesh.material = material;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      // Return tightly packed, bottom-up rows on both backends.
      const bytes = await renderer.readRenderTargetPixelsAsync(
        target,
        0,
        0,
        4,
        4,
      );
      const stride = bytes.length >= 3 * 256 + 16 ? 256 : 16;
      return Array.from({ length: 4 }, (_, row) => {
        const offset = (gpu ? 3 - row : row) * stride;
        return Array.from(bytes.subarray(offset, offset + 16));
      }).flat();
    };
    emittedMaterial.fragmentNode = createShader({});
    const emitted = await render(emittedMaterial);
    upstreamMaterial.fragmentNode = shade(uv());
    emittedMaterial.needsUpdate = upstreamMaterial.needsUpdate = true;
    return { emitted, upstream: await render(upstreamMaterial) };
  } finally {
    target.dispose();
    geometry.dispose();
    emittedMaterial.dispose();
    upstreamMaterial.dispose();
    await renderer.dispose();
  }
}
