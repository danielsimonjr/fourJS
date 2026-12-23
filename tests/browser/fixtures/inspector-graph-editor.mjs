import { ShaderGraphInspector } from "fourJS/diagnostics";
import { NodeMaterial } from "@fourjs/materials";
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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-graph-editor.json" with { type: "json" };

const recorded = recordedPage(recording);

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
window.beginGraphComparisons = async (gpu) => {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const src = new RenderTarget({ width: 1, height: 1, depth: false }),
    out = new RenderTarget({ width: 1, height: 1, depth: false });
  const backend = gpu ? "webgpu" : "webgl";
  window.captureGraph = async (color, multiplier, mix) => {
    const reference = recorded(
      `${backend} graph ${JSON.stringify([color, multiplier, mix])}`,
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
    };
  };
  let live;
  window.beginGraphUniforms = () => {
    const graph = {
      domain: "screen",
      nodes: [
        { kind: "uniform", type: "vec4", name: "tint" },
        { kind: "uniform", type: "float", name: "gain" },
        { kind: "binary", op: "multiply", left: 0, right: 1 },
      ],
      color: 2,
    };
    const start = [0.8, 0.4, 0.2, 1];
    live = new NodeMaterial(graph, { uniforms: { tint: start, gain: 1 } });
    let rebuilds = 0;
    editor.add(
      "Live uniforms",
      graph,
      () => {
        rebuilds++;
      },
      () => live,
    );
    editor.select("Live uniforms");
    const effect = {
      kind: "graph",
      graph,
      uniforms: {
        get tint() {
          return Array.from(live.getUniform("tint"));
        },
        get gain() {
          return live.getUniform("gain")[0];
        },
      },
    };
    window.captureGraphUniforms = async (color, strength) => {
      const reference = recorded(
        `${backend} uniforms ${JSON.stringify([color, strength])}`,
      );
      native.renderEffect({
        kind: "effect",
        source: src.colorTexture,
        target: out,
        effect,
      });
      return {
        pixel: Array.from(new Uint8Array(await native.readPixels(out))),
        reference,
        rebuilds,
      };
    };
  };
  window.reopenGraph = () => {
    editor.dispose();
    graph = original;
    mount();
  };
  window.endGraph = () => {
    editor.dispose();
    live?.dispose();
    src.dispose();
    out.dispose();
    native.dispose();
  };
};
document.body.dataset.graphEditor = "ready";
