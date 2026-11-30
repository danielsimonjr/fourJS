import { createJxlLoader, type JxlLoaderOptions } from "@fourjs/assets/jxl";
import { decodeFloat16 } from "@fourjs/core";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Decodes a real HDR JPEG XL, uploads it as a linear texture and samples all four texel centers. */
async function probeJxl(
  bytes: number[],
  decoder: JxlLoaderOptions["decoder"],
  backend?: "webgl" | "webgpu",
) {
  const source = await createJxlLoader({ decoder }).load(
    new Response(Uint8Array.from(bytes)),
    "image.jxl",
  );
  if (!backend)
    return Array.from(new Uint16Array(source.data.buffer), decodeFloat16);
  const texture = new Texture(source),
    geo = planeGeometry({ width: 2, height: 2 }),
    mat = new UnlitMaterial({ map: texture });
  const target = new RenderTarget({
      width: 2,
      height: 2,
      format: "rgba16float",
    }),
    renderer = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 2;
    await renderer.initialize({ canvas });
    const scene = new Scene(),
      camera = new OrthographicCamera({
        left: -1,
        right: 1,
        top: 1,
        bottom: -1,
        near: 0.1,
        far: 10,
      });
    camera.position.z = 2;
    camera.updateProjectionMatrix();
    scene.add(camera, new Mesh(geo, mat));
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    return Array.from(new Float32Array(await renderer.readPixels(target)));
  } finally {
    renderer.dispose();
    geo.dispose();
    mat.dispose();
    texture.dispose();
    target.dispose();
  }
}
declare global {
  interface Window {
    probeJxl: typeof probeJxl;
  }
}
window.probeJxl = probeJxl;
