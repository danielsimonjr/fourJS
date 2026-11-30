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
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compares incoming near, equal and far fragments to an opaque resident in color and ID targets. */
export async function probeDepthFunctions(
  backend: "webgl" | "webgpu",
  reversedDepthBuffer = false,
) {
  glPicking();
  gpuPicking();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas, reversedDepthBuffer });
  renderer.resize(8, 8);
  const geometry = planeGeometry({ width: 2, height: 2 });
  const red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    green = new UnlitMaterial({ color: [0, 1, 0, 1] });
  const base = new Mesh(geometry, red),
    overlay = new Mesh(geometry, green);
  overlay.renderOrder = 1;
  const scene = new Scene();
  scene.add(base, overlay);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 3);
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = createFullscreenViewport(camera),
    target = new RenderTarget({ width: 8, height: 8 });
  const picking = renderer.createPickingService();
  const samples: Record<string, { color: number[]; id: number[] }> = {};
  try {
    for (const func of [
      undefined,
      "never",
      "less",
      "equal",
      "lequal",
      "greater",
      "notequal",
      "gequal",
      "always",
    ] as const) {
      if (func) green.depthFunc = func;
      const values = { color: [] as number[], id: [] as number[] };
      for (const z of [0.5, 0, -0.5]) {
        overlay.position.set(0, 0, z);
        resolveWorldTransforms(scene);
        renderer.render(scene, [view], undefined, target);
        const pixels = new Uint8Array(await renderer.readPixels(target));
        values.color.push(Number(pixels[(4 * 8 + 4) * 4 + 1] === 255));
        picking.update(scene, view);
        values.id.push(
          Number(
            (await picking.pick({ viewport: view, ndcX: 0, ndcY: 0 }))
              .nodeId === overlay.id,
          ),
        );
      }
      samples[func ?? "default"] = values;
    }
    return samples;
  } finally {
    picking.dispose();
    target.dispose();
    geometry.dispose();
    red.dispose();
    green.dispose();
    renderer.dispose();
  }
}
