import { Engine } from "@babylonjs/core/Engines/engine.js";
import { Scene as BScene } from "@babylonjs/core/scene.js";
import { FrameGraph } from "@babylonjs/core/FrameGraph/frameGraph.js";
import { FrameGraphClearTextureTask } from "@babylonjs/core/FrameGraph/Tasks/Texture/clearTextureTask.js";
import { FrameGraphCopyToBackbufferColorTask } from "@babylonjs/core/FrameGraph/Tasks/Texture/copyToBackbufferColorTask.js";
import { RenderGraph, RenderTarget, COPY_EFFECT } from "@fourjs/render";
import { WebglRenderer, registerEffectPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
const width = 16,
  height = 8;
const color = [32 / 255, 96 / 255, 180 / 255, 1];
const canvas = () =>
  Object.assign(document.createElement("canvas"), { width, height });
async function reference() {
  const engine = new Engine(canvas(), false, { preserveDrawingBuffer: true });
  const graph = new FrameGraph(new BScene(engine));
  try {
    const clear = new FrameGraphClearTextureTask("clear", graph);
    clear.targetTexture = graph.textureManager.createRenderTargetTexture(
      "msaa",
      {
        size: { width, height },
        sizeIsPercentage: false,
        options: { samples: 1, types: [0], formats: [5] },
      },
    );
    clear.clearDepth = false;
    clear.clearStencil = false;
    clear.color.set(...color);
    graph.addTask(clear);
    const copy = new FrameGraphCopyToBackbufferColorTask("copy", graph);
    copy.sourceTexture = clear.outputTexture;
    graph.addTask(copy);
    await graph.buildAsync(true);
    engine.beginFrame();
    graph.execute();
    engine.endFrame();
    return Array.from(await engine.readPixels(0, 0, width, height));
  } finally {
    graph.dispose();
    engine.dispose();
  }
}
window.graphCheck = async (gpu) => {
  const expected = await reference();
  registerEffectPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const graph = new RenderGraph();
  const target = new RenderTarget({ width, height });
  try {
    await renderer.initialize({ canvas: canvas() });
    renderer.resize(width, height);
    const scene = new Scene();
    const view = {
      ...createFullscreenViewport(new PerspectiveCamera()),
      clearColor: color,
    };
    graph.addPass(
      "clear",
      { root: scene, views: [view] },
      { transient: { scale: 1, samples: 4, persistent: true } },
    );
    graph.addPass(
      "resolve-copy",
      {
        kind: "effect",
        source: target.colorTexture,
        target,
        effect: COPY_EFFECT,
      },
      { inputs: ["clear"], sourceTransient: "clear" },
    );
    if (graph.validate().length)
      throw new Error("Unexpected graph validation finding");
    const pool = renderer.transientTargetPool();
    const plan = graph.compile(renderer, { width, height });
    const passes = graph.execute(renderer);
    const actual = Array.from(
      new Uint8Array(await renderer.readPixels(target)),
    );
    const slot = graph.transientTarget("clear");
    const bytes = [pool.byteLength];
    const compute = renderer.capabilities.computeShaders === true;
    const dispatch = typeof renderer.compute === "function";
    graph.dispose();
    bytes.push(pool.byteLength);
    target.dispose();
    renderer.dispose();
    bytes.push(pool.byteLength);
    return {
      expected,
      actual,
      bytes,
      passes,
      slots: plan.slots.length,
      planned: plan.byteLength,
      destroyed: slot.disposed,
      compute,
      dispatch,
    };
  } finally {
    graph.dispose();
    target.dispose();
    renderer.dispose();
  }
};
