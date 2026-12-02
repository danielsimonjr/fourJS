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
import * as T from "three/webgpu";
import {
  BRDF_EON,
  EON_DirectionalAlbedo,
  EnvironmentBRDF,
  array,
  float,
  getShIrradianceAt,
  uv,
  vec3,
  vec4,
} from "three/tsl";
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

const size = SIZE;

/**
 * The arithmetic both libraries must supply, named once. `fourJS` is the
 * builder expression protocol, `reference` is `three/tsl`'s: they differ only in
 * method spelling (`multiply`/`mul`, `subtract`/`sub`, `constant`/`float`).
 */
function operations(builder, reference) {
  if (reference)
    return {
      u: uv().x,
      v: uv().y,
      vec3,
      num: (value) => float(value),
      mul: (value, k) => value.mul(k),
      add: (value, k) => value.add(k),
      sub: (a, b) => a.sub(b),
      normalize: (value) => value.normalize(),
      /**
       * r187's `getShIrradianceAt` reads its coefficients through a `array(...)`
       * node; `LightProbeNode` passes them as the second positional argument,
       * which is the call form that binds (a single array argument reads the
       * nodes as the parameter list and loses the normal).
       */
      coefficientArray: (list) => array(list),
      color: (r, g, b) => vec4(r, g, b, 1),
    };
  return {
    u: builder.uv().swizzle("x"),
    v: builder.uv().swizzle("y"),
    vec3: (x, y, z) => builder.vec3(x, y, z),
    num: (value) => builder.constant(value),
    mul: (value, k) => value.multiply(k),
    add: (value, k) => value.add(k),
    sub: (a, b) => a.subtract(b),
    normalize: (value) => value.normalize(),
    /** fourJS takes the nine bands as a plain list the helper indexes itself. */
    coefficientArray: (list) => list,
    color: (r, g, b) => builder.vec4(r, g, b, 1),
  };
}

/**
 * Every per-fragment value the rows share. The numbers come from
 * `shader-eon-sh-expected.mjs` — the same table the CPU oracle evaluates — so
 * the two graph sides cannot drift from the expected values.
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
 * `reference` builds the r187 node, `cpu` is the independent expected value.
 *
 * The EON rows keep `normalView` and `viewDirection` explicit and different: a
 * swap of the two (a real argument-order mistake) moves the pixel, because the
 * cosines then no longer read 0.866 and 0.5.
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
    reference: (i) =>
      BRDF_EON({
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
    reference: (i) =>
      BRDF_EON({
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
    reference: (i) =>
      EON_DirectionalAlbedo({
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
    reference: (i) =>
      EON_DirectionalAlbedo({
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
    reference: (i) =>
      EnvironmentBRDF({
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
    reference: (i) =>
      getShIrradianceAt(i.normalUp, i.coefficientArray(i.shCoefficients())),
    width: 3,
  },
  {
    op: "getShIrradianceAt_right",
    native: (b, i) =>
      shaderGetShIrradianceAt(b, {
        normal: i.normalRight,
        shCoefficients: i.shCoefficients(),
      }),
    reference: (i) =>
      getShIrradianceAt(i.normalRight, i.coefficientArray(i.shCoefficients())),
    width: 3,
  },
  {
    op: "getShIrradianceAt_diagonal",
    native: (b, i) =>
      shaderGetShIrradianceAt(b, {
        normal: i.normalDiagonal,
        shCoefficients: i.shCoefficients(),
      }),
    reference: (i) =>
      getShIrradianceAt(
        i.normalDiagonal,
        i.coefficientArray(i.shCoefficients()),
      ),
    width: 3,
  },
];

/** Fill values extending a 1-, 2- or 3-component result to the RGBA output. */
const PADDING = { 1: [0, 0, 1], 2: [0, 1], 3: [1] };

function nativeMaterial(row, textures) {
  const builder = new NodeMaterialBuilder();
  const inputs = buildInputs(operations(builder, false));
  const value = row.native(builder, inputs);
  builder.output.color = builder.vec4(value, ...PADDING[row.width]);
  return builder.build(row.texture ? { textures } : {});
}

function referenceMaterial(row) {
  const inputs = buildInputs(operations(null, true));
  const material = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  material.fragmentNode = vec4(row.reference(inputs), ...PADDING[row.width]);
  return material;
}

/** A quad filling the view, in both the fourJS and r187 flavours. */
function geometryFor(arrays) {
  return {
    native: new BufferGeometry(arrays),
    reference: new T.BufferGeometry()
      .setAttribute("position", new T.BufferAttribute(arrays.positions, 3))
      .setAttribute("uv", new T.BufferAttribute(arrays.uvs, 2))
      .setIndex(new T.BufferAttribute(arrays.indices, 1)),
  };
}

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
  const ref = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await ref.init();

  const target = new RenderTarget({
    width: size,
    height: size,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(size, size, { type: T.HalfFloatType });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const tc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  tc.position.z = 2;
  const view = { ...createFullscreenViewport(camera), clearColor: CLEAR };

  const sets = geometryFor(QUAD);
  const scene = new Scene(),
    rs = new T.Scene();
  const lut = new Texture({
    width: 16,
    height: 16,
    data: ggxDfgLutBytes(),
    format: "rgba16float",
    filter: "linear",
  });
  const mesh = new Mesh(sets.native, nativeMaterial(ROWS[0], { dfgLut: lut }));
  scene.add(mesh);
  resolveWorldTransforms(scene);
  const refMesh = new T.Mesh(sets.reference, referenceMaterial(ROWS[0]));
  rs.add(refMesh);
  ref.setSize(size, size);
  ref.setRenderTarget(rt);
  ref.setClearColor(new T.Color(CLEAR[0], CLEAR[1], CLEAR[2]), 1);

  const halves = Array.from(GGX_DFG_LUT_HALVES);
  const rows = [];
  try {
    for (const row of ROWS) {
      const material = nativeMaterial(row, { dfgLut: lut });
      const reference = referenceMaterial(row);
      mesh.material = material;
      refMesh.material = reference;
      try {
        native.render(scene, [view], undefined, target);
        ref.render(rs, tc);
        const actual = new Float32Array(await native.readPixels(target));
        const bytes = await ref.readRenderTargetPixelsAsync(
          rt,
          0,
          0,
          size,
          size,
        );
        const pixels = [],
          referencePixels = [],
          expectedPixels = [];
        for (let j = 0; j < size; j++)
          for (let i = 0; i < size; i++) {
            const offset = 4 * (j * size + i);
            const refOffset = 4 * ((gpu ? size - 1 - j : j) * size + i);
            pixels.push(Array.from(actual.slice(offset, offset + 4)));
            referencePixels.push(
              Array.from(bytes.slice(refOffset, refOffset + 4), (half) =>
                T.DataUtils.fromHalfFloat(half),
              ),
            );
            const u = (i + 0.5) / size,
              v = (j + 0.5) / size;
            expectedPixels.push(expectedRow(row.op, u, v, halves));
          }
        rows.push({
          op: row.op,
          pixels,
          reference: referencePixels,
          expected: expectedPixels,
        });
      } finally {
        material.dispose();
        reference.dispose();
      }
    }
  } finally {
    mesh.material.dispose();
    refMesh.material.dispose();
    sets.native.dispose();
    sets.reference.dispose();
    lut.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
  }
  return { ops: ROWS.map(({ op }) => op), rows, halves };
};
document.body.dataset.eonSh = "ready";
