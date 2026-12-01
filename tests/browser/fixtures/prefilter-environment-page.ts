import {
  compareLdrPrefilter,
  compareScenePreblur,
} from "./ldr-prefilter-reference.mjs";
import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import {
  createRadianceCube,
  createPrefilteredEnvironment,
  encodeFloat16,
  Texture,
  Renderable,
  RenderTarget,
  setEnvironmentLight,
  setCubeBackground,
} from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourPmremProbe?: (backend: "webgl" | "webgpu") => Promise<number[][]>;
  }
}
window.fourPmremProbe = async (backend) => {
  registerStandardPipeline();
  const edge = 16;
  const source = Float32Array.from({ length: 24 * edge * edge }, (_, i) => {
    const pixel = Math.floor(i / 4),
      face = Math.floor(pixel / (edge * edge));
    const x = pixel % edge,
      y = Math.floor(pixel / edge) % edge;
    const bright = face === 4 && x >= 5 && x < 11 && y >= 5 && y < 11;
    return [bright ? 8 : 0, 0, bright ? 0 : 2, 1][i % 4];
  });
  const raw = createRadianceCube({ width: edge, height: edge, data: source });
  const cube = createPrefilteredEnvironment(raw, {
    faceSize: edge,
    samples: 128,
  });
  const mips = [...cube.radianceMips!];
  const marked = new Uint16Array(mips[1].length / 2);
  for (let i = 0; i < marked.length; i += 4) {
    marked[i + 1] = encodeFloat16(3);
    marked[i + 3] = encodeFloat16(1);
  }
  mips[1] = new Uint8Array(marked.buffer);
  const coarse = new Uint16Array(mips[2].length / 2);
  for (let i = 0; i < coarse.length; i += 4) {
    coarse[i] = encodeFloat16(4);
    coarse[i + 2] = encodeFloat16(1);
    coarse[i + 3] = encodeFloat16(1);
  }
  mips[2] = new Uint8Array(coarse.buffer);
  const markedCube = new Texture({ ...cube.source, radianceMips: mips });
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
    material.roughness = 0.5;
    await frame();
    material.roughness = 1;
    await frame();
    setEnvironmentLight(scene, markedCube);
    material.roughness = 0.5;
    await frame();
    material.roughness = 0.625;
    await frame();
    material.baseColor.fill(0, 0, 3);
    material.metalness = 0;
    material.ior = 1;
    material.roughness = 1;
    material.clearcoat = 1;
    material.clearcoatRoughness = 0.5;
    await frame();
    setCubeBackground(scene, markedCube, { intensity: 0.5, blurriness: 0.5 });
    await frame();
    setCubeBackground(scene, markedCube, { intensity: 0.5, blurriness: 0.75 });
    await frame();
    return result;
  } finally {
    renderer.dispose();
    target.dispose();
    raw.dispose();
    markedCube.dispose();
    material.dispose();
    geo.dispose();
    cube.dispose();
  }
};
document.body.dataset["pmrem"] = "ready";

declare global {
  interface Window {
    compareScenePreblur: typeof compareScenePreblur;
    compareLdrPrefilter: typeof compareLdrPrefilter;
  }
}
window.compareLdrPrefilter = compareLdrPrefilter;
window.compareScenePreblur = compareScenePreblur;
