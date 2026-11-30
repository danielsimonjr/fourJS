import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Reads isolated direct and ambient rough diffuse reflection with a transformed red-channel map. */
export async function probeDiffuseRoughness(backend: "webgl" | "webgpu") {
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
  const read = async () => {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const p = new Uint8Array(await renderer.readPixels(target));
    return Array.from(p.slice(4 * (8 * 17 + 8), 4 * (8 * 17 + 8) + 3));
  };
  const roughMap = map([0, 255, 255, 255, 255, 0, 0, 255]);
  try {
    material.setBaseColor(0.5, 0.25, 0.125);
    const lambert = await read();
    material.diffuseRoughness = 1;
    const rough = await read();
    material.diffuseRoughnessMap = roughMap;
    material.setTextureTransform("diffuseRoughnessMap", { texCoord: 1 });
    const mapped = await read();
    material.setTextureTransform("diffuseRoughnessMap", {
      offset: [0.25, 0],
      repeat: [0, 0],
    });
    const smooth = await read();
    material.diffuseRoughnessMap = null;
    // A 60-degree surface normal with coincident view and light probes retroreflection.
    mesh.rotation.set(0, 0.5, 0, Math.sqrt(0.75));
    const retro = await read();
    mesh.rotation.set(0, 0, 0, 1);
    scene.remove(lamp);
    scene.ambientLight.fill(1);
    const indirect = await read();
    return { lambert, rough, mapped, smooth, retro, indirect };
  } finally {
    for (const resource of [renderer, target, geometry, material, roughMap])
      resource.dispose();
  }
}
