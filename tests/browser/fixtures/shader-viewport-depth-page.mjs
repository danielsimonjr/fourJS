import {
  ShaderGraphBuilder,
  shaderLogarithmicDepthToViewZ,
  shaderOrthographicDepthToViewZ,
  shaderPerspectiveDepthToViewZ,
  shaderProjectionDepth,
  shaderViewportDepth,
  shaderViewportLinearDepth,
  shaderViewZToLogarithmicDepth,
  shaderViewZToOrthographicDepth,
  shaderViewZToPerspectiveDepth,
  shaderViewZToReversedOrthographicDepth,
  shaderViewZToReversedPerspectiveDepth,
} from "@fourjs/materials";
import { RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import { expectedViewportDepth } from "./shader-viewport-depth-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-viewport-depth-page.json" with { type: "json" };

const recorded = recordedPage(recording);
let r187;

const conversionInputs = [
  { near: 0.5, far: 120, viewZ: -2, depth: 0.35 },
  { near: 0.5, far: 120, viewZ: -24, depth: 0.62 },
  { near: 0.25, far: 90, viewZ: -40, depth: 0.74 },
];

function nativeValueGraph(build) {
  const b = new ShaderGraphBuilder("screen");
  const near = b.uniform("near", "float"),
    far = b.uniform("far", "float"),
    viewZ = b.uniform("viewZ", "float"),
    depth = b.uniform("depth", "float");
  const value = build(b, { near, far, viewZ, depth });
  b.output.color = b.vec4(value, 0, 0, 1);
  return b.graph();
}

async function nativeValue(native, source, target, graph, uniforms) {
  native.renderEffect({
    kind: "effect",
    source,
    target,
    effect: { kind: "graph", graph, uniforms },
  });
  return new Float32Array(await native.readPixels(target))[0];
}

async function runConversions(native, reversed, logarithmic) {
  const inputTarget = new RenderTarget({ width: 1, height: 1 });
  native.render(
    new Scene(),
    [createFullscreenViewport(new OrthographicCamera())],
    undefined,
    inputTarget,
  );
  const source = inputTarget.colorTexture;
  const target = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
  const allSpecs = [
    {
      op: "viewZToOrthographicDepth",
      native: (b, u) =>
        shaderViewZToOrthographicDepth(b, u.viewZ, u.near, u.far),
    },
    {
      op: "viewZToReversedOrthographicDepth",
      native: (b, u) =>
        shaderViewZToReversedOrthographicDepth(b, u.viewZ, u.near, u.far),
    },
    {
      op: "viewZToPerspectiveDepth",
      native: (b, u) =>
        shaderViewZToPerspectiveDepth(b, u.viewZ, u.near, u.far),
    },
    {
      op: "viewZToReversedPerspectiveDepth",
      native: (b, u) =>
        shaderViewZToReversedPerspectiveDepth(b, u.viewZ, u.near, u.far),
    },
    {
      op: "viewZToLogarithmicDepth",
      native: (b, u) =>
        shaderViewZToLogarithmicDepth(b, u.viewZ, u.near, u.far),
    },
    {
      op: "logarithmicDepthToViewZ",
      native: (b, u) =>
        shaderLogarithmicDepthToViewZ(b, u.depth, u.near, u.far),
    },
    {
      op: "orthographicDepthToViewZ",
      native: (b, u) =>
        shaderOrthographicDepthToViewZ(b, u.depth, u.near, u.far, reversed),
    },
    {
      op: "perspectiveDepthToViewZ",
      native: (b, u) =>
        shaderPerspectiveDepthToViewZ(b, u.depth, u.near, u.far, reversed),
    },
    {
      op: "projectionDepth",
      native: (b, u) =>
        shaderProjectionDepth(b, u.depth, u.near, u.far, logarithmic),
    },
  ];
  const specs = logarithmic
    ? allSpecs.filter((spec) => spec.op === "projectionDepth")
    : allSpecs;
  const rows = [];
  try {
    for (const spec of specs) {
      const graph = nativeValueGraph(spec.native);
      for (const input of conversionInputs) {
        rows.push({
          kind: "conversion",
          op: spec.op,
          reversed,
          logarithmic,
          input,
          actual: await nativeValue(native, source, target, graph, input),
          reference: r187(spec.op),
          expected: expectedViewportDepth(
            spec.op,
            input.near,
            input.far,
            input.viewZ,
            input.depth,
            reversed,
            logarithmic,
          ),
        });
      }
    }
  } finally {
    inputTarget.dispose();
    target.dispose();
  }
  return rows;
}

async function runViewportNodes(native, reversed) {
  const inputTarget = new RenderTarget({ width: 1, height: 1 });
  native.render(
    new Scene(),
    [createFullscreenViewport(new OrthographicCamera())],
    undefined,
    inputTarget,
  );
  const source = inputTarget.colorTexture;
  const target = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
  const rows = [];
  const near = 0.5,
    far = 24;
  const viewZUniform = -14;
  const cases = [
    {
      op: "depth",
      perspective: true,
      z: -6,
      native: (b, viewZ) =>
        shaderViewportDepth(b, "depth", {
          viewZ,
          near,
          far,
          perspective: true,
        }),
    },
    {
      op: "linearDepth",
      perspective: true,
      z: -6,
      native: (b, viewZ) =>
        shaderViewportDepth(b, "linearDepth", {
          viewZ,
          near,
          far,
          perspective: true,
        }),
    },
    {
      op: "ViewportDepthNode",
      perspective: true,
      z: -6,
      native: (b, viewZ) =>
        shaderViewportDepth(b, "linearDepth", {
          viewZ,
          near,
          far,
          perspective: true,
        }),
    },
    {
      op: "depth",
      perspective: false,
      z: -6,
      native: (b, viewZ) =>
        shaderViewportDepth(b, "depth", {
          viewZ,
          near,
          far,
          perspective: false,
        }),
    },
  ];
  for (const sample of cases) {
    const graph = nativeValueGraph((b, u) => sample.native(b, u.viewZ));
    const actual = await nativeValue(native, source, target, graph, {
      near,
      far,
      viewZ: viewZUniform,
    });
    const reference = r187(
      `${sample.op}, ${sample.perspective ? "perspective" : "orthographic"}`,
    );
    const expected = expectedViewportDepth(
      sample.perspective && sample.op === "depth"
        ? "viewZToPerspectiveDepth"
        : "viewZToOrthographicDepth",
      near,
      far,
      viewZUniform,
      0,
      reversed,
      false,
    );
    rows.push({
      kind: "viewport",
      op: sample.op,
      reversed,
      perspective: sample.perspective,
      z: sample.z,
      actual,
      reference,
      expected,
    });
  }

  const depthSample = expectedViewportDepth(
    "viewZToPerspectiveDepth",
    near,
    far,
    viewZUniform,
    0,
    reversed,
    false,
  );
  const graph = nativeValueGraph((b, u) =>
    shaderViewportLinearDepth(b, u.depth, u.near, u.far, {
      perspective: true,
      reversedDepth: reversed,
    }),
  );
  const uniforms = { near, far, depth: depthSample };
  rows.push({
    kind: "viewport",
    op: "viewportLinearDepth",
    reversed,
    depthSample,
    actual: await nativeValue(native, source, target, graph, uniforms),
    reference: r187("viewportLinearDepth"),
    expected: expectedViewportDepth(
      "viewportLinearFromDepth",
      near,
      far,
      viewZUniform,
      depthSample,
      reversed,
      false,
    ),
  });
  target.dispose();
  inputTarget.dispose();
  return rows;
}

window.viewportDepthProbe = async (gpu) => {
  r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  const rows = [];
  for (const reversed of [false, true]) {
    rows.push(...(await runConversions(native, reversed, false)));
    rows.push(...(await runConversions(native, reversed, true)));
  }
  for (const reversed of [false, true]) {
    rows.push(...(await runViewportNodes(native, reversed)));
  }
  return rows;
};
document.body.dataset.viewportDepth = "ready";
