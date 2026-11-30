import { parseThreeMaterial } from "fourJS";
import { Mesh, Texture, RenderTarget } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
async function probe(
  backend: "webgl" | "webgpu",
  documents: unknown[],
  uuid: string,
) {
  registerStandardPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const t = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(255, 0, 0, 255),
    }),
    g = planeGeometry({ width: 2, height: 2 }),
    target = new RenderTarget({ width: 2, height: 2 });
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  c.position.z = 2;
  const reads: number[][] = [];
  try {
    for (const document of documents) {
      const { material } = parseThreeMaterial(document, {
        resolveTexture: (id) => (id === uuid ? t : null),
      });
      const scene = new Scene(),
        m = new Mesh(g, material);
      scene.add(c, m);
      resolveWorldTransforms(scene);
      r.render(scene, [createFullscreenViewport(c)], undefined, target);
      reads.push(
        Array.from(new Uint8Array(await r.readPixels(target)).subarray(0, 4)),
      );
      scene.remove(c, m);
      m.dispose();
      material.dispose();
    }
    return reads;
  } finally {
    r.dispose();
    target.dispose();
    g.dispose();
    t.dispose();
  }
}
declare global {
  interface Window {
    threeMaterialProbe: typeof probe;
  }
}
window.threeMaterialProbe = probe;
document.body.dataset.threeMaterial = "ready";
