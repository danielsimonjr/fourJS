import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  Texture,
  setEnvironmentLight,
} from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Measures clearcoat alone over a black index-matched substrate under a frontal lamp. */
export async function probeClearcoat(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 17;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(17, 17);
  const target = new RenderTarget({ width: 17, height: 17 });
  const scene = new Scene();
  const geometry = planeGeometry({ width: 2, height: 2 });
  geometry.uvs1 = geometry.uvs!.map((v, i) => (i % 2 ? v : v * 0.25));
  const material = new StandardMaterial({
    baseColor: [0, 0, 0, 1],
    ior: 1,
    roughness: 1,
    clearcoatRoughness: 0.3,
  });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const lamp = new DirectionalLight({ intensity: 0.4 });
  scene.add(new Mesh(geometry, material), lamp, camera);
  resolveWorldTransforms(scene);
  const view = createFullscreenViewport(camera);
  const read = async () => {
    renderer.render(scene, [view], undefined, target);
    return new Uint8Array(await renderer.readPixels(target))[(8 * 17 + 8) * 4];
  };
  const packed = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    data: Uint8Array.of(255, 77, 0, 0, 0, 255, 255, 255),
  });
  const normal = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    data: Uint8Array.of(128, 128, 255, 255, 250, 128, 160, 255),
  });
  const environment = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    data: new Uint8Array(24).fill(255),
  });
  try {
    const bare = await read();
    material.clearcoat = 1;
    const shiny = await read();
    material.clearcoatRoughness = 1;
    const rough = await read();
    material.clearcoatMap = packed;
    material.clearcoatRoughnessMap = packed;
    material.setTextureTransform("clearcoatRoughnessMap", { texCoord: 1 });
    const noWeight = await read();
    material.setTextureTransform("clearcoatMap", { texCoord: 1 });
    const mapped = await read();
    material.clearcoatNormalMap = normal;
    const tilted = await read();
    material.setTextureTransform("clearcoatNormalMap", { texCoord: 1 });
    const otherNormalUv = await read();
    material.setTextureTransform("clearcoatNormalMap", { texCoord: 0 });
    material.clearcoatNormalScale = 0;
    const flat = await read();
    scene.remove(lamp);
    setEnvironmentLight(scene, environment);
    const environmentFlat = await read();
    material.clearcoatNormalScale = 1;
    const environmentTilted = await read();
    material.clearcoat = 0;
    const reset = await read();
    return {
      bare,
      shiny,
      rough,
      reset,
      noWeight,
      mapped,
      tilted,
      otherNormalUv,
      flat,
      environmentFlat,
      environmentTilted,
    };
  } finally {
    environment.dispose();
    packed.dispose();
    normal.dispose();
    geometry.dispose();
    material.dispose();
    target.dispose();
    renderer.dispose();
  }
}
