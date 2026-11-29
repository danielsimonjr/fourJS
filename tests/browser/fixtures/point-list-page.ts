import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, createRenderStatistics } from "@fourjs/render";
import {
  WebglRenderer,
  registerPickingPipeline as registerGlPicking,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as registerGpuPicking,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Draws and picks separated pixel-centred points on the actual backend. */
export async function probePointLists(backend: "webgl" | "webgpu") {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  registerGlPicking();
  registerGpuPicking();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(16, 16);
  const statistics = createRenderStatistics();
  renderer.statistics = statistics;
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const target = new RenderTarget({ width: 16, height: 16 });
  const positions = new Float32Array([
    -7 / 16,
    -7 / 16,
    0,
    9 / 16,
    -7 / 16,
    0,
    1 / 16,
    9 / 16,
    0,
    1 / 16,
    1 / 16,
    0,
  ]);
  const geometry = new BufferGeometry({
    positions,
    indices: new Uint16Array([0, 1, 2]),
    mode: "points",
  });
  const material = new UnlitMaterial({ color: [1, 1, 1, 1] });
  const mesh = new Mesh(geometry, material);
  const scene = new Scene();
  scene.add(mesh);
  resolveWorldTransforms(scene);
  renderer.render(scene, [view], undefined, target);
  const pixels = new Uint8Array(await renderer.readPixels(target));
  let lit = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 128) lit++;
  const picking = renderer.createPickingService();
  picking.update(scene, view);
  const onPoint = await picking.pick({
    viewport: view,
    ndcX: 1 / 16,
    ndcY: 9 / 16,
  });
  const insideTriangle = await picking.pick({
    viewport: view,
    ndcX: 1 / 16,
    ndcY: 1 / 16,
  });
  picking.dispose();
  geometry.dispose();
  material.dispose();
  target.dispose();
  renderer.dispose();
  return {
    lit,
    ...statistics,
    hit: onPoint.nodeId === mesh.id,
    empty: insideTriangle.nodeId === undefined,
  };
}
