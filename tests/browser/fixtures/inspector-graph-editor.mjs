import { ShaderGraphInspector } from "fourJS/diagnostics";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import * as T from "three/webgpu";
import { TSLGraphLoader } from "three/addons/inspector/extensions/tsl-graph/TSLGraphLoader.js";

const first = [0.1, 0.2, 0.4, 1],
  second = [0.75, 0.25, 0.5, 1];
const original = {
  domain: "screen",
  nodes: [{ kind: "constant", type: "vec4", value: first }],
  color: 0,
};
const initial = {
  ...original,
  nodes: [{ kind: "constant", type: "vec4", value: second }],
};
const name = "Editor probe";
const host = document.createElement("section");
document.body.append(host);
let graph = original;
let editor;
function mount() {
  editor = new ShaderGraphInspector(host, localStorage);
  editor.add(name, original, (v) => {
    graph = v;
  });
  editor.add("Second", initial, () => {});
}
mount();
const loader = new TSLGraphLoader();
window.beginGraphComparisons = async (gpu) => {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const src = new RenderTarget({ width: 1, height: 1, depth: false }),
    out = new RenderTarget({ width: 1, height: 1, depth: false });
  const three = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await three.init();
  three.outputColorSpace = T.LinearSRGBColorSpace;
  const material = new T.MeshBasicNodeMaterial();
  material.userData.graphId = "edited";
  const quad = new T.QuadMesh(material),
    target = new T.RenderTarget(1, 1);
  window.captureGraph = async (color, multiplier) => {
    const vector = (values) => "vec4(" + values.join(",") + ")";
    const expression = multiplier
      ? vector(color) + ".mul(" + vector(multiplier) + ")"
      : vector(color);
    const code =
      "function tslGraph(material) { material.fragmentNode = " +
      expression +
      "; }";
    const expected = multiplier
      ? color.map((v, i) => v * multiplier[i])
      : color;
    loader
      .parse({
        materials: {
          edited: { code, imports: [{ from: "three/tsl", imports: ["vec4"] }] },
        },
      })
      .apply(quad);
    TSLGraphLoader.setGraph(name, { color: expected });
    three.setRenderTarget(target);
    quad.render(three);
    const reference = Array.from(
      await three.readRenderTargetPixelsAsync(target, 0, 0, 1, 1),
    );
    native.renderEffect({
      kind: "effect",
      source: src.colorTexture,
      target: out,
      effect: { kind: "graph", graph },
    });
    const pixel = Array.from(new Uint8Array(await native.readPixels(out)));
    return {
      pixel,
      reference,
      nodeCount: graph.nodes.length,
      selected: graph.color,
      upstreamSaved: TSLGraphLoader.getGraph(name).color,
    };
  };
  window.reopenGraph = () => {
    editor.dispose();
    graph = original;
    mount();
  };
  window.endGraph = () => {
    editor.dispose();
    src.dispose();
    out.dispose();
    native.dispose();
    target.dispose();
    material.dispose();
    three.dispose();
    TSLGraphLoader.deleteGraph(name);
  };
};
document.body.dataset.graphEditor = "ready";
