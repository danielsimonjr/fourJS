import { BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderBrdfEon,
  shaderEnvironmentBrdf,
  shaderEonDirectionalAlbedo,
  shaderGetShIrradianceAt,
} from "@fourjs/materials";
import {
  GGX_DFG_LUT_HALVES,
  Mesh,
  RenderTarget,
  Texture,
  ggxDfgLutBytes,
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
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  CLEAR,
  DIFFUSE,
  LIGHT_SWEEP,
  NORMAL_VIEW,
  SH_NORMALS,
  SPECULAR_COLOR,
  SPECULAR_F90,
  SIZE,
  VIEW_DIRECTION,
  expectedRow,
  shCoefficients,
} from "./shader-eon-sh-expected.mjs";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-eon-sh-page.json" with { type: "json" };

const r187 = recordedPage(recording);
const size = SIZE;

/** The arithmetic that the rows need, in the builder expression protocol. */
function operations(builder) {
  return {
    u: builder.uv().swizzle("x"),
    v: builder.uv().swizzle("y"),
    vec3: (x, y, z) => builder.vec3(x, y, z),
    num: (value) => builder.constant(value),
    mul: (value, k) => value.multiply(k),
    add: (value, k) => value.add(k),
    sub: (a, b) => a.subtract(b),
    normalize: (value) => value.normalize(),
    color: (r, g, b) => builder.vec4(r, g, b, 1),
  };
}

/**
 * Every per-fragment value the rows share. The numbers come from
 * `shader-eon-sh-expected.mjs`, the same table the CPU oracle evaluates. The
 * recorded r187 rows used them too.
 */
function buildInputs(o) {
  return {
    ...o,
    /** The sweeping light, from the oracle's own coefficient table. */
    light: o.normalize(
      o.vec3(
        ...LIGHT_SWEEP.map(([perU, perV, constant]) =>
          o.add(o.add(o.mul(o.u, perU), o.mul(o.v, perV)), constant),
        ),
      ),
    ),
    normalView: o.vec3(...NORMAL_VIEW),
    viewDirection: o.vec3(...VIEW_DIRECTION),
    diffuseSweep: o.vec3(
      o.add(o.mul(o.u, -0.3), 0.5),
      o.add(o.mul(o.v, 0.15), 0.25),
      o.add(o.mul(o.u, 0.3), 0.125),
    ),
    diffuse: o.vec3(DIFFUSE[0], DIFFUSE[1], DIFFUSE[2]),
    roughness: o.num(0.4),
    zero: o.num(0),
    albedoDotNV: o.add(o.mul(o.u, 0.8), 0.1),
    specularColor: o.vec3(
      SPECULAR_COLOR[0],
      SPECULAR_COLOR[1],
      SPECULAR_COLOR[2],
    ),
    specularF90: o.num(SPECULAR_F90),
    /** The nine SH coefficients as graph vectors, from the shared CPU table. */
    shCoefficients: () => shVectors(o),
    normalUp: o.vec3(...SH_NORMALS.up),
    normalRight: o.vec3(...SH_NORMALS.right),
    normalDiagonal: o.vec3(...SH_NORMALS.diagonal),
  };
}

/**
 * The affine `[perU, perV, constant]` terms of one SH lane, recovered from the
 * CPU table so the graph and the oracle share a single source of truth.
 * `shCoefficients(u, v)` is affine in `u` and `v`, so three samples determine
 * each lane exactly.
 */
function bandTerms(band, channel) {
  const constant = shCoefficients(0, 0)[band][channel];
  const perU = shCoefficients(1, 0)[band][channel] - constant;
  const perV = shCoefficients(0, 1)[band][channel] - constant;
  return [perU, perV, constant];
}

/**
 * Rebuilds {@link shCoefficients} as graph vectors from the affine terms, so a
 * typo in either table moves the row instead of cancelling out.
 */
function shVectors(o) {
  return Array.from({ length: 9 }, (_, band) =>
    o.vec3(
      ...Array.from({ length: 3 }, (_, channel) => {
        const [perU, perV, constant] = bandTerms(band, channel);
        return o.add(o.add(o.mul(o.u, perU), o.mul(o.v, perV)), constant);
      }),
    ),
  );
}

/**
 * One row per credited export: `native` builds the fourJS graph value,
 * `expectedRow` is the independent CPU value.
 *
 * The EON rows keep `normalView` and `viewDirection` explicit and different: a
 * swap of the two moves the pixel, because `dot(N, V)` stays 0.526 while
 * `dot(N, L)` sweeps.
 */
