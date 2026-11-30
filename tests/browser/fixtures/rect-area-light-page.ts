import { planeGeometry } from "@fourjs/geometry";
import { LitMaterial, StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  RectAreaLight,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

export async function probeRectAreaLight(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 33, height: 33 });
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    bottom: -2,
    top: 2,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 3);
  camera.updateProjectionMatrix();
  const geometry = planeGeometry({ width: 4, height: 4 });
  const diffuse = new LitMaterial({ color: [1, 1, 1, 1] }),
    metal = new StandardMaterial({
      baseColor: [1, 1, 1, 1],
      metalness: 1,
      roughness: 0.55,
    });
  const receiver = new Mesh(geometry, diffuse),
    specular = new Mesh(geometry, metal);
  specular.visible = false;
  const lamp = new RectAreaLight({
    width: 2,
    height: 0.5,
    color: [1, 0.5, 0],
    intensity: 1,
  });
  lamp.position.set(0, 0, 1);
  const scene = new Scene();
  scene.add(camera, receiver, specular, lamp);
  const sample = async () => {
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const pixels = new Uint8Array(await renderer.readPixels(target));
    return [
      [16, 16],
      [24, 16],
      [16, 24],
    ].map(([x, y]) =>
      Array.from(pixels.subarray((y * 33 + x) * 4, (y * 33 + x) * 4 + 3)),
    );
  };
  try {
    const horizontal = await sample();
    lamp.rotation.set(0, 0, Math.SQRT1_2, Math.SQRT1_2);
    const vertical = await sample();
    lamp.rotation.set(0, 1, 0, 0);
    const back = await sample();
    lamp.rotation.set(0, 0, 0, 1);
    lamp.intensity = 0.5;
    const half = await sample();
    lamp.width = 0;
    const empty = await sample();
    lamp.width = 2;
    lamp.intensity = 1;
    receiver.visible = false;
    specular.visible = true;
    const metallic = await sample();
    return { horizontal, vertical, back, half, empty, metallic };
  } finally {
    target.dispose();
    renderer.dispose();
    geometry.dispose();
    metal.dispose();
    diffuse.dispose();
  }
}
