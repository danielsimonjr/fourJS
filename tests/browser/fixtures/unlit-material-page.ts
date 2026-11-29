import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, Texture, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline as registerGl,
} from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  DirectionalLight,
} from "@fourjs/scene";

/** Samples both texels across opaque, masked and blended unlit draws on the actual backend. */
export async function probeUnlitMaterial(backend: "webgl" | "webgpu") {
  registerGl();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(8, 8);
  const geometry = new BufferGeometry({
    positions: Float32Array.of(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0),
    uvs: Float32Array.of(1, 0, 0, 0, 0, 1, 1, 1),
    uvs1: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1),
    indices: Uint16Array.of(0, 1, 2, 0, 2, 3),
    colors: new Float32Array(
      Array.from({ length: 4 }, () => [0.5, 1, 1, 0.5]).flat(),
    ),
  });
  const texture = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    colorSpace: "srgb",
    data: Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 0),
  });
  const ignoredMap = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 128, 128, 255),
  });
  ignoredMap.dispose();
  const material = new StandardMaterial({
    unlit: true,
    baseColor: [1, 1, 1, 0.5],
    map: texture,
    vertexColors: true,
    emissive: [0, 7, 2],
    clearcoat: 1,
    clearcoatNormalMap: ignoredMap,
    metalRoughnessMap: ignoredMap,
    clearcoatRoughness: 0.5,
    ior: 2,
    metalness: 1,
  });
  material.setTextureTransform("map", { texCoord: 1 });
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
  });
  camera.position.set(0, 0, 2);
  const target = new RenderTarget({ width: 8, height: 8 });
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 1, 1] as [number, number, number, number],
  };
  async function read() {
    renderer.render(scene, [view], undefined, target);
    const bytes = new Uint8Array(await renderer.readPixels(target));
    return [1, 6].map((x) =>
      Array.from(bytes.subarray((4 * 8 + x) * 4, (4 * 8 + x) * 4 + 4)),
    );
  }
  try {
    const opaque = await read();
    scene.add(new DirectionalLight({ intensity: 20, color: [0, 1, 0] }));
    const lit = await read();
    material.alphaCutoff = 0.2;
    const masked = await read();
    material.alphaCutoff = null;
    material.transparent = true;
    const blended = await read();
    return { opaque, lit, masked, blended };
  } finally {
    material.dispose();
    texture.dispose();
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    fourUnlitMaterialProbe?: typeof probeUnlitMaterial;
  }
}
window.fourUnlitMaterialProbe = probeUnlitMaterial;
document.body.dataset["unlitProbe"] = "ready";
