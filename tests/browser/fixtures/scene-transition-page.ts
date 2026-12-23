import {
  createSceneTransitionPass,
  RenderTarget,
  Texture,
} from "@fourjs/render";
import {
  registerEffectPipeline,
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/scene-transition-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function compare(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const texels = new Uint8Array([
    0, 0, 0, 255, 90, 0, 0, 255, 160, 0, 0, 255, 255, 0, 0, 255,
  ]);
  const mask = new Texture({
    width: 4,
    height: 1,
    data: texels,
    role: "data",
    filter: "nearest",
  });
  const from = new RenderTarget({ width: 4, height: 1 }),
    to = new RenderTarget({ width: 4, height: 1 }),
    target = new RenderTarget({ width: 4, height: 1 });
  const scene = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  try {
    native.render(
      scene,
      [{ ...view, clearColor: [0, 0, 1, 0.25] }],
      undefined,
      from,
    );
    native.render(
      scene,
      [{ ...view, clearColor: [1, 0, 0, 1] }],
      undefined,
      to,
    );
    const differences = [];
    for (const masked of [false, true]) {
      for (const progress of [0, 0.5, 1]) {
        native.renderEffect(
          createSceneTransitionPass({
            from,
            to,
            target,
            progress,
            mask: masked ? mask : undefined,
            threshold: 0.4,
          }),
        );
        const actual = new Uint8Array(await native.readPixels(target)),
          oracle = new Uint8Array(16);
        oracle.set(r187("oracle"));
        differences.push(
          Math.max(
            ...actual.map((value, index) => Math.abs(value - oracle[index])),
          ),
        );
      }
    }
    native.renderEffect(
      createSceneTransitionPass({
        from,
        to,
        target,
        progress: 0.5,
        mask,
        threshold: 0,
      }),
    );
    const hard = Array.from(new Uint8Array(await native.readPixels(target)));
    return { differences, hard };
  } finally {
    for (const resource of [mask, from, to, target, native]) resource.dispose();
  }
}
declare global {
  interface Window {
    compareSceneTransition: typeof compare;
  }
}
window.compareSceneTransition = compare;
document.body.dataset["transition"] = "ready";
