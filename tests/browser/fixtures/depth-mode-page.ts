import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerPickingPipeline as glPicking,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as gpuPicking,
} from "@fourjs/render-webgpu";
import {
  Scene,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourDepthMode(gpu: boolean): Promise<number[][]>;
  }
}
window.fourDepthMode = async (gpu) => {
  glPicking();
  gpuPicking();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(16, 16);
  const target = new RenderTarget({ width: 16, height: 16 });
  const picking = renderer.createPickingService();
  const view = createFullscreenViewport(new PerspectiveCamera({ aspect: 1 }));
  const geometry = planeGeometry({ width: 2, height: 2 });
  const near = new Mesh(geometry, new UnlitMaterial({ color: [1, 0, 0, 1] }));
  const far = new Mesh(geometry, new UnlitMaterial({ color: [0, 1, 0, 1] }));
  near.position.z = -1;
  far.position.z = -2;
  const scene = new Scene();
  scene.add(near, far);
  resolveWorldTransforms(scene);
  const samples: number[][] = [];
  async function sample() {
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    picking.update(scene, view);
    const hit = await picking.pick({ viewport: view, ndcX: 0, ndcY: 0 });
    samples.push([
      pixels[544],
      pixels[545],
      hit.nodeId === near.id ? 1 : hit.nodeId === far.id ? 2 : 0,
    ]);
  }
  try {
    await sample();
    far.depthMode = "disabled";
    await sample();
    far.renderOrder = -1;
    await sample();
    far.depthMode = "always-front";
    await sample();
    far.depthMode = "normal";
    near.depthMode = "always-back";
    await sample();
    near.depthMode = "normal";
    await sample();
    return samples;
  } finally {
    picking.dispose();
    target.dispose();
    geometry.dispose();
    near.material.dispose();
    far.material.dispose();
    renderer.dispose();
  }
};
document.documentElement.dataset.depthMode = "ready";
