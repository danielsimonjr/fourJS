import { decodeUltraHdrJpeg } from "./ultra-hdr-jpeg.js";
import { createUltraHdrLoader } from "@fourjs/assets";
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

/** Decodes both component JPEGs and samples the native half-float material texture. */
export async function probeUltraHdr(
  backend: "webgl" | "webgpu",
  bytes: number[],
  displayBoost?: number,
) {
  const source = await createUltraHdrLoader({
    displayBoost,
    decodeJpeg: decodeUltraHdrJpeg,
  }).load(new Response(Uint8Array.from(bytes)), "patches.jpg");
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const { width, height } = source;
  renderer.resize(width, height);
  const target = new RenderTarget({ width, height, format: "rgba16float" }),
    texture = new Texture({ ...source, filter: "nearest" }),
    geometry = planeGeometry({ width: 2, height: 2 }),
    material = new UnlitMaterial({ map: texture });
  try {
    const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
    camera.position.z = 2;
    const scene = new Scene();
    scene.add(camera, new Mesh(geometry, material));
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    const out = new Float32Array(await renderer.readPixels(target));
    return [
      [8, 4],
      [24, 4],
      [8, 12],
      [24, 12],
    ].map(([x, y]) =>
      Array.from(out.slice(4 * (y * width + x), 4 * (y * width + x) + 3)),
    );
  } finally {
    for (const resource of [material, geometry, texture, target, renderer])
      resource.dispose();
  }
}
