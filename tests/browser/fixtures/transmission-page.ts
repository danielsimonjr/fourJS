import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Read an opaque red/blue boundary through a dielectric sheet. */
export async function probeTransmission(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 16;
  await renderer.initialize({ canvas });
  renderer.resize(32, 16);
  const target = new RenderTarget({ width: 32, height: 16 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 3;
  const view = createFullscreenViewport(camera);
  const glassGeometry = planeGeometry({ width: 2, height: 2 });
  for (let i = 0; i < glassGeometry.normals!.length; i += 3) {
    glassGeometry.normals![i] = 0.8;
    glassGeometry.normals![i + 2] = 0.6;
  }
  const half = planeGeometry({ width: 1, height: 2 });
  const red = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const blue = new UnlitMaterial({ color: [0, 0, 1, 1] });
  const left = new Mesh(half, red);
  left.position.x = -0.5;
  const right = new Mesh(half, blue);
  right.position.x = 0.5;
  const material = new StandardMaterial({
    transmission: 1,
    ior: 1,
    roughness: 0,
  });
  const glass = new Mesh(glassGeometry, material);
  glass.position.z = 0.5;
  const map = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(0, 255, 255, 255),
  });
  scene.add(camera, left, right, glass);
  resolveWorldTransforms(scene);
  const read = async () => {
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    return Array.from(pixels.slice((8 * 32 + 17) * 4, (8 * 32 + 17) * 4 + 3));
  };
  try {
    const thin = await read();
    material.ior = 1.5;
    material.thickness = 1;
    const thick = await read();
    red.setColor(1, 1, 1);
    blue.setColor(0, 0, 0);
    const edge = async () => {
      renderer.render(scene, [view], undefined, target);
      const pixels = new Uint8Array(await renderer.readPixels(target));
      return Array.from(pixels.slice(8 * 32 * 4, 9 * 32 * 4));
    };
    const neutralEdge = await edge();
    material.dispersion = 16;
    const chromaticEdge = await edge();
    material.dispersion = 0;
    const restoredEdge = await edge();
    red.setColor(1, 0, 0);
    blue.setColor(0, 0, 1);
    material.thickness = 0;
    material.roughness = 1;
    const blurred = await read();
    material.transmissionMap = map;
    const blocked = await read();
    material.transmissionMap = null;
    material.ior = 1;
    material.roughness = 0;
    right.position.set(0.5, 0, 1);
    resolveWorldTransforms(scene);
    const foreground = await read();
    scene.remove(left, right);
    renderer.render(
      scene,
      [
        { ...view, id: "green", width: 0.5, clearColor: [0, 1, 0, 1] },
        { ...view, id: "red", x: 0.5, width: 0.5, clearColor: [1, 0, 0, 1] },
      ],
      undefined,
      target,
    );
    const split = new Uint8Array(await renderer.readPixels(target));
    const sample = (x: number) =>
      Array.from(split.slice((8 * 32 + x) * 4, (8 * 32 + x) * 4 + 3));
    return {
      neutralEdge,
      chromaticEdge,
      restoredEdge,
      thin,
      thick,
      blocked,
      blurred,
      foreground,
      green: sample(8),
      red: sample(24),
    };
  } finally {
    renderer.dispose();
    target.dispose();
    map.dispose();
    glassGeometry.dispose();
    half.dispose();
    red.dispose();
    blue.dispose();
    material.dispose();
  }
}
