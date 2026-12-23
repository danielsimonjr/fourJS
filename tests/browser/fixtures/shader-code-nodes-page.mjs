import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderCall,
  shaderCodeNode,
  shaderExpressionNode,
  shaderFunctionCallNode,
  shaderFunctionNode,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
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
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  CODE_NODE_INPUTS,
  EXPRESSION_TRIPLES,
  expectedAddQuarterLane,
  expectedExpression,
  expectedFade,
  expectedQuarterLane,
} from "./shader-code-nodes-expected.mjs";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-code-nodes-page.json" with { type: "json" };

const r187 = recordedPage(recording);

/**
 * Clear colour, also of the recorded r187 rows. Every row writes channels strictly inside
 * (0.05, 0.9), so a row that failed to draw reads back as this constant on both
 * renderers and the spec's off-clear check fails instead of agreeing.
 */
const CLEAR = [0.05, 0.1, 0.15, 1];

/** One column per input case, so a row varies across its target. */
const COLUMNS = CODE_NODE_INPUTS.length;

/**
 * Snippet spellings per backend. WebGL 2 and WebGPU do not share one source
 * string: the GLSL row says `vec4(...)`, the WGSL row `vec4<f32>(...)`.
 */
const FADE = {
  glsl: "vec4 fade(float x) { return vec4(x, x + 0.25, 1.0 - x, 1.0); }",
  wgsl: "fn fade(x: f32) -> vec4<f32> { return vec4<f32>(x, x + 0.25, 1.0 - x, 1.0); }",
};

const ADD_QUARTER = {
  glsl: "float addQuarter(float x) { return x + 0.25; }",
  wgsl: "fn addQuarter(x: f32) -> f32 { return x + 0.25; }",
};

const QUARTER = {
  glsl: "float quarter(float x) { return x * 0.25; }",
  wgsl: "fn quarter(x: f32) -> f32 { return x * 0.25; }",
};

const SCAVED = {
  glsl: "float scaled(float x) { return quarter(x); }",
  wgsl: "fn scaled(x: f32) -> f32 { return quarter(x); }",
};

/** An `ExpressionNode` snippet for one constant triple and language. */
function expressionSnippet(language, [r, g, b]) {
  return language === "wgsl"
    ? `vec4<f32>(${r}, ${g}, ${b}, 1.0)`
    : `vec4(${r}, ${g}, ${b}, 1.0)`;
}

/**
 * The named-comparison rows. `native` builds the fourJS graph for one column and
 * returns the expression to shade; `expected` is the CPU value that both fourJS
 * and the recorded r187 row must reproduce.
 * The input is a live uniform so the row is not a compile-time constant.
 */
const caseRows = [
  {
    name: "ExpressionNode",
    // Constant by design: the row varies because each column is a distinct
    // triple, which is what r187's `expression(snippet, "vec4")` writes.
    variesByColumn: true,
    expected: (_input, column) =>
      expectedExpression(EXPRESSION_TRIPLES[column]),
    native: (b, language, column) =>
      shaderExpressionNode(
        b,
        expressionSnippet(language, EXPRESSION_TRIPLES[column]),
        "vec4",
      ),
  },
  {
    name: "expression",
    variesByColumn: true,
    expected: (_input, column) =>
      expectedExpression(EXPRESSION_TRIPLES[column]),
    native: (b, language, column) =>
      shaderExpressionNode(
        b,
        expressionSnippet(language, EXPRESSION_TRIPLES[column]),
        "vec4",
      ),
  },
  {
    name: "FunctionNode",
    expected: (input) => expectedFade(input.value),
    native: (b, language, _column, input) => {
      const fn = shaderFunctionNode(FADE[language], [], language);
      return shaderCall(b, fn, input);
    },
  },
  {
    name: "call",
    expected: (input) => expectedAddQuarterLane(input.value),
    native: (b, language, _column, input) => {
      const fn = shaderFunctionNode(ADD_QUARTER[language], [], language);
      return b.vec4(shaderCall(b, fn, input), 0.5, 0.75, 1);
    },
  },
  {
    name: "FunctionCallNode",
    expected: (input) => expectedAddQuarterLane(input.value),
    native: (b, language, _column, input) => {
      const fn = shaderFunctionNode(ADD_QUARTER[language], [], language);
      // r187's own constructor takes an object of parameters, not rest args.
      return b.vec4(shaderFunctionCallNode(b, fn, { x: input }), 0.5, 0.75, 1);
    },
  },
  {
    name: "CodeNode",
    // The include supplies `quarter`; `scaled` calls it through the include. A
    // row whose include resolves to nothing throws at graph build time.
    expected: (input) => expectedQuarterLane(input.value),
    native: (b, language, _column, input) => {
      const include = shaderCodeNode(QUARTER[language], [], language);
      const fn = shaderFunctionNode(SCAVED[language], [include], language);
      return b.vec4(shaderCall(b, fn, input), 0.5, 0.75, 1);
    },
  },
  {
    name: "code",
    expected: (input) => expectedQuarterLane(input.value),
    native: (b, language, _column, input) => {
      const include = shaderCodeNode(QUARTER[language], [], language);
      const fn = shaderFunctionNode(SCAVED[language], [include], language);
      return b.vec4(shaderCall(b, fn, input), 0.5, 0.75, 1);
    },
  },
];

window.shaderCodeNodesProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const language = gpu ? "wgsl" : "glsl";
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = r187(gpu ? "webgpu" : "webgl");
  const geometry = planeGeometry({ width: 2, height: 2 });
  const target = new RenderTarget({
    width: COLUMNS,
    height: 1,
    format: "rgba16float",
  });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(camera);
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const [index, row] of caseRows.entries()) {
      const actual = [];
      const expected = [];
      for (const [column, value] of CODE_NODE_INPUTS.entries()) {
        const builder = new NodeMaterialBuilder();
        // One uniform feeding the snippet, so the row varies with its input
        // rather than being folded to a constant at build time.
        const nativeInput = row.variesByColumn
          ? value
          : builder.uniform("inputValue", "float");
        builder.output.color = row.native(
          builder,
          language,
          column,
          nativeInput,
        );
        const material = builder.build(
          row.variesByColumn ? undefined : { uniforms: { inputValue: value } },
        );
        const mesh = new Mesh(geometry, material);
        scene.add(mesh);
        resolveWorldTransforms(scene);
        try {
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          const pixels = new Float32Array(await native.readPixels(target));
          actual.push(Array.from(pixels.slice(column * 4, column * 4 + 4)));
          expected.push(row.expected({ value }, column));
        } finally {
          material.dispose();
          scene.remove(mesh);
        }
      }
      rows.push({
        name: row.name,
        actual,
        reference: reference[index],
        expected,
      });
    }
    return { rows, clear: CLEAR };
  } finally {
    geometry.dispose();
    target.dispose();
    native.dispose();
  }
};
document.body.dataset.shaderCodeNodes = "ready";
