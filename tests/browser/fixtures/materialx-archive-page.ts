import { sampledSwatch } from "./materialx-sampled-swatch.js";
import { vectorSwatches } from "./materialx-vector-swatches.js";
import { createMaterialXLoader } from "@fourjs/assets";
import { instantiateMaterialXSurface } from "fourJS";
import { MaterialXLoader } from "three/addons/loaders/MaterialXLoader.js";
import { Texture, Mesh, RenderTarget } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";

async function probe(gpu: boolean, bytes: number[]) {
  const buffer = Uint8Array.from(bytes),
    ref = new MaterialXLoader();
  const expected = ref.parseBuffer(buffer, "swatch.mtlx.zip");
  const asset = await createMaterialXLoader().load(
    new Response(buffer),
    "swatch.mtlx.zip",
  );
  const surface = asset.materials[0],
    image = surface.images!.get("emission_color")!;
  const png = await image.readBytes!();
  const bitmap = await createImageBitmap(
    new Blob([Uint8Array.from(png)], { type: "image/png" }),
  );
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const texture = new Texture({
    width: canvas.width,
    height: canvas.height,
    data: new Uint8Array(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    ),
    filter: "nearest",
    colorSpace: "srgb",
  });
  const material = instantiateMaterialXSurface(surface, () => texture),
    geometry = planeGeometry({ width: 2, height: 2 }),
    mesh = new Mesh(geometry, material),
    scene = new Scene();
  scene.add(mesh);
  resolveWorldTransforms(scene);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  registerStandardPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 2, height: 1 });
  try {
    renderer.render(
      scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    const pixels = Array.from(
      new Uint8Array(await renderer.readPixels(target)),
    );
    const renderSwatch: Parameters<typeof sampledSwatch>[1] = async (graph) => {
      const quad = planeGeometry({ width: 2, height: 2 });
      quad.uvs1 = quad.uvs!.map((v, i) => (i % 2 === 0 ? 1 - v : v));
      const m = new Mesh(quad, graph),
        graphScene = new Scene();
      try {
        graphScene.add(m);
        resolveWorldTransforms(graphScene);
        renderer.render(
          graphScene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        return Array.from(new Uint8Array(await renderer.readPixels(target)));
      } finally {
        m.dispose();
        quad.dispose();
      }
    };
    const sampled = await sampledSwatch(gpu, renderSwatch);
    const packed = await sampledSwatch(gpu, renderSwatch, true);
    return {
      materials: Object.keys(expected.materials),
      pixels,
      sampled,
      separate: await sampledSwatch(gpu, renderSwatch, "separate"),
      packed,
    };
  } finally {
    renderer.dispose();
    target.dispose();
    material.dispose();
    geometry.dispose();
    texture.dispose();
    mesh.dispose();
    ref.dispose();
  }
}
declare global {
  interface Window {
    materialXArchiveProbe: typeof probe;
    materialXVectorProbe: typeof vectorSwatches;
  }
}
window.materialXArchiveProbe = probe;
window.materialXVectorProbe = vectorSwatches;
document.body.dataset.materialxArchive = "ready";
