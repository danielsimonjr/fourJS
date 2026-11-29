import { boxGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Measures Beer–Lambert absorption through a closed cube in white light. */
export async function probeVolume(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 17;
  await renderer.initialize({ canvas });
  renderer.resize(17, 17);
  const target = new RenderTarget({ width: 17, height: 17 });
  const geometry = boxGeometry();
  const material = new StandardMaterial({
    transmission: 1,
    ior: 1,
    thickness: 1,
    attenuationColor: [0.25, 0.5, 1],
    attenuationDistance: 1,
    roughness: 0,
  });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  const mesh = new Mesh(geometry, material);
  camera.position.set(0, 0, 3);
  scene.add(mesh, camera);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [1, 1, 1, 1] as [number, number, number, number],
  };
  const thickness = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    data: Uint8Array.of(255, 0, 255, 255, 255, 128, 255, 255),
  });
  const weight = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(128, 0, 255, 255),
  });
  const read = async () => {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    return Array.from(pixels.slice((8 * 17 + 8) * 4, (8 * 17 + 8) * 4 + 3));
  };
  try {
    const solid = await read();
    mesh.scale.set(1, 1, 2);
    const scaled = await read();
    mesh.scale.set(1, 1, 1);
    material.thicknessMap = thickness;
    material.setTextureTransform("thicknessMap", {
      repeat: [0, 1],
      offset: [0.75, 0],
    });
    const half = await read();
    material.transmissionMap = weight;
    const mixed = await read();
    material.setTextureTransform("thicknessMap", {
      repeat: [0, 1],
      offset: [0.25, 0],
    });
    const thin = await read();
    material.attenuationDistance = Infinity;
    material.thicknessMap = null;
    material.transmissionMap = null;
    const clear = await read();
    return { solid, scaled, half, mixed, thin, clear };
  } finally {
    renderer.dispose();
    target.dispose();
    material.dispose();
    geometry.dispose();
    weight.dispose();
    thickness.dispose();
  }
}
