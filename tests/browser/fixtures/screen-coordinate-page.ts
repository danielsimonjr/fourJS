import { ShaderGraphBuilder } from "@fourjs/materials";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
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
import * as T from "three/webgpu";
import { screenCoordinate, screenSize, vec4 } from "three/tsl";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const source = new RenderTarget({ width: 2, height: 2 });
  const blank = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  native.render(blank, [view], undefined, source);
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(
    b.screenCoordinate().divide(b.screenSize()),
    b.screenSize().swizzle("x").divide(8),
    1,
  );
  const graph = b.graph();
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  cam.position.z = 2;
  const quad = new T.PlaneGeometry(2, 2),
    mat = new T.MeshBasicNodeMaterial();
  mat.fragmentNode = vec4(
    screenCoordinate.div(screenSize),
    screenSize.x.div(8),
    1,
  );
  scene.add(new T.Mesh(quad, mat));
  const frames = [];
  try {
    for (const [w, h] of [
      [4, 3],
      [6, 4],
    ]) {
      const target = new RenderTarget({ width: w, height: h }),
        rt = new T.RenderTarget(w, h);
      rt.texture.colorSpace = T.NoColorSpace;
      try {
        ref.setRenderTarget(rt);
        ref.render(scene, cam);
        const raw = await ref.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
        const expected: number[] = [];
        for (let y = 0; y < h; y++) {
          const row = gpu ? h - 1 - y : y;
          expected.push(...raw.slice(row * w * 4, (row + 1) * w * 4));
        }
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          effect: { kind: "graph", graph },
        });
        const actual = [...new Uint8Array(await native.readPixels(target))];
        const rect = { x: 1, y: 1, width: 2, height: 1 };
        native.render(
          blank,
          [{ ...view, clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        native.renderEffect({
          kind: "effect",
          source: source.colorTexture,
          target,
          rect,
          effect: { kind: "graph", graph },
        });
        const crop = [...new Uint8Array(await native.readPixels(target))];
        frames.push({ w, h, actual, expected, crop });
      } finally {
        target.dispose();
        rt.dispose();
      }
    }
    return frames;
  } finally {
    source.dispose();
    native.dispose();
    quad.dispose();
    mat.dispose();
    await ref.dispose();
  }
}
declare global {
  interface Window {
    screenCoordinateProbe: typeof probe;
  }
}
window.screenCoordinateProbe = probe;
document.body.dataset.screenCoordinate = "ready";
