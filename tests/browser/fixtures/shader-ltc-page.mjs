import { BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderLtcEvaluate,
  shaderLtcEvaluateVolume,
  shaderLtcUv,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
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
  CLEAR,
  CORNERS,
  CORNERS_CLOCKWISE,
  ESCAPE,
  M_INV,
  SHADING_NORMAL,
  SIZE,
  UV_DOT_NV,
  expectedRow,
} from "./shader-ltc-expected.mjs";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-ltc-page.json" with { type: "json" };
const recorded = recordedPage(recording);
const size = SIZE;

/** The arithmetic that the rows below use, on the fourJS builder's expressions. */
function operations(builder) {
  const num = (value) => builder.constant(value);
  return {
    u: builder.uv().swizzle("x"),
    v: builder.uv().swizzle("y"),
    vec3: (x, y, z) => builder.vec3(x, y, z),
    num,
    constant: num,
    sqrt: (value) => builder.unary("sqrt", value),
    sub: (a, b) => a.subtract(b),
    gte: (a, b) => a.compare(">=", b),
    choose: (condition, then, otherwise) => condition.choose(then, otherwise),
    mInv: builder.constant(M_INV, { type: "mat3" }),
    mul: (value, k) => value.multiply(k),
    add: (value, k) => value.add(k),
    negate: (value) => value.negate(),
    cross: (a, b) => a.cross(b),
    dot: (a, b) => a.dot(b),
    lane: (value, lane) => value.swizzle(lane),
    color: (r, g, b) => builder.vec4(r, g, b, 1),
  };
}

/**
 * The per-fragment inputs every row shares, written against {@link operations}.
 * `dot(N, V)` is swept by moving the view, so the square root in `LTC_Uv` is
 * exercised rather than assumed.
 */
function buildInputs(o) {
  const point = o.vec3(
    o.add(o.mul(o.u, 1.9), -0.95),
    o.add(o.mul(o.v, 1.3), -0.65),
    o.num(0.4),
  );
  const corners = (list) =>
    list.map(([x, y, z]) => o.vec3(o.num(x), o.num(y), o.num(z)));
  /** `lightNormal · (P - p0) >= 0` — the gate r187 applies before either helper. */
  const gated = (list) => {
    const c = corners(list);
    return o.gte(
      o.dot(o.cross(o.sub(c[1], c[0]), o.sub(c[3], c[0])), o.sub(point, c[0])),
      o.num(0),
    );
  };
  /**
   * The lanes added where the gate closes. r187's helper returns the zero
   * vector behind the light plane; plain black there would be
   * indistinguishable from an untouched framebuffer, so the rejected half is
   * drawn as {@link ESCAPE} here and in the r187 recording, and a helper that
   * skips the gate writes its form factor there instead.
   */
  const escape = (list) =>
    [0, 1, 2].map((lane) =>
      o.choose(gated(list), o.num(0), o.num(ESCAPE[lane])),
    );
  const pairAt = (dotNV) => {
    const dot = typeof dotNV === "number" ? o.num(dotNV) : dotNV;
    return {
      N: o.vec3(o.num(0), o.num(0), o.num(1)),
      V: o.vec3(o.num(0), o.sqrt(o.sub(o.num(1), o.mul(dot, dot))), dot),
    };
  };
  return {
    ...o,
    point,
    corners,
    gated,
    escape,
    normal: o.vec3(
      o.num(SHADING_NORMAL[0]),
      o.num(SHADING_NORMAL[1]),
      o.num(SHADING_NORMAL[2]),
    ),
    /** The fixed normal and view whose cosine is {@link UV_DOT_NV}. */
    pairAt,
    roughness: o.add(o.mul(o.u, 0.7), 0.15),
  };
}

/** The four corners of `list` in the helper's `p0`…`p3` slots. */
function cornerArguments(inputs, list) {
  const [p0, p1, p2, p3] = inputs.corners(list);
  return { p0, p1, p2, p3 };
}

/**
 * One row per credited export. The two `LTC_Uv` rows sweep roughness and the
 * cosine separately; each evaluate helper runs on the counter-clockwise
 * rectangle and again on the reversed winding, which flips which half of the
 * viewport is behind the light plane so the escape colour and the form factor
 * swap sides.
 */
