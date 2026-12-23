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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/materialx-hsv-page.json" with { type: "json" };

const recorded = recordedPage(recording);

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
    evaluate: (v) => v,
  },
  {
    name: "clockwise plane",
    graph: (b, v) =>
      b.vec3(rotateMaterialXVector(b, v.swizzle("xy"), v.swizzle("z")), 0),
    evaluate: ([x, y, d]) => rotateQuaternion([x, y, 0], d, [0, 0, 1]),
  },
  {
    name: "unit Y",
    graph: (b, v) => rotateMaterialXVector(b, v, 90),
    evaluate: (v) => rotateQuaternion(v, 90, [0, 1, 0]),
  },
  {
    name: "scaled oblique axis",
    graph: (b, v) => rotateMaterialXVector(b, v, -35, [2, -3, 4]),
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
  const mode = arithmetic === true ? "arithmetic" : arithmetic || "hsv";
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} ${mode}`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 4,
    });
  camera.position.z = 2;
  const geom = planeGeometry({ width: 2, height: 2 }),
    rows = [];
  scene.add(camera);
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const test of arithmetic === "numeric"
      ? numericCases
      : arithmetic === "transform"
        ? transformCases
        : arithmetic
          ? arithmeticCases
          : hsvCases) {
      const b = new NodeMaterialBuilder(),
        color = b.uniform("color", "vec3");
      b.output.color = b.vec4(test.graph(b, color), 1);
      const mat = b.build({ uniforms: { color: [0, 0, 0] } });
      const mesh = new Renderable(geom, mat);
      scene.add(mesh);
      resolveWorldTransforms(scene);
      try {
        for (const input of test.inputs) {
          mat.setUniform("color", input);
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          const actual = new Float32Array(await native.readPixels(target));
          const upstream = r187("color");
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
        mat.dispose();
      }
    }
  } finally {
    native.dispose();
    target.dispose();
    geom.dispose();
  }
  return rows;
};
document.body.dataset.materialxHsv = "ready";
