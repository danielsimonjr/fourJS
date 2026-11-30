import { planeGeometry } from "@fourjs/geometry";
import { LitMaterial, StandardMaterial } from "@fourjs/materials";
import { Renderable, RenderTarget, type Renderer } from "@fourjs/render";
import {
  registerGlLightProbeGrids,
  registerStandardPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuLightProbeGrids,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
  LightProbeGrid,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourGridProbe?: (
      backend: "webgl" | "webgpu",
      minimumSamplers?: boolean,
    ) => Promise<number[][]>;
  }
}
window.fourGridProbe = async (backend, minimumSamplers) => {
  registerStandardPipeline();
  registerGlLightProbeGrids();
  registerWebgpuLightProbeGrids();
  const renderer: Renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  if (minimumSamplers) {
    const gl = canvas.getContext("webgl2")!;
    const readParameter = gl.getParameter.bind(gl);
    gl.getParameter = (parameter: number) =>
      parameter === gl.MAX_TEXTURE_IMAGE_UNITS ? 16 : readParameter(parameter);
  }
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
  const geometry = planeGeometry({ width: 2, height: 2 });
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
  const probe = new LightProbeGrid(2, 2, 4, 2, 1, 1);
  probe.coefficients[0] = 1 / 0.282095;
  probe.coefficients[27 + 7] = 1 / 0.325735;
  scene.add(probe);
  const samples: number[][] = [];
  async function sample() {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const bytes = new Uint8Array(await renderer.readPixels!(target));
    for (const x of [3, 7, 11]) {
      const offset = 4 * (8 * 16 + x);
      samples.push(Array.from(bytes.slice(offset, offset + 3)));
    }
  }
  try {
    await sample();
    standardMesh.visible = false;
    lambertMesh.visible = true;
    await sample();
    const priority = new LightProbeGrid(3, 3, 4, 1, 1, 1);
    priority.coefficients[2] = 1 / 0.282095;
    priority.intensity = 0.5;
    scene.add(priority);
    await sample();
    probe.priority = 1;
    probe.coefficients[0] = 0;
    probe.coefficients[2] = 1 / 0.282095;
    await sample();
    probe.transform.position.set(4, 0, 0);
    priority.visible = false;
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
document.body.dataset["gridProbe"] = "ready";