const ROWS = [
  {
    op: "LTC_Uv_roughness",
    helper: "uv",
    args: (i) => ({ ...i.pairAt(UV_DOT_NV), roughness: i.roughness }),
  },
  {
    op: "LTC_Uv_dotNV",
    helper: "uv",
    args: (i) => ({
      ...i.pairAt(i.add(i.mul(i.v, 0.6), UV_DOT_NV)),
      roughness: i.constant(0.75),
    }),
  },
  ...["LTC_Evaluate", "LTC_Evaluate_Volume"].flatMap((op) =>
    [CORNERS, CORNERS_CLOCKWISE].map((corners, reversed) => ({
      op: reversed ? `${op}_clockwise` : op,
      helper: op === "LTC_Evaluate" ? "evaluate" : "volume",
      gate: corners,
      args: (i) => {
        const shared = {
          P: i.point,
          ...cornerArguments(i, corners),
        };
        return op === "LTC_Evaluate"
          ? {
              ...shared,
              N: i.normal,
              V: i.negate(i.point),
              mInv: i.mInv,
            }
          : shared;
      },
    })),
  ),
];

function nativeMaterial(row) {
  const builder = new NodeMaterialBuilder();
  const o = operations(builder);
  const inputs = buildInputs(o);
  const args = row.args(inputs);
  builder.output.color = outputColor(
    row,
    inputs,
    row.helper === "evaluate"
      ? shaderLtcEvaluate(builder, args)
      : row.helper === "volume"
        ? shaderLtcEvaluateVolume(builder, args)
        : shaderLtcUv(builder, args),
    inputs,
  );
  return builder.build();
}

/**
 * The stored RGBA for one row. The `LTC_Uv` rows write their vec2 plus a zero
 * lane; the evaluate rows write the helper's scalar over RGB plus the escape
 * offset wherever the gate has closed.
 */
function outputColor(row, inputs, value, o) {
  if (row.helper === "uv")
    return o.color(o.lane(value, "x"), o.lane(value, "y"), 0);
  const escape = inputs.escape(row.gate);
  return o.color(
    o.add(o.lane(value, "x"), escape[0]),
    o.add(o.lane(value, "y"), escape[1]),
    o.add(o.lane(value, "z"), escape[2]),
  );
}

/** A quad filling the view. */
const QUAD = {
  positions: new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]),
  uvs: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
  indices: new Uint16Array([0, 1, 2, 1, 3, 2]),
};

window.ltcProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });

  const target = new RenderTarget({
    width: size,
    height: size,
    format: "rgba16float",
  });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const view = { ...createFullscreenViewport(camera), clearColor: CLEAR };

  const geometry = new BufferGeometry(QUAD);
  const scene = new Scene();
  const mesh = new Mesh(geometry, nativeMaterial(ROWS[0]));
  scene.add(mesh);
  resolveWorldTransforms(scene);

  const rows = [],
    r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  try {
    for (const row of ROWS) {
      const material = nativeMaterial(row);
      mesh.material = material;
      try {
        native.render(scene, [view], undefined, target);
        const actual = new Float32Array(await native.readPixels(target));
        // Linear floats, bottom row first.
        const upstream = r187(row.op);
        const pixels = [],
          referencePixels = [],
          expectedPixels = [];
        for (let j = 0; j < size; j++)
          for (let i = 0; i < size; i++) {
            const offset = 4 * (j * size + i);
            pixels.push(Array.from(actual.slice(offset, offset + 4)));
            referencePixels.push(
              Array.from(upstream.slice(offset, offset + 4)),
            );
            const u = (i + 0.5) / size,
              v = (j + 0.5) / size;
            expectedPixels.push(expectedRow(row.op, u, v));
          }
        rows.push({
          op: row.op,
          pixels,
          reference: referencePixels,
          expected: expectedPixels,
        });
      } finally {
        material.dispose();
      }
    }
  } finally {
    mesh.material.dispose();
    geometry.dispose();
    target.dispose();
    native.dispose();
  }
  return { ops: ROWS.map(({ op }) => op), rows };
};
document.body.dataset.ltc = "ready";
