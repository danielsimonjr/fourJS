import {
  Mesh,
  RenderTarget,
  SceneOptimizer,
  createRenderStatistics,
  resetRenderStatistics,
} from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Scene,
  Group,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/scene-optimizer-page.json" with { type: "json" };

const recorded = recordedPage(recording);
async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const stats = createRenderStatistics();
  r.statistics = stats;
  const s = new Scene(),
    c = new OrthographicCamera({
      left: -2,
      right: 2,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    target = new RenderTarget({ width: 64, height: 32 });
  c.position.z = 3;
  const g = planeGeometry({ width: 0.7, height: 1 }),
    m = new UnlitMaterial({ color: [1, 0.25, 0.5, 1] }),
    alt = new UnlitMaterial({ color: [0.25, 1, 0.5, 1] });
  for (let i = 0; i < 4; i++) {
    const a = new Group(),
      b = new Mesh(g, i % 2 ? m : alt);
    a.position.x = -1.5 + i;
    b.position.y = i % 2 ? 0.1 : -0.1;
    b.scale.x = i === 2 ? 0.75 : 1;
    a.add(b);
    s.add(a);
  }
  const view = {
    ...createFullscreenViewport(c),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const draw = async () => {
    resolveWorldTransforms(s);
    resetRenderStatistics(stats);
    r.render(s, [view], undefined, target);
    return {
      pixels: new Uint8Array(await r.readPixels(target)),
      draws: stats.drawCalls,
      triangles: stats.triangles,
    };
  };
  const opt = new SceneOptimizer(s);
  try {
    const src = await draw(),
      ref = r187("ref");
    opt.toBatchedMesh();
    const live = await draw();
    opt.dispose();
    opt.toBatchedMesh({ groupOrder: "static" });
    const batch = await draw();
    const refOptimized = r187("refOptimized");
    const count = (a: Uint8Array, b: Uint8Array) =>
      a.reduce((n, v, i) => n + Number(v !== b[i]), 0);
    const nativeDiff = count(src.pixels, batch.pixels),
      referenceDiff = count(batch.pixels, refOptimized),
      matches = count(ref, src.pixels),
      instances = opt.batches[0].instanceCount;
    opt.dispose();
    const restored = await draw();
    for (const child of [...s.children]) s.remove(child);
    g.setDrawRange(1, 5);
    g.addGroup(0, 6, 0);
    g.addGroup(0, 6, 0);
    g.addGroup(3, 3, 1);
    const first = new Mesh(g, [m, alt]),
      second = new Mesh(g, [m, alt]);
    first.position.x = -0.6;
    second.position.x = 0.6;
    second.scale.x = -1;
    s.add(first, second);
    const grouped = await draw();
    opt.toBatchedMesh();
    const groupedBatch = await draw();

    return {
      groupedBefore: grouped.draws,
      groupedAfter: groupedBatch.draws,
      groupedDiff: count(grouped.pixels, groupedBatch.pixels),
      liveDraws: live.draws,
      liveDiff: count(src.pixels, live.pixels),
      before: src.draws,
      after: batch.draws,
      restored: restored.draws,
      nativeDiff,
      referenceDiff,
      matches,
      instances,
      triangles: batch.triangles,
      restoredDiff: count(src.pixels, restored.pixels),
      litPixels: src.pixels.filter((v, i) => i % 4 === 0 && v > 200).length,
    };
  } finally {
    opt.dispose();
    r.dispose();
    target.dispose();
    g.dispose();
    m.dispose();
    alt.dispose();
  }
}
declare global {
  interface Window {
    sceneOptimizerProbe: typeof probe;
  }
}
window.sceneOptimizerProbe = probe;
document.body.dataset.sceneOptimizer = "ready";
