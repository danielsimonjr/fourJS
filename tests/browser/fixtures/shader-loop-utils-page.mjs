/**
 * r187 `nodes/utils` loop, sampling, rotation, debug, overloading and matcap
 * comparisons on WebGL2 and WebGPU. Each row is a full-screen fragment readback
 * into an `rgba16float` target, compared with the pinned `three@0.187.0` node and
 * with `shader-loop-utils-expected.mjs`.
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
import * as T from "three/webgpu";
import { sepia } from "three/addons/tsl/display/Sepia.js";
import { bayerDither } from "three/addons/tsl/math/Bayer.js";
import {
  DebugNode,
  Fn,
  FunctionOverloadingNode,
  LoopNode,
  MaxMipLevelNode,
  RotateNode,
  SampleNode,
  float,
  int,
  matcapUV,
  texture,
  uv,
  vec3,
  vec4,
} from "three/tsl";
import {
  expectedDebugColor,
  expectedLoopAccumulator,
  expectedMatcapUv,
  expectedOverload,
  expectedRotateXyz,
  expectedSampleUv,
  lerpNormal,
} from "./shader-loop-utils-expected.mjs";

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
const refX = uv().x;

/** The `MaxMipLevelNode` binding needs the dimensions only, not the texels. */
function referenceTexture() {
  const texel = new T.DataTexture(
    new Uint8Array(LARGE.width * LARGE.height * 4),
    LARGE.width,
    LARGE.height,
  );
  texel.magFilter = texel.minFilter = T.LinearFilter;
  texel.needsUpdate = true;
  return texel;
}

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
  return {
    normals,
    surface: new BufferGeometry({
      positions: plane.positions,
      normals,
      uvs: plane.uvs,
      indices: plane.indices,
    }),
  };
}

/** The same quad for r187, sharing the exact vertex buffers. */
function referenceSurface(plane, normals) {
  const geometry = new T.BufferGeometry();
  const attribute = (data, size) =>
    new T.BufferAttribute(Float32Array.from(data), size);
  for (const [name, data, size] of [
    ["position", plane.positions, 3],
    ["normal", normals, 3],
    ["uv", plane.uvs, 2],
  ])
    geometry.setAttribute(name, attribute(data, size));
  geometry.setIndex(new T.BufferAttribute(Uint16Array.from(plane.indices), 1));
  return geometry;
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
const referenceOverloads = () => [
  Fn(([x]) => x.mul(0.5).add(0.1), { x: "float", return: "float" }),
  Fn(([v]) => v.yx, { v: "vec2", return: "vec2" }),
];

/**
 * One named comparison. `native` builds the fourJS graph; `reference` builds
 * the r187 node; `expected` is the independent CPU value at the sample centre.
 * `textures` binds the mip-level row's source, `matcap` swaps in the normal quad.
 */
const caseRows = [
  // Exercise add-on composition separately from the public three/tsl inventory.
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
    reference: () => sepia(vec4(refX, 0.25, 0.5, 0.75)),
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
    reference: () => vec4(bayerDither(vec3(0.25, 0.5, 0.75), float(8)), 1),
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
    reference: () =>
      Fn(() => {
        const total = refX.mul(0.4).add(LOOP.start).toVar();
        new LoopNode([
          int(LOOP.count),
          () => total.addAssign(float(LOOP.step)),
        ]).toStack();
        return vec4(total, refX.mul(0.5), 0.75, 1);
      })(),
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
    reference: () =>
      vec4(
        new RotateNode(
          vec3(refX.mul(0.8).add(0.1), refX.mul(0.6).sub(0.3), 0.25),
          vec3(...ROTATION),
        )
          .mul(0.5)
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
    reference: (ref) =>
      vec4(new MaxMipLevelNode(texture(ref)).mul(0.0625), 0.25, refX, 1),
    expected: (x) => [LEVEL, 0.25, x, 1],
    textures: true,
  },
  {
    binding: "SampleNode",
    native: (b) =>
      shaderSampleNode(b, (at) =>
        b.vec4(at.swizzle("x"), 0.25, at.swizzle("y"), 1),
      ),
    reference: () => new SampleNode((at) => vec4(at.x, 0.25, at.y, 1)),
    expected: (x) => expectedSampleUv(x, 0.5),
  },
  {
    binding: "DebugNode",
    native: (b, sink) =>
      shaderDebugNode(
        b,
        b.vec4(
          xOf(b).multiply(0.5).add(0.2),
          b.uv().swizzle("y").multiply(0.25).add(0.2),
          0.6,
          1,
        ),
        (report) => sink.native.push(report),
      ),
    reference: (ref, sink) =>
      new DebugNode(
        vec4(refX.mul(0.5).add(0.2), uv().y.mul(0.25).add(0.2), 0.6, 1),
        (builder, snippet) => sink.reference.push(snippet),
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
    reference: () => {
      const set = referenceOverloads();
      return vec4(
        new FunctionOverloadingNode(set, refX),
        new FunctionOverloadingNode(set, uv()).x,
        refX,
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
    reference: () => vec4(matcapUV, 0.25, 1),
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
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const target = new RenderTarget({
    width: columns,
    height: 1,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(columns, 1, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;
  const plane = planeGeometry({ width: 2, height: 2 });
  const { normals, surface } = matcapGeometry(plane);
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
  const large = new Texture({
    width: LARGE.width,
    height: LARGE.height,
    data: new Uint8Array(LARGE.width * LARGE.height * 4),
    format: "rgba8unorm",
    colorSpace: "linear",
    role: "data",
  });
  const refLarge = referenceTexture();
  const sink = { native: [], reference: [] };
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    for (const row of caseRows) {
      const b = new NodeMaterialBuilder();
      b.output.color = row.native(b, sink);
      const material = b.build(
        row.textures ? { textures: { large } } : undefined,
      );
      const mesh = new Mesh(row.matcap ? surface : plane, material);
      scene.add(mesh);
      resolveWorldTransforms(scene);
      const refMat = new T.MeshBasicNodeMaterial();
      refMat.fragmentNode = row.reference(refLarge, sink);
      const refGeometry = row.matcap
        ? referenceSurface(plane, normals)
        : new T.PlaneGeometry(2, 2);
      const refMesh = new T.Mesh(refGeometry, refMat);
      rs.add(refMesh);
      reference.setRenderTarget(rt);
      reference.render(rs, rc);
      const half = await reference.readRenderTargetPixelsAsync(
        rt,
        0,
        0,
        columns,
        1,
      );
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
          reference: [0, 1, 2, 3].map((lane) =>
            T.DataUtils.fromHalfFloat(half[index * 4 + lane]),
          ),
        });
      }
      material.dispose();
      scene.remove(mesh);
      rs.remove(refMesh);
      refMat.dispose();
      refGeometry.dispose();
    }
    return { rows, reports: sink };
  } finally {
    plane.dispose();
    surface.dispose();
    target.dispose();
    rt.dispose();
    large.dispose();
    refLarge.dispose();
    native.dispose();
    await reference.dispose();
  }
};

document.body.dataset.shaderLoopUtils = "ready";
