import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Rectangle2 } from "@fourjs/math";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Exposes sub-binary16 radiance differences via ordinary filtering and exact shader texel loads. */
async function sampleFloat32(
  backend: "webgl" | "webgpu",
  mode: "load" | "linear" | "mipmap",
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  renderer.resize(1, 1);
  const scale = mode === "load" ? 1 : 2;
  const data = Float32Array.of(
    1 + scale * 2 ** -16,
    1 + scale * 2 ** -17,
    1 + scale * 2 ** -18,
    1,
    1,
    1,
    1,
    1,
  );
  const tex = new Texture({
    width: 2,
    height: 1,
    format: "rgba32float",
    data,
    filter: mode === "load" ? "nearest" : "linear",
    mipmaps: mode === "mipmap",
  });
  const target = new RenderTarget({ width: 1, height: 1 }),
    geometry = planeGeometry({ width: 2, height: 2 });
  const graph = new NodeMaterialBuilder();
  const value =
    mode === "load"
      ? graph.loadTexel("image", [0, 0])
      : graph.sampler("image", [0.5, 0.5]).level(mode === "mipmap" ? 1 : 0);
  graph.output.color = value.subtract(1).multiply(65536).add([0, 0, 0, 1]);
  const material = graph.build();
  material.setTexture("image", tex);
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 2;
  scene.add(camera, new Mesh(geometry, material));
  resolveWorldTransforms(scene);
  const out: number[][] = [];
  try {
    for (let i = 0; i < 2; i++) {
      if (i) {
        data.set([
          1 + scale * 2 ** -18,
          1 + scale * 2 ** -16,
          1 + scale * 2 ** -17,
          1,
        ]);
        tex.markDirty(new Rectangle2(0, 0, 1, 1));
      }
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      out.push(Array.from(new Uint8Array(await renderer.readPixels(target))));
    }
    return out;
  } finally {
    tex.dispose();
    target.dispose();
    geometry.dispose();
    material.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    sampleFloat32: typeof sampleFloat32;
  }
}
window.sampleFloat32 = sampleFloat32;
document.body.dataset.float32Texture = "ready";
