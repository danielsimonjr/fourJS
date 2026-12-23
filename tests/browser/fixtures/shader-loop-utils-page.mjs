/**
 * r187 `nodes/utils` loop, sampling, rotation, debug, overloading and matcap
 * comparisons on WebGL2 and WebGPU. Each row is a full-screen fragment readback
 * into an `rgba16float` target, compared with the pixels recorded from the pinned
 * `three@0.187.0` node and with `shader-loop-utils-expected.mjs`.
 */
import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ShaderFunction,
  ShaderGraphBuilder,
  shaderDebugNode,
  shaderFunctionOverloadingNode,
  shaderLoopNode,
  shaderMatcapUv,
  shaderMaxMipLevelNode,
  shaderRotateNode,
  shaderSampleNode,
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
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  expectedDebugColor,
  expectedLoopAccumulator,
  expectedMatcapUv,
  expectedOverload,
  expectedRotateXyz,
  expectedSampleUv,
  lerpNormal,
} from "./shader-loop-utils-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-loop-utils-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const columns = 4;
const LARGE = { width: 256, height: 64 };
const LEVEL = Math.log2(LARGE.width) / 16;
const LOOP = { start: 0.1, step: 0.1, count: 3 };
const ROTATION = [0.3, 0.4, 0.5];
/** The two view-space normals the matcap row interpolates across the quad. */
const MATCAP_NORMALS = [
  [0.32, 0.18, 0.93],
  [-0.48, 0.42, 0.77],
];

/** The UV x lane drives every row, so each sweep is visible across the quad. */
const xOf = (b) => b.uv().swizzle("x");

/** A unit quad whose normals sweep from the first matcap normal to the second. */
function matcapGeometry(plane) {
  const normals = new Float32Array(plane.positions.length);
  for (let vertex = 0; vertex < plane.positions.length / 3; vertex += 1)
    normals.set(
      lerpNormal(
        MATCAP_NORMALS[0],
        MATCAP_NORMALS[1],
        (plane.positions[3 * vertex] + 1) / 2,
      ),
      3 * vertex,
    );
  return new BufferGeometry({
    positions: plane.positions,
    normals,
    uvs: plane.uvs,
    indices: plane.indices,
  });
}

/** One reusable function whose body reads a single typed uniform. */
function declaration(name, parameter, type, build) {
  const graph = new ShaderGraphBuilder();
  const result = build(graph, graph.uniform(parameter, type));
  graph.output.color = graph.constant([0, 0, 0, 1]);
  return new ShaderFunction({
    name,
    graph: graph.graph(),
    parameters: [parameter],
    result: result.nodeId,
  });
}

const nativeOverloads = () => [
  declaration("overloadScalar", "x", "float", (g, x) =>
    x.multiply(0.5).add(0.1),
  ),
  declaration("overloadVector", "v", "vec2", (g, v) => v.swizzle("yx")),
];

/**
 * One named comparison. `native` builds the fourJS graph and `expected`
 * is the independent CPU value at the sample centre.
 * `textures` binds the mip-level row's source, `matcap` swaps in the normal quad.
 */
