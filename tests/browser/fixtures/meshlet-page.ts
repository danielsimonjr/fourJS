import {
  BufferGeometry,
  buildMeshletLODs,
  buildMeshlets,
} from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { RenderTarget } from "@fourjs/render";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { MeshletDraw, WebgpuMeshletDraw } from "fourJS";

/** Compares GPU-generated meshlet draws with CPU-selected native indexed output. */
export async function probeMeshletDraws() {
  const canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 24;
  const renderer = new WebgpuRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(48, 24);
  const target = new RenderTarget({ width: 48, height: 24 }),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  camera.position.set(0, 0, 2);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const geometry = new BufferGeometry({
    positions: Float32Array.of(
      -0.95,
      -0.8,
      0,
      -0.1,
      -0.8,
      0,
      -0.5,
      0.8,
      0,
      0.05,
      -0.8,
      0,
      0.9,
      -0.8,
      0,
      0.5,
      0.8,
      0,
      3,
      -0.8,
      0,
      4,
      -0.8,
      0,
      3.5,
      0.8,
      0,
    ),
  });
  const source = buildMeshletLODs(geometry, { maxTriangles: 1, ratios: [1] });
  const data = {
    geometry: source.geometry,
    levels: [
      source.levels[0],
      {
        ...buildMeshlets(source.geometry, {
          firstTriangle: 1,
          triangleCount: 1,
        }),
        error: 1,
      },
    ],
  };
  const material = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const gpu = new WebgpuMeshletDraw(renderer, data, material),
    cpu = new MeshletDraw(data, material);
  const scene = new Scene();
  const result = [];
  try {
    for (const [x, budget] of [
      [0, 0],
      [0, 16],
      [-3.5, 0],
      [0, 0],
    ]) {
      const frames = [];
      for (const draw of [gpu, cpu]) {
        scene.add(draw.mesh);
        draw.mesh.position.set(x, 0, 0);
        draw.update(camera, 24, { maxPixelError: budget, cullBackfaces: true });
        resolveWorldTransforms(scene);
        renderer.render(scene, [view], undefined, target);
        frames.push(new Uint8Array(await renderer.readPixels(target)));
        scene.remove(draw.mesh);
      }
      const [a, b] = frames;
      result.push({
        equal: a.every((v, i) => v === b[i]),
        red: [12, 24, 36].map((col) => a[4 * (11 * 48 + col)]),
      });
    }
    return result;
  } finally {
    gpu.dispose();
    cpu.dispose();
    source.geometry.dispose();
    geometry.dispose();
    material.dispose();
    target.dispose();
    renderer.dispose();
  }
}
