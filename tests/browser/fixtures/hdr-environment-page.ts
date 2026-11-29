import { createRgbeLoader, equirectangularToCube } from "@fourjs/assets";
import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import {
  createRadianceCube,
  Renderable,
  RenderTarget,
  setEnvironmentLight,
  setCubeBackground,
} from "@fourjs/render";
import {
  registerEffectPipeline,
  registerStandardPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourHdrCubeProbe?: (backend: "webgl" | "webgpu") => Promise<number[][]>;
  }
}
window.fourHdrCubeProbe = async (backend) => {
  registerStandardPipeline();
  registerEffectPipeline();
  const header = new TextEncoder().encode(
    "#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n",
  );
  const image = new Uint8Array(header.length + 32);
  image.set(header);
  for (let i = 0; i < 8; i++)
    image.set([255, 128, 0, 130], header.length + 4 * i);
  const decoded = await createRgbeLoader().load(
    new Response(image.buffer),
    "environment.hdr",
  );
  const cube = createRadianceCube(
    equirectangularToCube(decoded, { faceSize: 2 }),
    { mipmaps: true },
  );
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  const geo = planeGeometry({ width: 1, height: 1 });
  const material = new StandardMaterial({
    baseColor: [1, 1, 1, 1],
    metalness: 1,
    roughness: 0,
  });
  const target = new RenderTarget({
    width: 8,
    height: 8,
    format: "rgba16float",
  });
  const output = new RenderTarget({ width: 8, height: 8, colorSpace: "srgb" });
  scene.add(camera, new Renderable(geo, material));
  const views = [createFullscreenViewport(camera)];
  setCubeBackground(scene, cube);
  setEnvironmentLight(scene, cube);
  const result: number[][] = [];
  async function frame(): Promise<void> {
    resolveWorldTransforms(scene);
    renderer.render(scene, views, undefined, target);
    const floats = new Float32Array(await renderer.readPixels(target));
    for (const start of [0, (4 * 8 + 4) * 4])
      result.push(Array.from(floats.subarray(start, start + 4)));
  }
  try {
    await frame();
    material.metalness = 0;
    material.roughness = 1;
    material.ior = 1;
    setEnvironmentLight(scene, cube, 0.5);
    await frame();
    renderer.renderEffect({
      kind: "effect",
      source: target.colorTexture,
      target: output,
      effect: {
        kind: "output-transform",
        toneMapping: "reinhard",
        exposure: 1,
      },
    });
    result.push(
      Array.from(new Uint8Array(await renderer.readPixels(output)).slice(0, 4)),
    );
    return result;
  } finally {
    renderer.dispose();
    target.dispose();
    output.dispose();
    material.dispose();
    geo.dispose();
    cube.dispose();
  }
};
document.body.dataset["hdrCube"] = "ready";
