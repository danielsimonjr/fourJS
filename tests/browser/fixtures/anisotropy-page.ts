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

/** Measures the directional GGX lobe under a light oblique to the surface. */
export async function probeAnisotropy(backend: "webgl" | "webgpu") {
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
    ior: 2.0,
    roughness: 0.35,
  });
  const lamp = new DirectionalLight({ intensity: 0.4 });
  lamp.transform.rotation.set(0, Math.sin(0.25), 0, Math.cos(0.25));
  scene.add(new Mesh(geometry, material), camera, lamp);
  resolveWorldTransforms(scene);
  const view = createFullscreenViewport(camera);
  const directions = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    data: Uint8Array.of(255, 128, 255, 255, 128, 255, 255, 255),
  });
  const environment = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    data: Uint8Array.of(
      255,
      10,
      10,
      255,
      10,
      255,
      10,
      255,
      10,
      10,
      255,
      255,
      230,
      200,
      10,
      255,
      10,
      255,
      255,
      255,
      255,
      10,
      255,
      255,
    ),
  });
  const zeroStrength = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(128, 255, 0, 255),
  });
  const read = async () => {
    renderer.render(scene, [view], undefined, target);
    const bytes = new Uint8Array(await renderer.readPixels(target));
    const offset = 4 * (8 * 17 + 8);
    return Array.from(bytes.slice(offset, offset + 3));
  };
  try {
    const bare = await read();
    material.anisotropy = 0.9;
    const horizontal = await read();
    material.anisotropyRotation = Math.PI / 2;
    const vertical = await read();
    material.anisotropyRotation = 0;
    material.anisotropyMap = directions;
    material.setTextureTransform("anisotropyMap", {
      repeat: [0, 0],
      offset: [0.25, 0.5],
    });
    const mappedHorizontal = await read();
    material.setTextureTransform("anisotropyMap", { texCoord: 1 });
    const mappedVertical = await read();
    material.anisotropyMap = zeroStrength;
    const mappedIsotropic = await read();
    material.anisotropyMap = null;
    geometry.tangents = new Float32Array((geometry.positions.length / 3) * 4);
    for (let i = 0; i < geometry.tangents.length; i += 4)
      geometry.tangents.set([0, 1, 0, 1], i);
    geometry.markDirty();
    const authoredVertical = await read();
    material.anisotropyRotation = Math.PI / 2;
    const authoredHorizontal = await read();
    const tilt = Math.sin(0.25) * Math.SQRT1_2;
    lamp.transform.rotation.set(-tilt, tilt, 0, Math.cos(0.25));
    for (let i = 0; i < geometry.tangents.length; i += 4)
      geometry.tangents.set([1, 0, 0, 1], i);
    geometry.markDirty();
    material.anisotropyRotation = Math.PI / 4;
    const positiveHanded = await read();
    for (let i = 3; i < geometry.tangents.length; i += 4)
      geometry.tangents[i] = -1;
    geometry.markDirty();
    const negativeHanded = await read();
    material.anisotropyRotation = -Math.PI / 4;
    const convertedRotation = await read();
    scene.remove(lamp);
    setEnvironmentLight(scene, environment);
    for (let i = 0; i < geometry.normals!.length; i += 3)
      geometry.normals!.set([Math.SQRT1_2, 0, Math.SQRT1_2], i);
    geometry.markDirty();
    material.anisotropyRotation = 0;
    const environmentAlong = await read();
    material.anisotropyRotation = Math.PI / 2;
    const environmentAcross = await read();

    return {
      bare,
      horizontal,
      vertical,
      mappedHorizontal,
      mappedVertical,
      authoredVertical,
      authoredHorizontal,
      mappedIsotropic,
      positiveHanded,
      negativeHanded,
      convertedRotation,
      environmentAlong,
      environmentAcross,
    };
  } finally {
    for (const resource of [
      geometry,
      material,
      directions,
      zeroStrength,
      environment,
      target,
      renderer,
    ])
      resource.dispose();
  }
}
