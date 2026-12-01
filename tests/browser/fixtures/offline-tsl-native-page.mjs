import { RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";

window.nativeOfflineTsl = async (gpu, graph, pixels, frames) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const input = new RenderTarget({ width: 4, height: 4 });
  const output = new RenderTarget({ width: 4, height: 4 });
  const map = new Texture({
    width: 4,
    height: 4,
    data: new Uint8Array(pixels),
    filter: "linear",
    mipmaps: true,
    wrap: "repeat",
  });
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    renderer.render(
      new Scene(),
      [createFullscreenViewport(new OrthographicCamera())],
      undefined,
      input,
    );
    const rows = [];
    for (const [cap, clock] of frames) {
      renderer.renderTime = clock;
      renderer.renderEffect({
        kind: "effect",
        source: input.colorTexture,
        target: output,
        effect: {
          kind: "graph",
          graph,
          uniforms: { iResolution: [4, 4], cap },
          textures: { iChannel0: map },
        },
      });
      rows.push(Array.from(new Uint8Array(await renderer.readPixels(output))));
    }
    return rows;
  } finally {
    renderer.dispose();
    map.dispose();
    input.dispose();
    output.dispose();
  }
};
document.body.dataset.offlineTsl = "ready";
