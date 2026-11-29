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

/** Measures thin-film interference under direct and environment lighting. */
export async function probeIridescence(backend: "webgl" | "webgpu") {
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
    ior: 1.5,
    roughness: 0.55,
    iridescenceIOR: 2,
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
    const i = (8 * 17 + 8) * 4;
    return Array.from(
      new Uint8Array(await renderer.readPixels(target)).slice(i, i + 3),
    );
  };
  const packed = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    data: Uint8Array.of(255, 0, 0, 0, 0, 255, 255, 255),
  });
  const environment = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    data: new Uint8Array(24).fill(255),
  });
  try {
    const bare = await read();
    material.iridescence = 1;
    material.iridescenceThicknessRange = [100, 100];
    const thin = await read();
    material.iridescenceThicknessRange = [100, 400];
    const thick = await read();
    material.iridescenceMap = packed;
    material.iridescenceThicknessMap = packed;
    const zero = await read();
    material.setTextureTransform("iridescenceMap", { texCoord: 1 });
    const mappedThick = await read();
    material.setTextureTransform("iridescenceThicknessMap", { texCoord: 1 });
    const mappedThin = await read();
    material.transparent = true;
    material.depthWrite = false;
    const blendedThin = await read();
    material.transparent = false;
    material.depthWrite = true;
    material.transmission = 0.8;
    material.transmissionMap = packed;
    material.thickness = 1;
    material.thicknessMap = packed;
    // The zero transmission texel preserves the direct result in a four-map optical field.
    const combined = await read();
    material.transmission = 0;
    material.iridescenceThicknessRange = [0, 0];
    const zeroThickness = await read();
    material.iridescenceThicknessRange = [100, 400];
    scene.remove(lamp);
    setEnvironmentLight(scene, environment);
    const lit = await read();
    material.iridescence = 0;
    const neutral = await read();
    return {
      bare,
      thin,
      thick,
      zero,
      blendedThin,
      combined,
      zeroThickness,
      mappedThin,
      mappedThick,
      lit,
      neutral,
    };
  } finally {
    environment.dispose();
    packed.dispose();
    geometry.dispose();
    material.dispose();
    target.dispose();
    renderer.dispose();
  }
}
