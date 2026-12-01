import { numericFile, numericColorFile } from "./materialx-numeric-cases.mjs";
import { createMaterialXLoader } from "@fourjs/assets";
import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  materialXAntialiasedStep,
  materialXDirectionalRamp,
  materialXFourCornerRamp,
  materialXPlace2d,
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
import { createMaterialXUnlitGraph } from "fourJS";
import * as T from "three/webgpu";
import { MaterialXLoader } from "three/addons/loaders/MaterialXLoader.js";
import {
  mx_ramplr,
  mx_ramptb,
  mx_ramp4,
  mx_splitlr,
  mx_splittb,
  mx_aastep,
  mx_place2d,
  mx_transform_uv,
  vec2,
  vec3,
  vec4,
  uv,
} from "three/tsl";

const size = 8;
const clip = (t) => Math.max(0, Math.min(1, t));
const edge = (v, c, dx, dy) => {
  const w = (Math.hypot(dx, dy) * Math.SQRT1_2) / size,
    t = clip(0.5 + (v - c) / (2 * w));
  return t * t * (3 - 2 * t);
};
const cases = [
  {
    name: "clamped ramps",
    graph: (b) => {
      const coord = b.uv().multiply(2).subtract(0.5);
      return b.vec3(
        materialXDirectionalRamp(b, "x", 0, 1, coord),
        materialXDirectionalRamp(b, "y", 1, 0, coord),
        materialXFourCornerRamp(b, 1, 0.25, 0.5, 0, coord),
      );
    },
    reference: () => {
      const coord = uv().mul(2).sub(0.5);
      return vec3(
        mx_ramplr(0, 1, coord),
        mx_ramptb(1, 0, coord),
        mx_ramp4(1, 0.25, 0.5, 0, coord),
      );
    },
    expected: (u, v) => {
      const x = clip(2 * u - 0.5),
        y = clip(2 * v - 0.5);
      return [x, 1 - y, (1 - y) * (1 - x) * 0.5 + y * (1 - x + 0.25 * x)];
    },
  },
  {
    name: "antialiased thresholds",
    graph: (b) =>
      b.vec3(
        materialXDirectionalRamp(b, "x", 0.25, 0.75, undefined, 0.45),
        materialXDirectionalRamp(b, "y", 0, 1, undefined, 0.57),
        materialXAntialiasedStep(b, 0.85, b.uv().dot([1, 0.7])),
      ),
    reference: () =>
      vec3(
        mx_splitlr(0.25, 0.75, 0.45),
        mx_splittb(0, 1, 0.57),
        mx_aastep(0.85, uv().dot(vec2(1, 0.7))),
      ),
    expected: (u, v) => [
      0.25 + 0.5 * edge(u, 0.45, 1, 0),
      edge(v, 0.57, 0, 1),
      edge(u + 0.7 * v, 0.85, 1, 0.7),
    ],
  },
  ...[0, 1, "dynamic"].map((order) => ({
    name: "placement " + order,
    graph: (b) =>
      b.vec3(
        materialXPlace2d(b, b.uv(), {
          pivot: [0.25, 0.5],
          scale: [2, 0.5],
          rotate: 90,
          offset: [0.125, -0.25],
          operationOrder: order === "dynamic" ? b.uv().swizzle("x") : order,
        }),
        b.uv().multiply([2, -1]).add([0.125, 0.5]).swizzle("x"),
      ),
    reference: () =>
      vec3(
        mx_place2d(
          uv(),
          vec2(0.25, 0.5),
          vec2(2, 0.5),
          90,
          vec2(0.125, -0.25),
          order === "dynamic" ? uv().x : order,
        ),
        mx_transform_uv(vec2(2, -1), vec2(0.125, 0.5)).x,
      ),
    expected: (u, v) =>
      (order === "dynamic" ? u >= 0.5 : order)
        ? [
            (v - 0.5 + 0.25) / 2 + 0.25,
            -(u - 0.25 - 0.125) / 0.5 + 0.5,
            2 * u + 0.125,
          ]
        : [
            (v - 0.5) / 0.5 - 0.125 + 0.25,
            -(u - 0.25) / 2 + 0.25 + 0.5,
            2 * u + 0.125,
          ],
  })),
  {
    name: "coordinate defaults",
    graph: (b) =>
      b.vec3(
        materialXPlace2d(b, b.uv()),
        materialXDirectionalRamp(b, "y", 0, 1),
      ),
    reference: () => vec3(mx_place2d(uv()), mx_transform_uv().y),
    expected: (u, v) => [u, v, v],
  },
];
function fileCase() {
  const input = (name, type, value) =>
    `<input name="${name}" type="${type}" value="${value}"/>`;
  const link = (name, type, src) =>
    `<input name="${name}" type="${type}" nodename="${src}"/>`;
  const node = (op, name, type, ports) =>
    `<${op} name="${name}" type="${type}">${ports}</${op}>`;
  const v = (name) => link("texcoord", "vector2", name);
  const placed = node(
    "place2d",
    "p",
    "vector2",
    v("uv") + input("scale", "vector2", "2,1"),
  );
  const left = node(
    "ramplr",
    "lr",
    "float",
    input("valuer", "float", 1) + v("p"),
  );
  const top = node("ramptb", "tb", "float", input("valuet", "float", 1));
  const corners = node(
    "ramp4",
    "corners",
    "float",
    input("valuetl", "float", 1) + input("valuetr", "float", 1) + v("uv"),
  );
  const sx = node(
    "splitlr",
    "sx",
    "float",
    link("valuel", "float", "lr") + link("valuer", "float", "tb") + v("uv"),
  );
  const sy = node(
    "splittb",
    "sy",
    "float",
    link("valuet", "float", "corners") + v("uv"),
  );
  const rgb = node(
    "combine3",
    "rgb",
    "color3",
    link("in1", "float", "sx") +
      link("in2", "float", "sy") +
      link("in3", "float", "lr"),
  );
  return (
    '<materialx version="1.39"><texcoord name="uv" type="vector2"/>' +
    placed +
    left +
    top +
    corners +
    sx +
    sy +
    rgb +
    node(
      "surface_unlit",
      "ink",
      "surfaceshader",
      link("emission_color", "color3", "rgb"),
    ) +
    node(
      "surfacematerial",
      "material",
      "material",
      link("surfaceshader", "surfaceshader", "ink"),
    ) +
    "</materialx>"
  );
}
export async function compareMaterialXSwatches(gpu, swatches) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  const t = new RenderTarget({
      width: size,
      height: size,
      format: "rgba16float",
    }),
    rt = new T.RenderTarget(size, size, { type: T.FloatType });
  const scene = new Scene(),
    rs = new T.Scene(),
    cam = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 4,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 4);
  cam.position.z = rc.position.z = 2;
  scene.add(cam);
  const geom = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2),
    rows = [],
    loader = new MaterialXLoader();
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await ref.init();
    ref.setRenderTarget(rt);
    for (const test of swatches) {
      let m, rm;
      if (test.materials) {
        [m, rm] = await test.materials();
      } else if (test.graph) {
        const b = new NodeMaterialBuilder();
        b.output.color = b.vec4(test.graph(b), 1);
        m = b.build();
        rm = new T.MeshBasicNodeMaterial();
        rm.fragmentNode = vec4(test.reference(), 1);
      } else {
        const doc = test.doc ?? test.xml();
        m = createMaterialXUnlitGraph(
          (await createMaterialXLoader().load(new Response(doc), "ramp.mtlx"))
            .materials[0],
        );
        rm = loader.parse(doc).materials.material;
      }
      const mesh = new Renderable(geom, m),
        other = new T.Mesh(rg, rm);
      scene.add(mesh);
      rs.add(other);
      resolveWorldTransforms(scene);
      try {
        const draw = () => {
          native.render(scene, [createFullscreenViewport(cam)], undefined, t);
          ref.render(rs, rc);
        };
        for (const step of test.steps ?? [undefined]) {
          if (test.draw) test.draw(native, ref, draw, step, m);
          else draw();
          const actual = new Float32Array(await native.readPixels(t)),
            reference = await ref.readRenderTargetPixelsAsync(
              rt,
              0,
              0,
              size,
              size,
            );
          let max = 0,
            worst;
          for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
              const expected = test.expected(
                (x + 0.5) / size,
                (y + 0.5) / size,
                step,
              );
              for (let c = 0; c < 3; c++) {
                const a = actual[(y * size + x) * 4 + c],
                  r = reference[((gpu ? size - y - 1 : y) * size + x) * 4 + c],
                  e = expected[c],
                  d = Math.max(
                    Math.abs(a - r),
                    Math.abs(a - e),
                    Math.abs(r - e),
                  );
                if (!(d <= max)) {
                  max = d;
                  worst = { x, y, c, a, r, e };
                }
              }
            }
          rows.push({ name: test.name, max, worst });
        }
      } finally {
        scene.remove(mesh);
        rs.remove(other);
        m.dispose();
        rm.dispose();
      }
    }
  } finally {
    loader.dispose();
    native.dispose();
    ref.dispose();
    geom.dispose();
    rg.dispose();
    t.dispose();
    rt.dispose();
  }
  return rows;
}
window.rampProbe = (gpu) =>
  compareMaterialXSwatches(gpu, [
    ...cases,
    numericFile,
    numericColorFile,
    {
      name: "MaterialX file",
      xml: fileCase,
      expected: (u, v) => {
        const a = edge(u, 0.5, 1, 0),
          b = edge(v, 0.5, 0, 1);
        return [((1 - a) * u) / 2 + a * v, b * v, u / 2];
      },
    },
  ]);
document.body.dataset.materialxRamps = "ready";
