import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebgpuRenderer, registerPickingPipeline } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Two distant surfaces collapse to the same forward float32 depth. Read the
 * winning color, ID and native depth plus a pixel outside the geometry.
 */
export async function probeReversedDepth(reversedDepthBuffer: boolean) {
  registerPickingPipeline();
  const renderer = new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  await renderer.initialize({ canvas, reversedDepthBuffer });
  renderer.resize(16, 16);
  const target = new RenderTarget({
    width: 16,
    height: 16,
    depthTexture: true,
  });
  const camera = new PerspectiveCamera({ near: 0.1, far: 1e10, aspect: 1 });
  const view = createFullscreenViewport(camera);
  const geometry = planeGeometry({ width: 5e6, height: 5e6 });
  const near = new Mesh(geometry, new UnlitMaterial({ color: [1, 0, 0, 1] }));
  const far = new Mesh(geometry, new UnlitMaterial({ color: [0, 1, 0, 1] }));
  near.position.z = -1e7;
  far.position.z = -1.001e7;
  far.renderOrder = 1;
  const scene = new Scene();
  scene.add(near, far);
  resolveWorldTransforms(scene);
  const picking = renderer.createPickingService();
  const depth = renderer.createComputeBuffer({ size: 16 * 256 });
  try {
    renderer.render(scene, [view], undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels(target));
    const stride = renderer.copyDepthToComputeBuffer(target, depth);
    const values = new Float32Array(await renderer.readComputeBuffer(depth));
    picking.update(scene, view);
    const hit = await picking.pick({ viewport: view, ndcX: 0, ndcY: 0 });
    return {
      color: Array.from(pixels.slice(544, 548)),
      nearId: hit.nodeId === near.id,
      depth: values[8 * stride + 8],
      clear: values[0],
    };
  } finally {
    picking.dispose();
    depth.dispose();
    target.dispose();
    geometry.dispose();
    near.material.dispose();
    far.material.dispose();
    renderer.dispose();
  }
}
