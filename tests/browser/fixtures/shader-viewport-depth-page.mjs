import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  UnlitMaterial,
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
import {
  Mesh,
  RenderTarget,
  createShaderPropertyUpdates,
  createShaderTransformReader,
  setShaderDrawHooks,
} from "@fourjs/render";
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
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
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
  viewportLinearDepth,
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
  const mat = new T.MeshBasicNodeMaterial();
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

async function runConversions(native, ref, gpu, reversed, logarithmic) {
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
      if (gpu) native.reversedDepthBuffer = useReversed;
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

async function runViewportNodes(native, ref, gpu, reversed) {
  ref.reversedDepthBuffer = reversed;
  if (gpu) native.reversedDepthBuffer = reversed;
  const target = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
  const rows = [];
  const near = 0.5,
    far = 24;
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
  ];
  for (const sample of cases) {
    const scene = new Scene(),
      rs = new T.Scene();
    const camera = new PerspectiveCamera({
      near,
      far,
      fieldOfView: Math.PI / 2,
      aspect: 1,
    });
    const rc = new T.PerspectiveCamera(90, 1, near, far);
    camera.position.z = rc.position.z = 8;
    const geo = planeGeometry({ width: 4, height: 4 }),
      rg = new T.PlaneGeometry(4, 4);
    const builder = new NodeMaterialBuilder();
    const vertex = builder.vec4(builder.attribute("position"), 1);
    const viewZ = builder
      .interpolate(
        builder.uniform("modelView", "mat4").multiply(vertex).swizzle("z"),
      )
      .negate();
    builder.output.color = builder.vec4(sample.native(builder, viewZ), 0, 0, 1);
    const material = builder.build();
    const refMat = new T.MeshBasicNodeMaterial({ side: T.DoubleSide });
    const refValue = sample.ref();
    refMat.fragmentNode =
      refValue instanceof ViewportDepthNode
        ? vec4(refValue, 0, 0, 1)
        : vec4(refValue, 0, 0, 1);
    const mesh = new Mesh(geo, material),
      rm = new T.Mesh(rg, refMat);
    setShaderDrawHooks(mesh, {
      object: createShaderPropertyUpdates({
        uniforms: { modelView: createShaderTransformReader("modelView") },
      }),
    });
    mesh.position.z = rm.position.z = sample.z;
    scene.add(mesh);
    rs.add(rm);
    try {
      resolveWorldTransforms(scene);
      native.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      ref.setRenderTarget(rt);
      ref.render(rs, rc);
      const actual = Array.from(
        new Float32Array(await native.readPixels(target)),
      )[0];
      const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
      const reference = T.DataUtils.fromHalfFloat(bytes[0]);
      const viewZ = -14;
      const expected = expectedViewportDepth(
        sample.op === "depth"
          ? "viewZToPerspectiveDepth"
          : "viewZToOrthographicDepth",
        near,
        far,
        viewZ,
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
      setShaderDrawHooks(mesh, null);
      mesh.dispose();
      refMat.dispose();
      geo.dispose();
      rg.dispose();
    }
  }

  const depthPass = new RenderTarget({
    width: 4,
    height: 4,
    depthTexture: true,
  });
  const out = new RenderTarget({ width: 1, height: 1, format: "rgba16float" });
  const rd = new T.RenderTarget(4, 4, {
    depthTexture: new T.DepthTexture(4, 4),
  });
  const ro = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
  const scene = new Scene(),
    rs = new T.Scene();
  const camera = new PerspectiveCamera({
    near,
    far,
    fieldOfView: Math.PI / 2,
    aspect: 1,
  });
  const rc = new T.PerspectiveCamera(90, 1, near, far);
  camera.position.z = rc.position.z = 8;
  const obs = new UnlitMaterial();
  const plane = new Mesh(planeGeometry({ width: 4, height: 4 }), obs);
  plane.position.z = -6;
  scene.add(plane);
  const refOb = new T.Mesh(
    new T.PlaneGeometry(4, 4),
    new T.MeshBasicMaterial(),
  );
  refOb.position.z = -6;
  rs.add(refOb);
  resolveWorldTransforms(scene);
  native.render(
    scene,
    [createFullscreenViewport(camera)],
    undefined,
    depthPass,
  );
  ref.setRenderTarget(rd);
  ref.clear();
  ref.render(rs, rc);
  const depthSample = expectedViewportDepth(
    "viewZToPerspectiveDepth",
    near,
    far,
    -14,
    0,
    reversed,
    false,
  );
  const graph = nativeValueGraph((b, u) =>
    shaderViewportLinearDepth(
      b,
      b.sampler("sourceDepth", b.uv()).swizzle("x"),
      u.near,
      u.far,
      { perspective: true, reversedDepth: reversed },
    ),
  );
  const depthRefMat = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  depthRefMat.fragmentNode = vec4(viewportLinearDepth, 0, 0, 1);
  native.renderEffect({
    kind: "effect",
    source: depthPass.colorTexture,
    target: out,
    effect: {
      kind: "graph",
      graph,
      sourceDepth: true,
      uniforms: { near, far },
    },
  });
  const overlay = new T.Mesh(new T.PlaneGeometry(2, 2), depthRefMat);
  const ovScene = new T.Scene();
  ovScene.add(overlay);
  const ovc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  ovc.position.z = 1;
  ref.autoClear = false;
  ref.render(ovScene, ovc);
  const actual = Array.from(new Float32Array(await native.readPixels(out)))[0];
  const bytes = await ref.readRenderTargetPixelsAsync(rd, 2, 2, 1, 1);
  const reference = T.DataUtils.fromHalfFloat(bytes[0]);
  rows.push({
    kind: "viewport",
    op: "viewportLinearDepth",
    reversed,
    depthSample,
    actual,
    reference,
    expected: expectedViewportDepth(
      "viewportLinearFromDepth",
      near,
      far,
      -14,
      depthSample,
      reversed,
      false,
    ),
  });
  obs.dispose();
  depthRefMat.dispose();
  depthPass.dispose();
  out.dispose();
  rd.dispose();
  ro.dispose();
  target.dispose();
  rt.dispose();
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
    rows.push(...(await runConversions(native, ref, gpu, reversed, false)));
    rows.push(...(await runConversions(native, ref, gpu, reversed, true)));
  }
  rows.push(...(await runViewportNodes(native, ref, gpu, false)));
  return rows;
};
document.body.dataset.viewportDepth = "ready";
