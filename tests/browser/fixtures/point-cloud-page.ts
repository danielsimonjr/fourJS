import { BufferGeometry } from "@fourjs/geometry";
import { PointMaterial } from "@fourjs/materials";
import { PointCloud, RenderTarget, Texture } from "@fourjs/render";
import {
  registerStandardPipeline,
  registerPickingPipeline as glPick,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerPickingPipeline as gpuPick,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";

/** Samples an indexed, alpha-tested point cloud at two distinct view depths. */
export async function pointCloudProbe(backend: "webgl" | "webgpu") {
  glPick();
  gpuPick();
  registerStandardPipeline();
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(32, 32);
  const picking = r.createPickingService(),
    target = new RenderTarget({ width: 32, height: 32 });
  const source = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(-1, 0, -2, 0, 0, -2, 2, 0, -4),
    colors: Float32Array.of(1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1),
    indices: Uint16Array.of(2, 0),
  });
  const texture = new Texture({
    width: 2,
    height: 1,
    data: Uint8Array.of(255, 255, 255, 0, 255, 255, 255, 255),
    role: "data",
    filter: "nearest",
  });
  const material = new PointMaterial({
    size: 8,
    sizeAttenuation: false,
    vertexColors: true,
    map: texture,
    alphaCutoff: 0.5,
  });
  const cloud = new PointCloud(source, material),
    scene = new Scene(),
    camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: 1,
      near: 0.1,
      far: 20,
    });
  scene.add(camera, cloud);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const results = [];
  try {
    for (const attenuate of [false, true]) {
      material.sizeAttenuation = attenuate;
      material.size = attenuate ? 2 : 8;
      r.render(scene, [view], undefined, target);
      const bytes = new Uint8Array(await r.readPixels(target));
      picking.update(scene, view);
      const row = [];
      for (let x = 0; x < 32; x++) {
        const i = 4 * (16 * 32 + x);
        const hit = await picking.pick({
          viewport: view,
          ndcX: (x + 0.5) / 16 - 1,
          ndcY: 0.03125,
        });
        row.push([
          bytes[i],
          bytes[i + 1],
          bytes[i + 2],
          Number(hit.nodeId === cloud.id),
        ]);
      }
      results.push(row);
    }
    return results;
  } finally {
    picking.dispose();
    cloud.dispose();
    source.dispose();
    material.dispose();
    texture.dispose();
    target.dispose();
    r.dispose();
  }
}
