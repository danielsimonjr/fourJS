import {
  MaskedEffectSequence,
  RenderTarget,
  createCopyEffect,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/composer-mask-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const n = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await n.initialize({ canvas: document.createElement("canvas") });
  const w = 12,
    h = 4,
    make = () => new RenderTarget({ width: w, height: h, depth: false }),
    src = make(),
    mask = make(),
    out = make();
  const sequence = new MaskedEffectSequence(),
    s = new Scene(),
    v = createFullscreenViewport(new OrthographicCamera());
  const frames = [];
  try {
    for (const [x, inverse, enabled] of [
      [0, false, true],
      [4, true, true],
      [8, false, false],
      [8, false, true],
    ] as const) {
      n.render(s, [{ ...v, clearColor: [0.8, 0.4, 0.2, 0.6] }], undefined, src);
      n.render(
        s,
        [
          { ...v, clearColor: [0, 0, 0, 1] },
          {
            ...v,
            id: "covered",
            x: x / w,
            width: 4 / w,
            clearColor: [1, 1, 1, 1],
          },
        ],
        undefined,
        mask,
      );
      sequence.render(
        n,
        src,
        [
          ...(enabled
            ? [{ kind: "mask" as const, coverage: mask.colorTexture, inverse }]
            : []),
          createCopyEffect(0.5),
          createCopyEffect(0.5),
          { kind: "clear-mask" },
          createCopyEffect(0.8),
        ],
        out,
      );
      const data = new Uint8Array(await n.readPixels(out)),
        expected = new Uint8Array(data.length);
      expected.set(r187("expected"));
      frames.push({
        difference: Math.max(...data.map((v, i) => Math.abs(v - expected[i]))),
        left: data[0],
        middle: data[16],
      });
    }
  } finally {
    for (const p of [sequence, src, mask, out, n]) p.dispose();
  }
  return frames;
}
declare global {
  interface Window {
    composerMaskProbe: typeof probe;
  }
}
window.composerMaskProbe = probe;
document.body.dataset.composerMask = "ready";
