import { planeGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { LitMaterial, StandardMaterial } from "@fourjs/materials";
import { Renderable, RenderTarget, type Renderer } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
  LightProbe,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourSHProbe?: (backend: "webgl" | "webgpu") => Promise<number[][]>;
  }
}
window.fourSHProbe = async (backend) => {
  registerStandardPipeline();
  const renderer: Renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const geometry = planeGeometry({ width: 1, height: 1 });
  const material = new StandardMaterial({
    baseColor: [1, 1, 1, 1],
    roughness: 0,
    metalness: 0,
  });
  const standardMesh = new Renderable(geometry, material);
  const lambert = new LitMaterial({ color: [1, 1, 1, 1] });
  const lambertMesh = new Renderable(geometry, lambert);
  lambertMesh.visible = false;
  scene.add(camera, standardMesh, lambertMesh);
  const target = new RenderTarget({ width: 16, height: 16 });
  const probe = new LightProbe();
  scene.add(probe);
  const samples: number[][] = [];
  async function sample() {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const bytes = new Uint8Array(await renderer.readPixels!(target));
    samples.push(
      Array.from(bytes.slice(4 * (8 * 16 + 8), 4 * (8 * 16 + 8) + 3)),
    );
  }
  try {
    await sample();
    probe.sh.coefficients[2].set(1 / 0.325735, 0, 0);
    await sample();
    probe.sh.coefficients[2].set(0, 0, 0);
    probe.sh.coefficients[6].set(0, 1 / (2 * 0.078848), 0);
    probe.intensity = 0.5;
    await sample();
    material.metalness = 1;
    await sample();
    material.metalness = 0;
    probe.visible = false;
    await sample();
    probe.visible = true;
    probe.sh.zero();
    probe.sh.coefficients[3].set(1 / 0.325735, 0, 0);
    probe.intensity = 1;
    standardMesh.visible = false;
    lambertMesh.visible = true;
    await sample();
    lambertMesh.transform.rotation.setFromAxisAngle(
      new Vector3(0, 1, 0),
      Math.PI / 6,
    );
    await sample();
    return samples;
  } finally {
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    material.dispose();
    lambert.dispose();
  }
};
document.body.dataset["shProbe"] = "ready";
