import { createTree } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/tree-generator-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compares the native baked physical bark and silhouette with recorded pixels of the original TSL material on r187 geometry. */
async function probe(gpu: boolean) {
  const r187 = recorded.inOrder("trees");
  registerStandardPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 96, height: 96 });
  const result = [];
  try {
    for (const [seed, close] of [
      [1, false],
      [87, false],
      [1, true],
    ] as const) {
      const barkScale = [3, 0.7, 1.5] as const;
      const barkColor = 0xa07055;
      const tree = createTree(
        { seed },
        undefined,
        close ? { barkColor, barkScale, textureSize: 2048 } : undefined,
      );
      const scene = new Scene().add(tree);
      scene.ambientLight.fill(1);
      resolveWorldTransforms(scene);
      const half = close ? 1 : 8,
        center = close ? 1.15 : 7.8;
      const c = new OrthographicCamera({
        left: -half,
        right: half,
        bottom: -half,
        top: half,
        near: 0.1,
        far: 100,
      });
      c.position.set(0, center, 25);
      resolveWorldTransforms(c);
      native.render(
        scene,
        [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 0] }],
        undefined,
        target,
      );
      const actual = new Uint8Array(await native.readPixels(target)),
        expected: Uint8Array = r187("frame");
      let covered = 0,
        mismatch = 0,
        error = 0,
        maxError = 0;
      const shades = new Set<number>();
      for (let i = 0; i < actual.length; i += 4) {
        const a = actual[i] > 0,
          b = expected[i] > 0;
        if (a !== b) mismatch++;
        if (a && b) {
          covered++;
          shades.add(actual[i]);
          for (let channel = 0; channel < 3; channel++) {
            const e = Math.abs(actual[i + channel] - expected[i + channel]);
            error += e;
            maxError = Math.max(maxError, e);
          }
        }
      }
      result.push({
        close,
        covered,
        mismatch,
        mean: error / (3 * covered),
        maxError,
        shades: shades.size,
      });
      tree.geometry.dispose();
      tree.material.dispose();
      tree.dispose();
    }
    return result;
  } finally {
    target.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    treeGeneratorProbe: typeof probe;
  }
}
window.treeGeneratorProbe = probe;
document.body.dataset["treeGenerator"] = "ready";