const ROWS = [
  {
    op: "BRDF_EON_zero",
    native: (b, i) =>
      shaderBrdfEon(b, {
        lightDirection: i.light,
        diffuseColor: i.diffuseSweep,
        roughness: i.zero,
        normalView: i.normalView,
        viewDirection: i.viewDirection,
      }),
    width: 3,
  },
  {
    op: "BRDF_EON_rough",
    native: (b, i) =>
      shaderBrdfEon(b, {
        lightDirection: i.light,
        diffuseColor: i.diffuse,
        roughness: i.roughness,
        normalView: i.normalView,
        viewDirection: i.viewDirection,
      }),
    width: 3,
  },
  {
    op: "EON_DirectionalAlbedo_zero",
    native: (b, i) =>
      shaderEonDirectionalAlbedo(b, {
        diffuseColor: i.diffuseSweep,
        roughness: i.zero,
        dotNV: i.albedoDotNV,
      }),
    width: 3,
  },
  {
    op: "EON_DirectionalAlbedo_rough",
    native: (b, i) =>
      shaderEonDirectionalAlbedo(b, {
        diffuseColor: i.diffuse,
        roughness: i.roughness,
        dotNV: i.albedoDotNV,
      }),
    width: 3,
  },
  {
    op: "EnvironmentBRDF",
    native: (b, i) =>
      shaderEnvironmentBrdf(b, {
        dotNV: i.v,
        roughness: i.u,
        specularColor: i.specularColor,
        specularF90: i.specularF90,
      }),
    width: 3,
    texture: true,
  },
  {
    op: "getShIrradianceAt_up",
    native: (b, i) =>
      shaderGetShIrradianceAt(b, {
        normal: i.normalUp,
        shCoefficients: i.shCoefficients(),
      }),
    width: 3,
  },
  {
    op: "getShIrradianceAt_right",
    native: (b, i) =>
      shaderGetShIrradianceAt(b, {
        normal: i.normalRight,
        shCoefficients: i.shCoefficients(),
      }),
    width: 3,
  },
  {
    op: "getShIrradianceAt_diagonal",
    native: (b, i) =>
      shaderGetShIrradianceAt(b, {
        normal: i.normalDiagonal,
        shCoefficients: i.shCoefficients(),
      }),
    width: 3,
  },
];

/** Fill values extending a 1-, 2- or 3-component result to the RGBA output. */
const PADDING = { 1: [0, 0, 1], 2: [0, 1], 3: [1] };

function nativeMaterial(row, textures) {
  const builder = new NodeMaterialBuilder();
  const inputs = buildInputs(operations(builder));
  const value = row.native(builder, inputs);
  builder.output.color = builder.vec4(value, ...PADDING[row.width]);
  return builder.build(row.texture ? { textures } : {});
}

/** A quad filling the view. */
const QUAD = {
  positions: new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]),
  uvs: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
  indices: new Uint16Array([0, 1, 2, 1, 3, 2]),
};

window.eonShProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = r187(gpu ? "webgpu" : "webgl");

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
  const lut = new Texture({
    width: 16,
    height: 16,
    data: ggxDfgLutBytes(),
    format: "rgba16float",
    filter: "linear",
  });
  const mesh = new Mesh(geometry, nativeMaterial(ROWS[0], { dfgLut: lut }));
  scene.add(mesh);
  resolveWorldTransforms(scene);

  const halves = Array.from(GGX_DFG_LUT_HALVES);
  const rows = [];
  try {
    for (const [index, row] of ROWS.entries()) {
      const material = nativeMaterial(row, { dfgLut: lut });
      mesh.material = material;
      try {
        native.render(scene, [view], undefined, target);
        const actual = new Float32Array(await native.readPixels(target));
        const pixels = [],
          expectedPixels = [];
        for (let j = 0; j < size; j++)
          for (let i = 0; i < size; i++) {
            const offset = 4 * (j * size + i);
            pixels.push(Array.from(actual.slice(offset, offset + 4)));
            const u = (i + 0.5) / size,
              v = (j + 0.5) / size;
            expectedPixels.push(expectedRow(row.op, u, v, halves));
          }
        rows.push({
          op: row.op,
          pixels,
          reference: reference[index],
          expected: expectedPixels,
        });
      } finally {
        material.dispose();
      }
    }
  } finally {
    mesh.material.dispose();
    geometry.dispose();
    lut.dispose();
    target.dispose();
    native.dispose();
  }
  return { ops: ROWS.map(({ op }) => op), rows, halves };
};
document.body.dataset.eonSh = "ready";