const caseRows = [
  // Exercise add-on composition separately from the public TSL inventory.
  {
    binding: "addons/sepia",
    native: (b) => {
      const color = b.vec3(xOf(b), 0.25, 0.5);
      return b.vec4(
        color.dot(b.constant([0.393, 0.769, 0.189])),
        color.dot(b.constant([0.349, 0.686, 0.168])),
        color.dot(b.constant([0.272, 0.534, 0.131])),
        0.75,
      );
    },
    expected: (x) => [
      x * 0.393 + 0.28675,
      x * 0.349 + 0.2555,
      x * 0.272 + 0.199,
      0.75,
    ],
  },
  {
    binding: "addons/bayerDither",
    native: (b) => {
      // This target is one row high, so the Y term of the phase equals 1.
      const phase = xOf(b)
        .multiply(columns)
        .floor()
        .mod(4)
        .add(1)
        .multiply(17)
        .mod(16);
      return b.vec4(
        b
          .constant([0.25, 0.5, 0.75])
          .add(phase.divide(16).subtract(0.5).divide(8)),
        1,
      );
    },
    expected: (x) => {
      const offset = (Math.floor(x * columns) + 1 - 8) / 128;
      return [0.25 + offset, 0.5 + offset, 0.75 + offset, 1];
    },
  },
  {
    binding: "LoopNode",
    native: (b) => {
      const start = xOf(b).multiply(0.4).add(LOOP.start);
      const total = shaderLoopNode(b, { ...LOOP, maximum: 4, start });
      return b.vec4(total, xOf(b).multiply(0.5), 0.75, 1);
    },
    expected: (x) => [
      expectedLoopAccumulator(LOOP.start + 0.4 * x, LOOP.step, LOOP.count),
      x * 0.5,
      0.75,
      1,
    ],
  },
  {
    binding: "RotateNode",
    native: (b) =>
      b.vec4(
        shaderRotateNode(
          b,
          b.vec3(
            xOf(b).multiply(0.8).add(0.1),
            xOf(b).multiply(0.6).subtract(0.3),
            0.25,
          ),
          b.constant(ROTATION),
        )
          .multiply(0.5)
          .add(0.5),
        1,
      ),
    expected: (x) => [
      ...expectedRotateXyz([0.1 + 0.8 * x, 0.6 * x - 0.3, 0.25], ROTATION).map(
        (lane) => lane * 0.5 + 0.5,
      ),
      1,
    ],
  },
  {
    binding: "MaxMipLevelNode",
    native: (b) =>
      b.vec4(
        shaderMaxMipLevelNode(b, "large").multiply(0.0625),
        0.25,
        xOf(b),
        1,
      ),
    expected: (x) => [LEVEL, 0.25, x, 1],
    textures: true,
  },
  {
    binding: "SampleNode",
    native: (b) =>
      shaderSampleNode(b, (at) =>
        b.vec4(at.swizzle("x"), 0.25, at.swizzle("y"), 1),
      ),
    expected: (x) => expectedSampleUv(x, 0.5),
  },
  {
    binding: "DebugNode",
    native: (b, reports) =>
      shaderDebugNode(
        b,
        b.vec4(
          xOf(b).multiply(0.5).add(0.2),
          b.uv().swizzle("y").multiply(0.25).add(0.2),
          0.6,
          1,
        ),
        (report) => reports.push(report),
      ),
    expected: (x) => expectedDebugColor(x, 0.5),
  },
  {
    binding: "FunctionOverloadingNode",
    native: (b) => {
      const set = nativeOverloads();
      return b.vec4(
        shaderFunctionOverloadingNode(b, set, xOf(b)),
        shaderFunctionOverloadingNode(b, set, b.uv()).swizzle("x"),
        xOf(b),
        1,
      );
    },
    expected: (x) => expectedOverload(x),
  },
  {
    binding: "matcapUV",
    native: (b) =>
      b.vec4(
        shaderMatcapUv(
          b,
          b.constant([0, 0, 1]),
          b.interpolate(b.attribute("normal")).normalize(),
        ),
        0.25,
        1,
      ),
    expected: (x) => [
      ...expectedMatcapUv(
        [0, 0, 1],
        lerpNormal(MATCAP_NORMALS[0], MATCAP_NORMALS[1], x),
      ),
      0.25,
      1,
    ],
    matcap: true,
  },
];

window.shaderLoopUtilsProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({
    width: columns,
    height: 1,
    format: "rgba16float",
  });
  const plane = planeGeometry({ width: 2, height: 2 });
  const surface = matcapGeometry(plane);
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
  const large = new Texture({
    width: LARGE.width,
    height: LARGE.height,
    data: new Uint8Array(LARGE.width * LARGE.height * 4),
    format: "rgba8unorm",
    colorSpace: "linear",
    role: "data",
  });
  const reports = [];
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const row of caseRows) {
      const b = new NodeMaterialBuilder();
      b.output.color = row.native(b, reports);
      const material = b.build(
        row.textures ? { textures: { large } } : undefined,
      );
      const mesh = new Mesh(row.matcap ? surface : plane, material);
      scene.add(mesh);
      resolveWorldTransforms(scene);
      native.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      const actual = new Float32Array(await native.readPixels(target));
      for (let index = 0; index < columns; index += 1) {
        rows.push({
          binding: row.binding,
          index,
          expected: row.expected((index + 0.5) / columns),
          actual: Array.from(actual.slice(index * 4, index * 4 + 4)),
          reference: r187("reference"),
        });
      }
      material.dispose();
      scene.remove(mesh);
    }
    return { rows, reports };
  } finally {
    plane.dispose();
    surface.dispose();
    target.dispose();
    large.dispose();
    native.dispose();
  }
};

document.body.dataset.shaderLoopUtils = "ready";
