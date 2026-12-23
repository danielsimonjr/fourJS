import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ShaderFunction,
  mergeShaderInputContexts,
  overrideShaderInputs,
} from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-input-context-page.json" with { type: "json" };

const recorded = recordedPage(recording);

function sampleContext(map) {
  const b = new NodeMaterialBuilder();
  const uv = b.vec2(b.uniform("phase", "float"), 0.5);
  const under = b.withDefaultTextureUv(uv, () => b.texture(map));
  const outside = b.texture(map, [0.75, 0.5]);
  b.output.color = b.vec4(
    under.swizzle("x"),
    outside.swizzle("x"),
    under.swizzle("z"),
    1,
  );
  return b.build();
}
function overrideExpression(mode) {
  const source = new NodeMaterialBuilder();
  const x = source.constant(16 / 255),
    y = source.constant(24 / 255),
    sum = x.add(y);
  source.output.color = source.vec4(sum, x, y, 1);
  const graph = source.graph();
  const b = new NodeMaterialBuilder();
  const phase = b.uniform("phase", "float");
  const replacements = new Map();
  if (mode === "overrideNode") {
    const originalX = overrideShaderInputs(b, graph, x.nodeId, new Map());
    replacements.set(x.nodeId, originalX.add(phase));
  } else if (mode === "overrideNodes") {
    replacements.set(x.nodeId, phase);
    replacements.set(y.nodeId, phase.multiply(0.5));
  } else {
    replacements.set(sum.nodeId, phase.multiply(2));
  }
  b.output.color = overrideShaderInputs(b, graph, graph.color, replacements);
  return b.build();
}
function layeredArguments() {
  const definition = new NodeMaterialBuilder();
  const left = definition.uniform("left", "float"),
    right = definition.uniform("right", "float");
  const result = left.add(right.multiply(2));
  definition.output.color = definition.vec4(result, 0, 0, 1);
  const blend = new ShaderFunction({
    name: "blend",
    parameters: ["left", "right"],
    graph: definition.graph(),
    result: result.nodeId,
  });
  const source = new NodeMaterialBuilder(),
    x = source.constant(0.1),
    y = source.constant(0.2);
  source.output.color = source.vec4(
    blend.call(source, { right: y, left: x }),
    x,
    y,
    1,
  );
  const graph = source.graph(),
    b = new NodeMaterialBuilder(),
    phase = b.uniform("phase", "float");
  const scope = mergeShaderInputContexts(
    {
      overrides: new Map([
        [x.nodeId, phase],
        [y.nodeId, b.constant(1)],
      ]),
    },
    { overrides: new Map([[y.nodeId, phase.multiply(0.5)]]) },
  );
  b.output.color = overrideShaderInputs(b, graph, graph.color, scope);
  return b.build();
}
window.shaderInputContextProbe = async (gpu, utilities = false) => {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${utilities ? "layered" : "contexts"}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 1, height: 1 });
  const geo = planeGeometry({ width: 2, height: 2 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const data = Uint8Array.of(32, 40, 80, 255, 160, 88, 224, 255);
  const map = new Texture({
    width: 2,
    height: 1,
    data,
    filter: "nearest",
    mipmaps: false,
  });
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const mode of utilities
      ? ["layered"]
      : [
          "context",
          "ContextNode",
          "overrideNode",
          "overrideNodes",
          "OverrideContextNode",
        ]) {
      const scope = mode === "context" || mode === "ContextNode";
      const material = utilities
        ? layeredArguments()
        : scope
          ? sampleContext(map)
          : overrideExpression(mode);
      const scene = new Scene();
      scene.add(new Mesh(geo, material));
      try {
        resolveWorldTransforms(scene);
        for (const pass of [0, 1]) {
          const n = 32 * (pass + 1);
          const value = scope ? (pass ? 0.75 : 0.25) : n / 255;
          material.setUniform("phase", value);
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          const expected = utilities
            ? [n * 2, n, n / 2, 255]
            : scope
              ? [pass ? 160 : 32, 160, pass ? 224 : 80, 255]
              : mode === "overrideNode"
                ? [n + 40, n + 16, 24, 255]
                : mode === "overrideNodes"
                  ? [n * 1.5, n, n / 2, 255]
                  : [n * 2, 16, 24, 255];
          const actual = new Uint8Array(await native.readPixels(target));
          const reference = r187("pixel");
          rows.push({
            mode,
            pass,
            actual: [...actual].slice(0, 4),
            reference,
            expected,
          });
        }
      } finally {
        material.dispose();
      }
    }
    return rows;
  } finally {
    for (const item of [geo, target, map, native]) item.dispose();
  }
};
document.body.dataset.shaderInputContext = "ready";
