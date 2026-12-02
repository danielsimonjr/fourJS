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
import * as T from "three/webgpu";
import {
  ViewportDepthNode,
  depth,
  linearDepth,
  logarithmicDepthToViewZ,
  orthographicDepthToViewZ,
  perspectiveDepthToViewZ,
  projectionDepth,
  uniform,
  vec4,
  viewZToLogarithmicDepth,
  viewZToOrthographicDepth,
  viewZToPerspectiveDepth,
  viewZToReversedOrthographicDepth,
  viewZToReversedPerspectiveDepth,
} from "three/tsl";
import { expectedViewportDepth } from "./shader-viewport-depth-expected.mjs";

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

function referenceMaterial(build, uniforms) {
  const near = uniform(uniforms.near),
    far = uniform(uniforms.far),
    viewZ = uniform(uniforms.viewZ),
    depth = uniform(uniforms.depth);
  const mat = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  const value = build({ near, far, viewZ, depth });
  mat.fragmentNode = value instanceof T.Node ? vec4(value, 0, 0, 1) : value;
  return mat;
}

async function compareValue(
  native,
  ref,
  scene,
  camera,
  source,
  target,
  rt,
  mesh,
  graph,
  uniforms,
  mat,
  row,
) {
  native.renderEffect({
    kind: "effect",
    source,
    target,
    effect: { kind: "graph", graph, uniforms },
  });
  mesh.material = mat;
  ref.setRenderTarget(rt);
  ref.render(scene, camera);
  const actual = Array.from(
    new Float32Array(await native.readPixels(target)),
  )[0];
  const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
  const reference = T.DataUtils.fromHalfFloat(bytes[0]);
  return { ...row, actual, reference };
}

const reversedDepthOps = new Set([
  "orthographicDepthToViewZ",
  "perspectiveDepthToViewZ",
]);

async function runConversions(native, ref, reversed, logarithmic) {
  ref.logarithmicDepthBuffer = logarithmic;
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
  const rt = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  camera.position.z = 2;
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2));
  scene.add(mesh);
  ref.setSize(1, 1);
  const allSpecs = [
    {
      op: "viewZToOrthographicDepth",
      native: (b, u) =>
        shaderViewZToOrthographicDepth(b, u.viewZ, u.near, u.far),
      ref: (u) => viewZToOrthographicDepth(u.viewZ, u.near, u.far),
    },
    {
      op: "viewZToReversedOrthographicDepth",
      native: (b, u) =>
        shaderViewZToReversedOrthographicDepth(b, u.viewZ, u.near, u.far),
      ref: (u) => viewZToReversedOrthographicDepth(u.viewZ, u.near, u.far),
    },
    {
      op: "viewZToPerspectiveDepth",
      native: (b, u) =>
        shaderViewZToPerspectiveDepth(b, u.viewZ, u.near, u.far),
      ref: (u) => viewZToPerspectiveDepth(u.viewZ, u.near, u.far),
    },
    {
      op: "viewZToReversedPerspectiveDepth",
      native: (b, u) =>
        shaderViewZToReversedPerspectiveDepth(b, u.viewZ, u.near, u.far),
      ref: (u) => viewZToReversedPerspectiveDepth(u.viewZ, u.near, u.far),
    },
    {
      op: "viewZToLogarithmicDepth",
      native: (b, u) =>
        shaderViewZToLogarithmicDepth(b, u.viewZ, u.near, u.far),
      ref: (u) => viewZToLogarithmicDepth(u.viewZ, u.near, u.far),
    },
    {
      op: "logarithmicDepthToViewZ",
      native: (b, u) =>
        shaderLogarithmicDepthToViewZ(b, u.depth, u.near, u.far),
      ref: (u) => logarithmicDepthToViewZ(u.depth, u.near, u.far),
    },
    {
      op: "orthographicDepthToViewZ",
      native: (b, u) =>
        shaderOrthographicDepthToViewZ(b, u.depth, u.near, u.far, reversed),
      ref: (u) => orthographicDepthToViewZ(u.depth, u.near, u.far),
    },
    {
      op: "perspectiveDepthToViewZ",
      native: (b, u) =>
        shaderPerspectiveDepthToViewZ(b, u.depth, u.near, u.far, reversed),
      ref: (u) => perspectiveDepthToViewZ(u.depth, u.near, u.far),
    },
    {
      op: "projectionDepth",
      native: (b, u) =>
        shaderProjectionDepth(b, u.depth, u.near, u.far, logarithmic),
      ref: (u) => projectionDepth(u.depth, u.near, u.far),
    },
  ];
  const specs = logarithmic
    ? allSpecs.filter((spec) => spec.op === "projectionDepth")
    : allSpecs;
  const rows = [];
  try {
    for (const spec of specs) {
      const useReversed = reversedDepthOps.has(spec.op) && reversed;
      ref.reversedDepthBuffer = useReversed;
      const graph = nativeValueGraph(spec.native);
      for (const input of conversionInputs) {
        const mat = referenceMaterial(spec.ref, input);
        const row = await compareValue(
          native,
          ref,
          scene,
          camera,
          source,
          target,
          rt,
          mesh,
          graph,
          input,
          mat,
          {
            kind: "conversion",
            op: spec.op,
            reversed,
            logarithmic,
            input,
          },
        );
        row.expected = expectedViewportDepth(
          spec.op,
          input.near,
          input.far,
          input.viewZ,
          input.depth,
          reversed,
          logarithmic,
        );
        rows.push(row);
        mat.dispose();
      }
    }
  } finally {
    inputTarget.dispose();
    target.dispose();
    rt.dispose();
  }
  return rows;
}

