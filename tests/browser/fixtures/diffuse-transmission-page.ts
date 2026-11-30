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

/** Reads a two-sided diffuse layer with independent front albedo, back tint and UV sets. */
export async function probeDiffuseTransmission(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  renderer.resize(17, 17);
  const target = new RenderTarget({ width: 17, height: 17 }),
    scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const geometry = planeGeometry({ width: 2, height: 2 });
  geometry.uvs1 = geometry.uvs!.map((v, i) => (i % 2 ? v : 0.75));
  const material = new StandardMaterial({
    baseColor: [0, 0, 1, 1],
    ior: 1,
    specularIntensity: 0,
    diffuseTransmissionColor: [1, 0, 0],
  });
  const mesh = new Mesh(geometry, material),
    lamp = new DirectionalLight({ intensity: 1 });
  scene.add(mesh, lamp, camera);
  const view = createFullscreenViewport(camera);
  const map = (bytes: number[], srgb = false) =>
    new Texture({
      width: 2,
      height: 1,
      data: Uint8Array.from(bytes),
      filter: "nearest",
      colorSpace: srgb ? "srgb" : "linear",
    });
  const factor = map([0, 0, 0, 128, 255, 255, 255, 0]),
    tint = map([255, 0, 0, 255, 0, 128, 255, 0], true),
    ao = map([64, 0, 0, 255, 64, 0, 0, 255]),
    thickness = map([255, 128, 255, 255, 255, 128, 255, 255]);
  const cube = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    data: new Uint8Array(24).fill(255),
  });
  const read = async () => {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const p = new Uint8Array(await renderer.readPixels(target));
    return Array.from(p.slice(4 * (8 * 17 + 8), 4 * (8 * 17 + 8) + 3));
  };
  try {
    const front = await read();
    material.diffuseTransmission = 0.5;
    const mixedFront = await read();
    lamp.rotation.set(0, 1, 0, 0);
    const mixedBack = await read();
    material.diffuseTransmission = 1;
    const back = await read();
    material.diffuseTransmissionMap = factor;
    material.diffuseTransmissionColorMap = tint;
    material.setDiffuseTransmissionColor(1, 1, 1);
    material.setTextureTransform("diffuseTransmissionColorMap", {
      texCoord: 1,
    });
    material.setTextureTransform("diffuseTransmissionMap", {
      repeat: [0, 0],
      offset: [0.25, 0.5],
    });
    const mapped = await read();
    material.occlusionMap = ao;
    const independentAo = await read();
    scene.remove(lamp);
    scene.ambientLight.fill(1);
    const ambientAo = await read();
    scene.ambientLight.fill(0);
    scene.add(lamp);
    material.setTextureTransform("diffuseTransmissionMap", {
      repeat: [0, 0],
      offset: [0.75, 0.5],
    });
    const blocked = await read();
    material.diffuseTransmissionMap = null;
    material.diffuseTransmissionColorMap = null;
    material.thickness = 2;
    material.thicknessMap = thickness;
    material.attenuationDistance = 1;
    material.setAttenuationColor(0.25, 0.5, 1);
    const attenuated = await read();
    mesh.scale.set(1, 1, 2);
    const scaled = await read();
    mesh.scale.set(1, 1, 1);
    material.thickness = 0;
    material.thicknessMap = null;
    material.occlusionMap = null;
    material.setDiffuseTransmissionColor(1, 0, 0);
    material.metalness = 1;
    const metallic = await read();
    material.metalness = 0;
    scene.remove(lamp);
    setEnvironmentLight(scene, cube);
    const environment = await read();
    return {
      front,
      mixedFront,
      mixedBack,
      back,
      mapped,
      independentAo,
      ambientAo,
      blocked,
      attenuated,
      scaled,
      metallic,
      environment,
    };
  } finally {
    for (const r of [
      renderer,
      target,
      geometry,
      material,
      factor,
      tint,
      ao,
      thickness,
      cube,
    ])
      r.dispose();
  }
}
