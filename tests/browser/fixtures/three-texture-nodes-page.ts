import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/three-texture-nodes-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 1, height: 1 }),
    c = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  c.position.z = 2;
  const rows: { expected: number[]; actual: number[] }[] = [];
  try {
    for (let row = 0; row < 4; row++) {
      const expected = r187("expected");
      const imported = parseThreeObject(r187("toJSON"));
      try {
        resolveWorldTransforms(imported.root);
        native.render(
          imported.root,
          [createFullscreenViewport(c)],
          undefined,
          target,
        );
        rows.push({
          expected,
          actual: Array.from(
            new Uint8Array(await native.readPixels(target)),
          ).slice(0, 4),
        });
      } finally {
        imported.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    threeTextureNodes: typeof probe;
  }
}
window.threeTextureNodes = probe;
document.body.dataset.threeTextureNodes = "ready";
