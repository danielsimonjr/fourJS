import { Vector3 } from "@fourjs/math";
import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { ToonMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  PointLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

declare global {
  interface Window {
    toonProbe: (backend: "webgl" | "webgpu") => Promise<number[]>;
  }
}
window.toonProbe = async (backend) => {
  registerStandardPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const plane = planeGeometry({ width: 2, height: 2 });
  const geometry = new BufferGeometry({
    positions: plane.positions,
    normals: plane.normals!,
    indices: plane.indices!,
  });
  const ramp = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    data: Uint8Array.of(32, 255, 0, 255, 192, 0, 255, 255),
  });
  const material = new ToonMaterial();
  const mesh = new Mesh(geometry, material),
    camera = new OrthographicCamera({ near: 0.1, far: 10 }),
    sun = new DirectionalLight();
  const scene = new Scene(),
    target = new RenderTarget({ width: 16, height: 16 }),
    view = createFullscreenViewport(camera);
  camera.position.z = 2;
  scene.add(camera, sun, mesh);
  const results: number[] = [];
  async function frame(z: number) {
    sun.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.acos(z));
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    results.push(
      new Uint8Array(await renderer.readPixels(target))[(8 * 16 + 8) * 4],
    );
  }
  try {
    await frame(-1);
    await frame(0.3);
    await frame(0.5);
    await frame(1);
    material.gradientMap = ramp;
    await frame(-0.75);
    await frame(0.75);
    material.gradientMap = null;
    await frame(0);
    sun.intensity = 0;
    scene.ambientLight[0] = 0.25;
    await frame(0);
    scene.ambientLight[0] = 0;
    const point = new PointLight({ intensity: 1 });
    point.position.set(0, 0, -2);
    scene.add(point);
    await frame(0);
    point.position.set(0, 0, 2);
    await frame(0);
    return results;
  } finally {
    renderer.dispose();
    target.dispose();
    material.dispose();
    geometry.dispose();
    plane.dispose();
    ramp.dispose();
  }
};
document.body.dataset.toon = "ready";
