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
import * as T from "three/webgpu";
import {
  CodeNode,
  ExpressionNode,
  FunctionCallNode,
  FunctionNode,
  call,
  code,
  expression,
  uniform,
  vec4,
} from "three/tsl";
import {
  CODE_NODE_INPUTS,
  EXPRESSION_TRIPLES,
  expectedAddQuarterLane,
  expectedExpression,
  expectedFade,
  expectedQuarterLane,
} from "./shader-code-nodes-expected.mjs";

/**
 * Clear colour for both sides. Every row writes channels strictly inside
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
 * returns the expression to shade; `reference` builds the r187 node for the same
 * column with the same input; `expected` is the CPU value both must reproduce.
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
    reference: (language, column) => {
      const [r, g, blue] = EXPRESSION_TRIPLES[column];
      // Class constructor, distinct from the `expression` factory row.
      return new ExpressionNode(
        expressionSnippet(language, [r, g, blue]),
        "vec4",
      );
    },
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
    reference: (language, column) => {
      const [r, g, blue] = EXPRESSION_TRIPLES[column];
      return expression(expressionSnippet(language, [r, g, blue]), "vec4");
    },
  },
  {
    name: "FunctionNode",
    expected: (input) => expectedFade(input.value),
    native: (b, language, _column, input) => {
      const fn = shaderFunctionNode(FADE[language], [], language);
      return shaderCall(b, fn, input);
    },
    reference: (language, _column, input) => {
      const fn = new FunctionNode(FADE[language], [], language);
      return call(fn, input);
    },
  },
  {
    name: "call",
    expected: (input) => expectedAddQuarterLane(input.value),
    native: (b, language, _column, input) => {
      const fn = shaderFunctionNode(ADD_QUARTER[language], [], language);
      return b.vec4(shaderCall(b, fn, input), 0.5, 0.75, 1);
    },
    reference: (language, _column, input) => {
      const fn = new FunctionNode(ADD_QUARTER[language], [], language);
      return vec4(call(fn, input), 0.5, 0.75, 1);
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
    reference: (language, _column, input) => {
      const fn = new FunctionNode(ADD_QUARTER[language], [], language);
      return vec4(new FunctionCallNode(fn, { x: input }), 0.5, 0.75, 1);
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
    reference: (language, _column, input) => {
      const include = new CodeNode(QUARTER[language], [], language);
      const fn = new FunctionNode(SCAVED[language], [include], language);
      return vec4(call(fn, input), 0.5, 0.75, 1);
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
    reference: (language, _column, input) => {
      const include = code(QUARTER[language], [], language);
      const fn = new FunctionNode(SCAVED[language], [include], language);
      return vec4(call(fn, input), 0.5, 0.75, 1);
    },
  },
];

window.shaderCodeNodesProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const language = gpu ? "wgsl" : "glsl";
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const target = new RenderTarget({
    width: COLUMNS,
    height: 1,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(COLUMNS, 1, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;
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
  const rs = new T.Scene();
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rg = new T.PlaneGeometry(2, 2);
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setClearColor(
      new T.Color(CLEAR[0], CLEAR[1], CLEAR[2]),
      CLEAR[3],
    );
    reference.setSize(COLUMNS, 1);
    for (const row of caseRows) {
      const actual = [];
      const referenceValues = [];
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
        const refInput = row.variesByColumn ? null : uniform(value);
        const refMat = new T.MeshBasicNodeMaterial({ depthTest: false });
        refMat.fragmentNode = row.reference(language, column, refInput);
        const refMesh = new T.Mesh(rg, refMat);
        rs.add(refMesh);
        try {
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          reference.setRenderTarget(rt);
          reference.render(rs, rc);
          const pixels = new Float32Array(await native.readPixels(target));
          const bytes = await reference.readRenderTargetPixelsAsync(
            rt,
            0,
            0,
            COLUMNS,
            1,
          );
          actual.push(Array.from(pixels.slice(column * 4, column * 4 + 4)));
          referenceValues.push(
            [0, 1, 2, 3].map((lane) =>
              T.DataUtils.fromHalfFloat(bytes[column * 4 + lane]),
            ),
          );
          expected.push(row.expected({ value }, column));
        } finally {
          material.dispose();
          scene.remove(mesh);
          rs.remove(refMesh);
          refMat.dispose();
        }
      }
      rows.push({
        name: row.name,
        actual,
        reference: referenceValues,
        expected,
      });
    }
    return { rows, clear: CLEAR };
  } finally {
    geometry.dispose();
    rg.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    await reference.dispose();
  }
};
document.body.dataset.shaderCodeNodes = "ready";
