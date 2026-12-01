import { ShaderGraphInspector } from "fourJS/diagnostics";
import { NodeMaterial } from "@fourjs/materials";
import { uniform } from "three/tsl";
import TSLGraphEditor from "three/addons/inspector/extensions/tsl-graph/TSLGraphEditor.js";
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
  window.captureGraph = async (color, multiplier, mix) => {
    const vector = (values) => "vec4(" + values.join(",") + ")";
    let expression = multiplier
      ? vector(color) + ".mul(" + vector(multiplier) + ")"
      : vector(color);
    if (mix !== undefined)
      expression = "mix(" + expression + ",vec4(0,1,0,1)," + mix + ")";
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
          edited: {
            code,
            imports: [{ from: "three/tsl", imports: ["vec4", "mix"] }],
          },
        },
      })
      .apply(quad);
    TSLGraphLoader.setGraph(name, {
      color:
        mix === undefined
          ? expected
          : expected.map(
              (value, i) => value * (1 - mix) + [0, 1, 0, 1][i] * mix,
            ),
    });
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
    const tint = uniform(new T.Vector4(...start)),
      gain = uniform(1);
    material.fragmentNode = tint.mul(gain);
    material.needsUpdate = true;
    const referenceVersion = material.version;
    const referenceEditor = Object.create(TSLGraphEditor.prototype);
    referenceEditor.uniforms = { tint, gain };
    referenceEditor.material = material;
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
      referenceEditor._updateUniforms([
        { name: "tint", uniformType: "vec4", value: color },
        { name: "gain", uniformType: "float", value: strength },
      ]);
      // The network editor owns code persistence. This fixture exercises live draws.
      clearTimeout(referenceEditor._codeSaveTimeout);
      three.setRenderTarget(target);
      quad.render(three);
      const reference = Array.from(
        await three.readRenderTargetPixelsAsync(target, 0, 0, 1, 1),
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
        versionChanged: material.version !== referenceVersion,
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
    target.dispose();
    material.dispose();
    three.dispose();
    TSLGraphLoader.deleteGraph(name);
  };
};
document.body.dataset.graphEditor = "ready";
