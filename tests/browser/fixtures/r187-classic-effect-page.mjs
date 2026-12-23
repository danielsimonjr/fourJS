import { planeGeometry } from "@fourjs/geometry";
import { ShaderGraphBuilder, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/r187-classic-effect-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.classicEffectProbe = async () => {
  const r187 = recorded.inOrder("page");
  registerNodeMaterialPipeline();
  const native = new WebglRenderer();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  const scene = new Scene();
  const geometry = planeGeometry({ width: 2, height: 2 });
  const mat = new UnlitMaterial({ color: [1, 0, 0, 1] });
  scene.add(new Mesh(geometry, mat), camera);
  camera.position.set(0, 0, 3);
  resolveWorldTransforms(scene);
  const input = new RenderTarget({ width: 8, height: 8 }),
    target = new RenderTarget({ width: 8, height: 8 });
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("source").swizzle("zyxw");
  const graph = b.graph();
  const frames = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const enabled of [true, false]) {
      const expected = r187("pixels");
      // The native renderer uses an externally driven frame. It must submit
      // once on the next frame, with no stale effect after removal.
      await new Promise(requestAnimationFrame);
      native.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        input,
      );
      if (enabled)
        native.renderEffect({
          kind: "effect",
          source: input.colorTexture,
          target,
          effect: { kind: "graph", graph },
        });
      const actual = new Uint8Array(
        await native.readPixels(enabled ? target : input),
      );
      if (!actual.every((v, i) => v === expected[i]))
        throw Error(
          "effect " +
            enabled +
            " " +
            actual.slice(0, 4) +
            " vs " +
            expected.slice(0, 4),
        );
      frames.push(Array.from(actual.slice(0, 4)));
    }
    return frames;
  } finally {
    for (const resource of [geometry, mat, input, target, native])
      resource.dispose();
  }
};
document.body.dataset.classicEffect = "ready";
