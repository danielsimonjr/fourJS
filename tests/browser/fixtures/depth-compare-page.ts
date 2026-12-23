import { planeGeometry } from "@fourjs/geometry";
import { ShaderGraphBuilder, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, sampleDepthCompare } from "@fourjs/render";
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
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/depth-compare-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean, linear: boolean, greater: boolean) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${linear} ${greater}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const geometry = planeGeometry({ width: 1, height: 2 });
  const material = new UnlitMaterial();
  const mesh = new Mesh(geometry, material);
  mesh.position.x = -0.5;
  const scene = new Scene();
  scene.add(mesh);
  resolveWorldTransforms(scene);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 1,
    far: 5,
  });
  camera.position.z = 2;
  const source = new RenderTarget({ width: 4, height: 2, depthTexture: true }),
    output = new RenderTarget({ width: 4, height: 2 });
  const b = new ShaderGraphBuilder("screen");
  const result = sampleDepthCompare(b, b.uniform("refDepth", "float"), {
    uv: b.uv().add([0.125, 0]),
    comparison: greater ? ">" : "<=",
    filter: linear ? "linear" : "nearest",
  });
  b.output.color = b.vec4(result, result, result, 1);
  const graph = b.graph();
  try {
    native.render(scene, [createFullscreenViewport(camera)], undefined, source);
    const frames = [];
    for (const value of [0, 0.5, 1]) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: output,
        effect: {
          kind: "graph",
          graph,
          sourceDepth: true,
          uniforms: { refDepth: value },
        },
      });
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(output))],
        expected: r187("expected"),
      });
    }
    return frames;
  } finally {
    for (const resource of [source, output, material, geometry, native])
      resource.dispose();
  }
}
declare global {
  interface Window {
    depthCompareProbe: typeof probe;
  }
}
window.depthCompareProbe = probe;
document.body.dataset.depthCompare = "ready";
