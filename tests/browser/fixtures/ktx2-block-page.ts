import { registerExtendedTextureFormats } from "@fourjs/core";
import { createKtx2BlockLoader } from "@fourjs/assets";
import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";

async function probe(backend: "webgl" | "webgpu") {
  registerExtendedTextureFormats();
  if (backend === "webgl") registerStandardPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  try {
    const supportedFormats = renderer.capabilities.compressedTextureFormats;
    if (!supportedFormats?.includes("astc-4x4-unorm")) return null;
    const source = new URL(
      "../../../packages/assets/tests/fixtures/ktx2-raw/array-cube-astc.ktx2",
      import.meta.url,
    );
    const asset = await createKtx2BlockLoader({
      supportedFormats,
      face: 3,
      layer: 1,
    }).load(await fetch(source), source.href);
    const texture = new Texture({
      ...asset,
      filter: "nearest",
      minFilter: "nearest-mipmap-nearest",
    });
    const material = new StandardMaterial({
      unlit: true,
      map: texture,
      textureTransforms: { map: asset.uvTransform },
    });
    const geometry = planeGeometry({ width: 2, height: 2 }),
      camera = new OrthographicCamera({
        left: -1,
        right: 1,
        bottom: -1,
        top: 1,
        near: 0.1,
        far: 10,
      }),
      scene = new Scene();
    camera.position.z = 2;
    scene.add(camera, new Mesh(geometry, material));
    resolveWorldTransforms(scene);
    const pixels: number[][] = [];
    for (const size of [8, 1]) {
      const target = new RenderTarget({ width: size, height: size });
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      const bytes = new Uint8Array(await renderer.readPixels(target));
      for (const i of size === 8 ? [0, 7, 56, 63] : [0])
        pixels.push(Array.from(bytes.subarray(i * 4, i * 4 + 4)));
      target.dispose();
    }
    geometry.dispose();
    material.dispose();
    texture.dispose();
    return pixels;
  } finally {
    renderer.dispose();
  }
}

declare global {
  interface Window {
    fourKtxBlocks: typeof probe;
  }
}
window.fourKtxBlocks = probe;
document.body.dataset.ktxBlocks = "ready";
