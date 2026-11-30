import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  Texture,
  TextureSliceTarget,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  renderWebglTextureSlice,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  renderWebgpuTextureSlice,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 16, height: 16 });
  const tex = new Texture({
    width: 16,
    height: 16,
    dimension: "array",
    depth: 2,
    mipmaps: true,
    filter: "nearest",
  });
  const cam = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  cam.position.z = 2;
  const scene = new Scene();
  scene.add(cam);
  resolveWorldTransforms(scene);
  const viewport = createFullscreenViewport(cam);
  const geo = planeGeometry({ width: 2, height: 2 });
  try {
    const colors: [number, number, number, number][] = [
      [1, 0, 0, 1],
      [0, 1, 0, 1],
      [0, 0, 1, 1],
      [1, 1, 0, 1],
    ];
    for (const layer of [0, 1])
      for (const [mipLevel, baseColor] of colors.entries()) {
        const clearColor =
          layer === 0 ? baseColor : colors[(mipLevel + 1) % colors.length];
        const slice = new TextureSliceTarget({
          texture: tex,
          mipLevel,
          layer,
        });
        const views = [{ ...viewport, clearColor }];
        if (renderer instanceof WebglRenderer)
          renderWebglTextureSlice(renderer, scene, views, slice);
        else renderWebgpuTextureSlice(renderer, scene, views, slice);
        slice.dispose();
      }
    const pixels: number[][] = [];
    for (const choice of [
      "implicit",
      "level",
      "bias",
      "grad-base",
      "grad-coarse",
      "grad-layer",
      "grad-derivatives",
      "vertex-base",
      "vertex-coarse",
    ] as const) {
      const b = new NodeMaterialBuilder();
      const sample = b.texture(
        tex,
        b.vec3(b.uv(), choice === "grad-layer" ? 1 : 0),
      );
      if (choice === "vertex-base" || choice === "vertex-coarse") {
        b.output.color = b.vec4(1, 1, 1, 1);
        // Level two is blue. Use blue to move the quad entirely right of center.
        b.output.positionOffset = b.vec3(
          sample
            .level(choice === "vertex-base" ? 0 : 2)
            .swizzle("z")
            .multiply(2),
          0,
          0,
        );
      } else if (choice === "grad-derivatives") {
        const scaled = b.uv().multiply(2);
        b.output.color = sample.grad(scaled.dFdx(), scaled.dFdy());
      } else if (
        choice === "grad-base" ||
        choice === "grad-coarse" ||
        choice === "grad-layer"
      ) {
        const step = choice === "grad-base" ? 1 / 16 : 4 / 16;
        b.output.color = sample.grad([step, 0], [0, step]);
      } else
        b.output.color =
          choice === "implicit"
            ? sample
            : choice === "level"
              ? sample.level(1)
              : sample.bias(2);
      const material = b.build();
      const mesh = new Mesh(geo, material);
      scene.add(mesh);
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [{ ...viewport, clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const raw = new Uint8Array(await renderer.readPixels(target));
      pixels.push(
        Array.from(raw.slice((8 * 16 + 8) * 4, (8 * 16 + 8) * 4 + 4)),
      );
      scene.remove(mesh);
      material.dispose();
    }
    return pixels;
  } finally {
    geo.dispose();
    tex.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    shaderLodProbe: typeof probe;
  }
}
window.shaderLodProbe = probe;
document.body.dataset.shaderLod = "ready";
