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
export async function probeSpecular(backend: "webgl" | "webgpu") {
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
  const material = new StandardMaterial({
    baseColor: [0, 0, 0, 1],
    ior: 3,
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
    const direct = await read();
    material.specularIntensity = 0.5;
    material.setSpecularColor(1, 0, 0.25);
    const directTint = await read();
    scene.remove(lamp);
    setEnvironmentLight(scene, cube);
    const environment = await read();
    material.specularIntensity = 1;
    material.setSpecularColor(1, 1, 1);
    material.specularIntensityMap = weight;
    material.specularColorMap = tint;
    material.setTextureTransform("specularIntensityMap", {
      repeat: [0, 0],
      offset: [0.25, 0.5],
    });
    material.setTextureTransform("specularColorMap", {
      texCoord: 1,
      offset: [-0.125, 0],
    });
    const mapped = await read();
    material.setSpecularColor(1, 8, 8);
    const brightTint = await read();
    material.setTextureTransform("specularIntensityMap", {
      repeat: [0, 0],
      offset: [0.75, 0.5],
    });
    const disabled = await read();
    material.metalness = 1;
    material.setBaseColor(0.5, 0.25, 1, 1);
    const metal = await read();
    // Tilt the shading normal while retaining the center pixel on the same plane.
    geometry.normals = geometry.normals!.map((_, i) =>
      i % 3 === 0 ? Math.sqrt(0.99) : i % 3 === 2 ? 0.1 : 0,
    );
    material.metalness = 0;
    material.setBaseColor(0, 0, 0, 1);
    material.setSpecularColor(0, 0, 0);
    material.specularIntensityMap = null;
    material.specularColorMap = null;
    material.roughness = 0.25;
    const grazing = await read();
    material.specularIntensity = 0;
    const grazingDisabled = await read();
    return {
      direct,
      directTint,
      environment,
      mapped,
      brightTint,
      disabled,
      metal,
      grazing,
      grazingDisabled,
    };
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
