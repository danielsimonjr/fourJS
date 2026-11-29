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

/** Measures direct and environment Fresnel reflection with independently transformed factor maps. */
export async function probeSheen(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  renderer.resize(17, 17);
  const target = new RenderTarget({ width: 17, height: 17 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const geometry = planeGeometry({ width: 2, height: 2 });
  geometry.uvs1 = geometry.uvs!.map((v, i) => (i % 2 ? v : 0.875));
  geometry.normals = geometry.normals!.map((_, i) =>
    i % 3 === 0 ? Math.sqrt(0.96) : i % 3 === 2 ? 0.2 : 0,
  );
  const material = new StandardMaterial({
    baseColor: [0, 0, 0, 1],
    ior: 1,
    specularIntensity: 0,
    sheenRoughness: 1,
    roughness: 0.65,
  });
  const lamp = new DirectionalLight({ intensity: 0.4 });
  scene.add(new Mesh(geometry, material), camera, lamp);
  resolveWorldTransforms(scene);
  const view = createFullscreenViewport(camera);
  const cube = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    data: new Uint8Array(24).fill(255),
  });
  const weight = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    data: new Uint8Array([0, 255, 0, 128, 255, 0, 255, 0]),
  });
  const tint = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    colorSpace: "srgb",
    data: new Uint8Array([255, 0, 0, 0, 0, 128, 255, 0]),
  });
  const read = async () => {
    renderer.render(scene, [view], undefined, target);
    const bytes = new Uint8Array(await renderer.readPixels(target));
    const offset = 4 * (8 * 17 + 8);
    return Array.from(bytes.slice(offset, offset + 3));
  };
  try {
    const bare = await read();
    material.setSheenColor(1, 1, 1);
    const direct = await read();
    material.sheenColorMap = tint;
    material.sheenRoughnessMap = weight;
    material.setTextureTransform("sheenColorMap", {
      texCoord: 1,
      offset: [-0.125, 0],
    });
    material.setTextureTransform("sheenRoughnessMap", {
      repeat: [0, 0],
      offset: [0.25, 0.5],
    });
    const mapped = await read();
    material.setTextureTransform("sheenRoughnessMap", {
      repeat: [0, 0],
      offset: [0.75, 0.5],
    });
    const smooth = await read();
    material.sheenRoughnessMap = null;
    scene.remove(lamp);
    setEnvironmentLight(scene, cube);
    const indirect = await read();
    return { bare, direct, mapped, smooth, indirect };
  } finally {
    for (const resource of [
      geometry,
      material,
      cube,
      weight,
      tint,
      target,
      renderer,
    ])
      resource.dispose();
  }
}
