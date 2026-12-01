import { numericCases } from "./materialx-numeric-cases.mjs";
import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  rotateMaterialXVector,
  shaderHsvToRgb,
  shaderRgbToHsv,
} from "@fourjs/materials";
import { Renderable, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  mx_subtract,
  mx_power,
  mx_invert,
  mx_modulo,
  mx_rotate2d,
  mx_rotate3d,
  mx_hsvtorgb,
  mx_rgbtohsv,
  mx_add,
  mx_multiply,
  mx_divide,
  uniform,
  vec3,
  vec4,
} from "three/tsl";

// Piecewise hexagon interpolation independently evaluates the triangular graph ramps.
function toRgb([h, s, v]) {
  if (s < 0.0001) return [v, v, v];
  const sector = (h - Math.floor(h)) * 6,
    i = Math.floor(sector),
    f = sector - i;
  const lo = v * (1 - s),
    rise = lo + (v - lo) * f,
    fall = v - (v - lo) * f;
  return [
    [v, rise, lo],
    [fall, v, lo],
    [lo, v, rise],
    [lo, fall, v],
    [rise, lo, v],
    [v, lo, fall],
  ][i];
}
function toHsv(color) {
  const hi = Math.max(...color),
    lo = Math.min(...color);
  if (hi <= 0 || hi === lo) return [0, 0, hi];
  const saturation = (hi - lo) / hi;
  // Identify the two adjacent primaries and interpolate along their edge.
  const wheel = [
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
    [0, 1, 1],
    [0, 0, 1],
    [1, 0, 1],
    [1, 0, 0],
  ];
  for (let sector = 0; sector < 6; sector++) {
    const a = wheel[sector],
      b = wheel[sector + 1];
    if (a.every((v, i) => b[i] !== v || color[i] === (v ? hi : lo))) {
      const axis = a.findIndex((v, i) => v !== b[i]);
      const f = (color[axis] - lo) / (hi - lo);
      return [((sector + (a[axis] ? 1 - f : f)) / 6) % 1, saturation, hi];
    }
  }
  throw Error("Missing color sector");
}
const hsvCases = [
  {
    name: "rgbtohsv",
    graph: shaderRgbToHsv,
    reference: mx_rgbtohsv,
    evaluate: toHsv,
    inputs: [
      [0, 0, 0],
      [0.6, 0.6, 0.6],
      [0.82, 0.56, 0.41],
      [1, 0.2, 0.7],
      [0.2, 0.7, 0.5],
      [0.1, 0.4, 0.9],
      [-0.4, -0.5, -0.1],
      [-0.4, 1.5, 0.3],
      [1, 1, 0],
      [0, 1, 1],
      [1, 0, 1],
    ],
  },
  {
    name: "hsvtorgb",
    graph: shaderHsvToRgb,
    reference: mx_hsvtorgb,
    evaluate: toRgb,
    inputs: [
      [0, 0, 0.3],
      [0.6, 0.00009, 3],
      [0.6, 0.00011, 3],
      [-1.25, 0.75, 2],
      [2.125, 1.3, 1.2],
      ...[0, 1, 2, 3, 4, 5, 6].map((i) => [i / 6, 1, 1]),
    ],
  },
];
const arithmeticInputs = [
  [-2, 3, -0.5],
  [1.25, -0.75, 2],
  [0, 0, 0],
];
const arithmeticCases = [
  {
    name: "omitted operands",
    graph: (b, v) =>
      b.vec3(
        v.add().swizzle("x"),
        v.multiply().swizzle("y"),
        v.divide().swizzle("z"),
      ),
    reference: (v) => vec3(mx_add(v).x, mx_multiply(v).y, mx_divide(v).z),
    evaluate: (v) => v,
    inputs: arithmeticInputs,
  },
  {
    name: "scalar and vector operands",
    graph: (b, v) =>
      b.vec3(
        v.add(0.25).swizzle("x"),
        v.multiply([3, -2, 4]).swizzle("y"),
        v.divide(0.5).swizzle("z"),
      ),
    reference: (v) =>
      vec3(
        mx_add(v, 0.25).x,
        mx_multiply(v, vec3(3, -2, 4)).y,
        mx_divide(v, 0.5).z,
      ),
    evaluate: ([x, y, z]) => [x + 0.25, y * -2, z / 0.5],
    inputs: arithmeticInputs,
  },
];
// Quaternion multiplication supplies an independent oracle for the native Rodrigues graph.
function rotateQuaternion(v, degrees, axis) {
  const half = (-degrees * Math.PI) / 360,
    norm = Math.hypot(...axis),
    q = axis.map((a) => (a * Math.sin(half)) / norm),
    w = Math.cos(half);
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const t = cross(q, v).map((x) => 2 * x),
    u = cross(q, t);
  return v.map((x, i) => x + w * t[i] + u[i]);
}
const transformCases = [
  {
    name: "rotation defaults",
    graph: (b, v) => rotateMaterialXVector(b, v),
    reference: (v) => mx_rotate3d(v),
    evaluate: (v) => v,
  },
  {
    name: "clockwise plane",
    graph: (b, v) =>
      b.vec3(rotateMaterialXVector(b, v.swizzle("xy"), v.swizzle("z")), 0),
    reference: (v) => vec3(mx_rotate2d(v.xy, v.z), 0),
    evaluate: ([x, y, d]) => rotateQuaternion([x, y, 0], d, [0, 0, 1]),
  },
  {
    name: "unit Y",
    graph: (b, v) => rotateMaterialXVector(b, v, 90),
    reference: (v) => mx_rotate3d(v, 90),
    evaluate: (v) => rotateQuaternion(v, 90, [0, 1, 0]),
  },
  {
    name: "scaled oblique axis",
    graph: (b, v) => rotateMaterialXVector(b, v, -35, [2, -3, 4]),
    reference: (v) => mx_rotate3d(v, -35, vec3(2, -3, 4)),
    evaluate: (v) => rotateQuaternion(v, -35, [2, -3, 4]),
  },
  {
    name: "numeric defaults",
    graph: (b, v) =>
      b.vec3(
        v.subtract().swizzle("x"),
        v.mod().swizzle("y"),
        v.abs().pow().swizzle("z"),
      ),
    reference: (v) =>
      vec3(mx_subtract(v).x, mx_modulo(v).y, mx_power(v.abs()).z),
    evaluate: ([x, y, z]) => [x, y - Math.floor(y), Math.abs(z)],
  },
  {
    name: "signed modulo and power",
    graph: (b, v) =>
      b.vec3(
        v.subtract(0.25).swizzle("x"),
        v.mod(-1.25).swizzle("y"),
        v.abs().pow(2).swizzle("z"),
      ),
    reference: (v) =>
      vec3(
        mx_subtract(v, 0.25).x,
        mx_modulo(v, -1.25).y,
        mx_power(v.abs(), 2).z,
      ),
    evaluate: ([x, y, z]) => [
      x - 0.25,
      y + 1.25 * Math.floor(y / -1.25),
      z * z,
    ],
  },
  {
    name: "extended inversion",
    graph: (b, v) =>
      b.vec3(
        b.constant(1).subtract(v.swizzle("x")),
        b.constant(2).subtract(v.swizzle("y")),
        b.constant(-1).subtract(v.swizzle("z")),
      ),
    reference: (v) => vec3(mx_invert(v).x, mx_invert(v, vec3(0, 2, -1)).yz),
    evaluate: ([x, y, z]) => [1 - x, 2 - y, -1 - z],
  },
].map((test) => ({
  ...test,
  inputs: [
    [1.25, -0.75, 2],
    [-2.5, 1.75, -1],
    [0.25, 0.5, 3],
  ],
}));
window.materialXHsvProbe = async (gpu, arithmetic = false) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  const target = new RenderTarget({
      width: 1,
      height: 1,
      format: "rgba16float",
    }),
    rt = new T.RenderTarget(1, 1, { type: T.FloatType });
  const scene = new Scene(),
    rs = new T.Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 4,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 4);
  camera.position.z = rc.position.z = 2;
  const geom = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2),
    rows = [];
  scene.add(camera);
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setRenderTarget(rt);
    for (const test of arithmetic === "numeric"
      ? numericCases
      : arithmetic === "transform"
        ? transformCases
        : arithmetic
          ? arithmeticCases
          : hsvCases) {
      const b = new NodeMaterialBuilder(),
        color = b.uniform("color", "vec3");
      const p = uniform(new T.Vector3());
      b.output.color = b.vec4(test.graph(b, color), 1);
      const mat = b.build({ uniforms: { color: [0, 0, 0] } }),
        rm = new T.MeshBasicNodeMaterial();
      rm.fragmentNode = vec4(test.reference(p), 1);
      const mesh = new Renderable(geom, mat),
        ref = new T.Mesh(rg, rm);
      scene.add(mesh);
      rs.add(ref);
      resolveWorldTransforms(scene);
      try {
        for (const input of test.inputs) {
          mat.setUniform("color", input);
          p.value.set(...input);
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          reference.render(rs, rc);
          const actual = new Float32Array(await native.readPixels(target));
          const upstream = await reference.readRenderTargetPixelsAsync(
            rt,
            0,
            0,
            1,
            1,
          );
          const expected = test.evaluate(input);
          const delta = (a, b) =>
            Math.max(...expected.map((_, i) => Math.abs(a[i] - b[i])));
          rows.push({
            name: test.name,
            input,
            difference: Math.max(
              delta(actual, upstream),
              delta(actual, expected),
              delta(upstream, expected),
            ),
          });
        }
      } finally {
        scene.remove(mesh);
        rs.remove(ref);
        mat.dispose();
        rm.dispose();
      }
    }
  } finally {
    native.dispose();
    reference.dispose();
    target.dispose();
    rt.dispose();
    geom.dispose();
    rg.dispose();
  }
  return rows;
};
document.body.dataset.materialxHsv = "ready";