async function runViewportNodes(native, ref, reversed) {
  ref.reversedDepthBuffer = reversed;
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
  const rt = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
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
      ref: () => depth,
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
      ref: () => linearDepth(),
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
      ref: () => new ViewportDepthNode(ViewportDepthNode.LINEAR_DEPTH),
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
      ref: () => depth,
    },
  ];
  for (const sample of cases) {
    const rs = new T.Scene();
    const rc = sample.perspective
      ? new T.PerspectiveCamera(90, 1, near, far)
      : new T.OrthographicCamera(-2, 2, 2, -2, near, far);
    rc.position.z = 8;
    const rg = new T.PlaneGeometry(4, 4);
    const graph = nativeValueGraph((b, u) => sample.native(b, u.viewZ));
    const refMat = new T.MeshBasicNodeMaterial({
      side: T.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const refValue = sample.ref();
    refMat.fragmentNode =
      refValue instanceof ViewportDepthNode
        ? vec4(refValue, 0, 0, 1)
        : vec4(refValue, 0, 0, 1);
    const rm = new T.Mesh(rg, refMat);
    rm.position.z = sample.z;
    rs.add(rm);
    try {
      native.renderEffect({
        kind: "effect",
        source,
        target,
        effect: {
          kind: "graph",
          graph,
          uniforms: { near, far, viewZ: viewZUniform },
        },
      });
      ref.setRenderTarget(rt);
      ref.render(rs, rc);
      const actual = Array.from(
        new Float32Array(await native.readPixels(target)),
      )[0];
      const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
      const reference = T.DataUtils.fromHalfFloat(bytes[0]);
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
    } finally {
      refMat.dispose();
      rg.dispose();
    }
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
  ref.reversedDepthBuffer = reversed;
  const graph = nativeValueGraph((b, u) =>
    shaderViewportLinearDepth(b, u.depth, u.near, u.far, {
      perspective: true,
      reversedDepth: reversed,
    }),
  );
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  camera.position.z = 2;
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2));
  scene.add(mesh);
  const uniforms = { near, far, depth: depthSample };
  const mat = referenceMaterial(
    (u) =>
      viewZToOrthographicDepth(
        perspectiveDepthToViewZ(u.depth, u.near, u.far),
        u.near,
        u.far,
      ),
    uniforms,
  );
  const linearRow = await compareValue(
    native,
    ref,
    scene,
    camera,
    source,
    target,
    rt,
    mesh,
    graph,
    uniforms,
    mat,
    {
      kind: "viewport",
      op: "viewportLinearDepth",
      reversed,
      depthSample,
    },
  );
  linearRow.expected = expectedViewportDepth(
    "viewportLinearFromDepth",
    near,
    far,
    viewZUniform,
    depthSample,
    reversed,
    false,
  );
  rows.push(linearRow);
  mat.dispose();
  target.dispose();
  rt.dispose();
  inputTarget.dispose();
  return rows;
}

window.viewportDepthProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  const rows = [];
  for (const reversed of [false, true]) {
    rows.push(...(await runConversions(native, ref, reversed, false)));
    rows.push(...(await runConversions(native, ref, reversed, true)));
  }
  for (const reversed of [false, true]) {
    rows.push(...(await runViewportNodes(native, ref, reversed)));
  }
  return rows;
};
document.body.dataset.viewportDepth = "ready";
