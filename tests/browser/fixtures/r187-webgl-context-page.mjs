import { WebglRenderer } from "@fourjs/render-webgl";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { Mesh, RenderTarget, saveRendererState } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/r187-webgl-context-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const once = (canvas, event) =>
  new Promise((resolve) =>
    canvas.addEventListener(event, resolve, { once: true }),
  );
window.webglContextProbe = async () => {
  const r187 = recorded.inOrder("page");
  const canvas = document.createElement("canvas");
  const native = new WebglRenderer();
  const target = new RenderTarget({ width: 8, height: 8 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 2);
  const geometry = planeGeometry({ width: 1, height: 1 });
  const material = new UnlitMaterial({ color: [1, 0, 0, 1] });
  scene.add(new Mesh(geometry, material), camera);
  resolveWorldTransforms(scene);
  const rows = [];
  try {
    await native.initialize({ canvas, antialias: false });
    const context = canvas.getContext("webgl2");
    const extension = context.getExtension("WEBGL_lose_context");
    if (!extension) throw Error("WEBGL_lose_context required");
    for (const frame of [0, 1]) {
      if (frame) {
        const lost = once(canvas, "webglcontextlost");
        extension.loseContext();
        await lost;
        if (!native.contextLost) throw Error("loss");
        const restored = once(canvas, "webglcontextrestored");
        // Let Chromium finish dispatching the cancelable loss event before restoration.
        await new Promise(requestAnimationFrame);
        extension.restoreContext();
        await restored;
        if (native.contextLost) throw Error("restoration");
      }
      const scale = frame + 1;
      native.resize(8, 8, scale);
      if (native.capabilities.canvasAntialias !== r187("antialias"))
        throw Error("antialias");
      const size = r187("buffer size");
      if (size[0] !== canvas.width || size[1] !== canvas.height)
        throw Error("size");
      const view = {
        ...createFullscreenViewport(camera),
        normalized: true,
        x: 1 / 8,
        y: 2 / 8,
        width: 5 / 8,
        height: 4 / 8,
      };
      native.render(scene, [view]);
      if (!context.isEnabled(context.SCISSOR_TEST)) throw Error("scissor test");
      for (const [parameter, expected] of [
        [context.VIEWPORT, r187("viewport")],
        [context.SCISSOR_BOX, r187("scissor")],
      ]) {
        if (context.getParameter(parameter).join() !== expected.join())
          throw Error("viewport/scissor");
      }
      const bound = r187("bound state");
      const saved = saveRendererState({
        getRenderTarget: () => target,
        getActiveCubeFace: () => bound.face,
        getActiveMipmapLevel: () => bound.level,
        getClearAlpha: () => bound.alpha,
        getClearColor: (out) => out.set(...bound.color),
      });
      if (
        saved.renderTarget !== target ||
        saved.activeCubeFace !== bound.face ||
        saved.activeMipmapLevel !== bound.level ||
        saved.clearAlpha !== bound.alpha ||
        saved.clearColor.b !== bound.color[2]
      )
        throw Error("bound target");
      native.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 1, 1] }],
        undefined,
        target,
      );
      const actual = new Uint8Array(await native.readPixels(target)),
        expected = r187("pixels");
      if (
        actual.length !== expected.length ||
        !actual.every((value, i) => value === expected[i])
      )
        throw Error("restored framebuffer");
      rows.push([actual[2], actual[4 * 36], actual[4 * 36 + 2]]);
    }
    return rows;
  } finally {
    geometry.dispose();
    material.dispose();
    target.dispose();
    native.dispose();
  }
};
document.body.dataset.webglContextProbe = "ready";
