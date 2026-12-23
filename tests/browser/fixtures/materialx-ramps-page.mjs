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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/materialx-ramps-page.json" with { type: "json" };

const recorded = recordedPage(recording);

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
export async function compareMaterialXSwatches(gpu, swatches, recorded) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const t = new RenderTarget({
    width: size,
    height: size,
    format: "rgba16float",
  });
  const scene = new Scene(),
    cam = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 4,
    });
  cam.position.z = 2;
  scene.add(cam);
  const geom = planeGeometry({ width: 2, height: 2 }),
    rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const test of swatches) {
      let m;
      if (test.material) {
        m = await test.material();
      } else if (test.graph) {
        const b = new NodeMaterialBuilder();
        b.output.color = b.vec4(test.graph(b), 1);
        m = b.build();
      } else {
        const doc = test.doc ?? test.xml();
        m = createMaterialXUnlitGraph(
          (await createMaterialXLoader().load(new Response(doc), "ramp.mtlx"))
            .materials[0],
        );
      }
      const mesh = new Renderable(geom, m);
      scene.add(mesh);
      resolveWorldTransforms(scene);
      try {
        const draw = () =>
          native.render(scene, [createFullscreenViewport(cam)], undefined, t);
        for (const step of test.steps ?? [undefined]) {
          if (test.draw) test.draw(native, draw, step, m);
          else draw();
          const actual = new Float32Array(await native.readPixels(t)),
            reference = r187("frame");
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
        m.dispose();
      }
    }
  } finally {
    native.dispose();
    geom.dispose();
    t.dispose();
  }
  return rows;
}
window.rampProbe = (gpu) =>
  compareMaterialXSwatches(
    gpu,
    [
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
    ],
    recorded,
  );
document.body.dataset.materialxRamps = "ready";
