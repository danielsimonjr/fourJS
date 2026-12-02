import { BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderBrdfGgx,
  shaderBrdfLambert,
  shaderBrdfSheen,
  shaderDFGLUT,
  shaderDGGX,
  shaderDGGXAnisotropic,
  shaderFSchlick,
  shaderGetGeometryRoughness,
  shaderGetRoughness,
  shaderSchlickToF0,
  shaderVGGXSmithCorrelated,
  shaderVGGXSmithCorrelatedAnisotropic,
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
  BRDF_GGX,
  BRDF_Lambert,
  BRDF_Sheen,
  DFGLUT,
  D_GGX,
  D_GGX_Anisotropic,
  F_Schlick,
  Fn,
  Schlick_to_F0,
  V_GGX_SmithCorrelated,
  V_GGX_SmithCorrelated_Anisotropic,
  alphaT,
  anisotropy,
  anisotropyB,
  anisotropyT,
  float,
  getGeometryRoughness,
  getRoughness,
  sheen,
  sheenRoughness,
  uv,
  vec3,
  vec4,
} from "three/tsl";
import {
  ARGS,
  SIZE,
  arg,
  bentGeometryRoughness,
  bentNormal,
  expectedBrdfGgx,
  expectedBrdfGgxAnisotropic,
  expectedBrdfSheen,
  expectedDfgLut,
  expectedDggx,
  expectedDggxAnisotropic,
  expectedFSchlick,
  expectedLambert,
  expectedRoughness,
  expectedSchlickToF0,
  expectedVSmith,
  expectedVSmithAnisotropic,
  rowInputs,
} from "./shader-bsdf-ggx-expected.mjs";

const size = SIZE;

/** The sheen albedo r187's `sheen` property node holds in the sheen row. */
const SHEEN = rowInputs(0.5, 0.5).sheen;

/**
 * The helper that resolves each row's name on each side. Both tables key the
 * same thirteen rows, so a row body is written once and each side supplies its
 * own library's export.
 */
const NATIVE = {
  lambert: shaderBrdfLambert,
  dggx: shaderDGGX,
  schlick: shaderFSchlick,
  smith: shaderVGGXSmithCorrelated,
  schlickToF0: shaderSchlickToF0,
  dggxAniso: shaderDGGXAnisotropic,
  smithAniso: shaderVGGXSmithCorrelatedAnisotropic,
  ggx: shaderBrdfGgx,
  sheen: shaderBrdfSheen,
  dfg: shaderDFGLUT,
  geomRough: shaderGetGeometryRoughness,
  roughness: shaderGetRoughness,
};
const REFERENCE = {
  lambert: BRDF_Lambert,
  dggx: D_GGX,
  schlick: F_Schlick,
  smith: V_GGX_SmithCorrelated,
  schlickToF0: Schlick_to_F0,
  dggxAniso: D_GGX_Anisotropic,
  smithAniso: V_GGX_SmithCorrelated_Anisotropic,
  ggx: BRDF_GGX,
  sheen: BRDF_Sheen,
  dfg: DFGLUT,
  geomRough: () => getGeometryRoughness(),
  roughness: (a) => getRoughness({ roughness: a.roughness }),
};

/**
 * The shared per-fragment inputs as node expressions, through either library.
 * `o` supplies the API: `mul`, `add`, `num` and `vec3` for arithmetic and
 * `p(group, key)` for an `ARGS` coefficient. Every row body reads only these, so
 * the fourJS graph and the r187 graph run the same arithmetic.
 */
function buildOps(o) {
  const sweep = (value, k, c) => o.add(o.mul(value, k), c);
  const norm = (value) => value.normalize();
  const vec = (x, y, z) => o.vec3(x, y, z);
  return {
    ...o,
    p: (group, key) =>
      o.add(
        o.add(o.mul(o.u, ARGS[group][key][0]), o.mul(o.v, ARGS[group][key][1])),
        o.num(ARGS[group][key][2]),
      ),
    light: norm(vec(sweep(o.u, 0.6, 0.25), sweep(o.v, 0.7, -0.35), o.num(0.8))),
    normal: norm(
      vec(sweep(o.u, 0.7, -0.35), sweep(o.v, 0.4, -0.2), o.num(0.9)),
    ),
    diffuse: vec(
      sweep(o.u, 0.6, 0.2),
      sweep(o.v, 0.5, 0.15),
      sweep(o.u, -0.6, 0.9),
    ),
    tangent: norm(vec(o.num(1), sweep(o.u, 0.4, -0.2), o.num(0))),
    fresnel: vec(
      sweep(o.u, 0.5, 0.3),
      sweep(o.v, 0.6, 0.25),
      sweep(o.u, -0.4, 0.8),
    ),
    /**
     * The sheen row's light. A light near the view puts the half vector on the
     * normal, where `D_Charlie`'s `sin2h` is floored and the lobe collapses to
     * the clear colour; this oblique one keeps the row readable.
     */
    sheenLight: norm(vec(o.num(0.75), o.num(0.35), o.num(0.45))),
    view: vec(o.num(0), o.num(0), o.num(1)),
    up: vec(o.num(0), o.num(1), o.num(0)),
  };
}

/**
 * One row per r187 export: `width` is the helper's component count (alpha is
 * always one), `args` builds the helper's own arguments from {@link buildOps},
 * and `cpu` is the independent expected value at one fragment's inputs.
 *
 * `bent` rows shade the authored bent quad so `dFdx` is non-zero, `texture` rows
 * bind the DFG table, and `anisotropic`/`sheen` are the two rows whose r187 form
 * reads a property node.
 */
const ROWS = [
  {
    op: "BRDF_Lambert",
    helper: "lambert",
    width: 3,
    args: (o) => ({ diffuseColor: o.diffuse }),
    cpu: (x) => expectedLambert(x.diffuse),
  },
  {
    op: "D_GGX",
    helper: "dggx",
    width: 1,
    args: (o) => ({ alpha: o.p("dggx", "alpha"), dotNH: o.p("dggx", "dotNH") }),
    cpu: (x) => [expectedDggx(...of("dggx", ["alpha", "dotNH"], x))],
  },
  {
    op: "F_Schlick",
    helper: "schlick",
    width: 1,
    args: (o) => ({
      f0: o.p("schlick", "f0"),
      f90: o.num(1),
      dotVH: o.p("schlick", "dotVH"),
    }),
    cpu: (x) => [
      expectedFSchlick(
        arg(ARGS.schlick.f0, x.u, x.v),
        1,
        arg(ARGS.schlick.dotVH, x.u, x.v),
      ),
    ],
  },
  {
    op: "V_GGX_SmithCorrelated",
    helper: "smith",
    width: 1,
    args: (o) => ({
      alpha: o.p("smith", "alpha"),
      dotNL: o.p("smith", "dotNL"),
      dotNV: o.p("smith", "dotNV"),
    }),
    cpu: (x) => [
      expectedVSmith(...of("smith", ["alpha", "dotNL", "dotNV"], x)),
    ],
  },
  {
    op: "Schlick_to_F0",
    helper: "schlickToF0",
    width: 3,
    args: (o) => ({
      f: o.fresnel,
      f90: o.num(1),
      dotVH: o.p("schlickToF0", "dotVH"),
    }),
    cpu: (x) =>
      expectedSchlickToF0(x.fresnel, 1, arg(ARGS.schlickToF0.dotVH, x.u, x.v)),
  },
  {
    op: "D_GGX_Anisotropic",
    helper: "dggxAniso",
    width: 1,
    args: (o) => every(o, "dggxAniso"),
    cpu: (x) => [
      expectedDggxAnisotropic(
        ...of("dggxAniso", ["alphaT", "alphaB", "dotNH", "dotTH", "dotBH"], x),
      ),
    ],
  },
  {
    op: "V_GGX_SmithCorrelated_Anisotropic",
    helper: "smithAniso",
    width: 1,
    args: (o) => every(o, "smithAniso"),
    cpu: (x) => [expectedVSmithAnisotropic(at("smithAniso", x))],
  },
  {
    op: "BRDF_GGX",
    helper: "ggx",
    width: 1,
    args: ggx,
    cpu: (x) => [
      expectedBrdfGgx(
        x,
        arg(ARGS.ggx.f0, x.u, x.v),
        arg(ARGS.ggx.roughness, x.u, x.v),
      ),
    ],
  },
  {
    op: "BRDF_GGX_anisotropy",
    helper: "ggx",
    width: 1,
    anisotropic: true,
    args: (o) => ({
      ...ggx(o),
      tangent: o.tangent,
      bitangent: o.up,
      alphaT: o.p("ggx", "alphaT"),
    }),
    cpu: (x) => [
      expectedBrdfGgxAnisotropic(
        x,
        arg(ARGS.ggx.alphaT, x.u, x.v),
        arg(ARGS.ggx.f0, x.u, x.v),
        arg(ARGS.ggx.roughness, x.u, x.v),
      ),
    ],
  },
  {
    op: "BRDF_Sheen",
    helper: "sheen",
    width: 3,
    sheen: true,
    args: (o) => ({
      lightDirection: o.sheenLight,
      sheenRoughness: o.p("sheen", "sheenRoughness"),
    }),
    cpu: (x) => expectedBrdfSheen(x, arg(ARGS.sheen.sheenRoughness, x.u, x.v)),
  },
  {
    op: "DFGLUT",
    helper: "dfg",
    width: 2,
    texture: true,
    args: (o) => ({ roughness: o.u, dotNV: o.v }),
    cpu: (x) => expectedDfgLut(GGX_DFG_LUT_HALVES, x.u, x.v),
  },
  {
    op: "getGeometryRoughness",
    helper: "geomRough",
    width: 1,
    bent: true,
    args: (o) => ({ normalViewGeometry: o.normalGeometry }),
    cpu: (x) => [bentGeometryRoughness(x.u)],
  },
  {
    op: "getRoughness",
    helper: "roughness",
    width: 1,
    bent: true,
    args: (o) => ({
      roughness: o.p("roughness", "roughness"),
      normalViewGeometry: o.normalGeometry,
    }),
    cpu: (x) => [
      expectedRoughness(
        arg(ARGS.roughness.roughness, x.u, x.v),
        bentGeometryRoughness(x.u),
      ),
    ],
  },
];

/** Every `ARGS` coefficient of `group` as a node. */
function every(o, group) {
  return Object.fromEntries(
    Object.keys(ARGS[group]).map((key) => [key, o.p(group, key)]),
  );
}

/** Every `ARGS` coefficient of `group` as a number at `x`'s `uv`. */
function at(group, x) {
  return Object.fromEntries(
    Object.keys(ARGS[group]).map((key) => [
      key,
      arg(ARGS[group][key], x.u, x.v),
    ]),
  );
}

/** The named coefficients of `group` as numbers at `x`'s `uv`. */
function of(group, names, x) {
  return names.map((name) => arg(ARGS[group][name], x.u, x.v));
}

/** The `BRDF_GGX` arguments both GGX rows share. */
function ggx(o) {
  return {
    lightDirection: o.light,
    normalView: o.normal,
    viewDirection: o.view,
    f0: o.p("ggx", "f0"),
    f90: o.num(1),
    roughness: o.p("ggx", "roughness"),
  };
}

/** Fill values extending a 1-, 2- or 3-component result to the RGBA output. */
const PADDING = { 1: [0, 0, 1], 2: [0, 1], 3: [1] };

function nativeMaterial(row, textures) {
  const builder = new NodeMaterialBuilder();
  const o = buildOps({
    u: builder.uv().swizzle("x"),
    v: builder.uv().swizzle("y"),
    vec3: (x, y, z) => builder.vec3(x, y, z),
    mul: (value, k) => value.multiply(k),
    add: (value, k) => value.add(k),
    num: (value) => value,
    normalGeometry: builder
      .interpolate(builder.attribute("normal"))
      .normalize(),
  });
  const args = row.args(o);
  const value = NATIVE[row.helper](
    builder,
    row.sheen
      ? { ...args, normalView: o.view, viewDirection: o.view, sheen: SHEEN }
      : row.anisotropic
        ? {
            ...args,
            anisotropy: {
              tangent: args.tangent,
              bitangent: args.bitangent,
              alphaT: args.alphaT,
            },
          }
        : args,
  );
  builder.output.color = builder.vec4(value, ...PADDING[row.width]);
  return builder.build(row.texture ? { textures } : {});
}

function referenceMaterial(row) {
  const o = buildOps({
    u: uv().x,
    v: uv().y,
    vec3,
    mul: (value, k) => value.mul(k),
    add: (value, k) => value.add(k),
    num: (value) => float(value),
  });
  const args = row.args(o);
  const material = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  material.fragmentNode = row.anisotropic
    ? Fn(() => {
        anisotropyT.assign(args.tangent);
        anisotropyB.assign(args.bitangent);
        alphaT.assign(args.alphaT);
        return vec4(
          BRDF_GGX({ ...args, USE_ANISOTROPY: anisotropy }),
          ...PADDING[row.width],
        );
      })()
    : row.sheen
      ? Fn(() => {
          sheen.assign(vec3(...SHEEN));
          sheenRoughness.assign(args.sheenRoughness);
          return vec4(
            BRDF_Sheen({ lightDirection: args.lightDirection }),
            ...PADDING[row.width],
          );
        })()
      : vec4(REFERENCE[row.helper](args), ...PADDING[row.width]);
  return material;
}

/** A quad filling the view, with corner normals `bentNormal(u)` when `bent`. */
function quadArrays(bent) {
  const normals = [];
  for (const u of bent ? [0, 1, 0, 1] : [0, 0, 0, 0])
    normals.push(...(bent ? bentNormal(u) : [0, 0, 1]));
  return {
    positions: new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]),
    normals: new Float32Array(normals),
    uvs: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
    indices: new Uint16Array([0, 1, 2, 1, 3, 2]),
  };
}

/** The quad geometry for a row, in both the fourJS and r187 flavours. */
function geometriesFor(arrays) {
  return {
    native: new BufferGeometry(arrays),
    reference: new T.BufferGeometry()
      .setAttribute("position", new T.BufferAttribute(arrays.positions, 3))
      .setAttribute("normal", new T.BufferAttribute(arrays.normals, 3))
      .setAttribute("uv", new T.BufferAttribute(arrays.uvs, 2))
      .setIndex(new T.BufferAttribute(arrays.indices, 1)),
  };
}

/** Expands a helper result to RGBA on the CPU side of the comparison. */
function channels(value) {
  const [r = 0, g = 0, b = 0, a = 1] = value;
  return [r, g, b, a];
}

window.bsdfGgxProbe = async (gpu) => {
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
  const view = createFullscreenViewport(camera);

  const sets = {
    flat: geometriesFor(quadArrays(false)),
    bent: geometriesFor(quadArrays(true)),
  };
  const lut = new Texture({
    width: 16,
    height: 16,
    data: ggxDfgLutBytes(),
    format: "rgba16float",
    filter: "linear",
  });
  const refLut = new T.DataTexture(
    new Uint16Array(GGX_DFG_LUT_HALVES),
    16,
    16,
    T.RGFormat,
    T.HalfFloatType,
  );
  refLut.minFilter = refLut.magFilter = T.LinearFilter;
  refLut.generateMipmaps = false;
  refLut.needsUpdate = true;

  const scene = new Scene(),
    rs = new T.Scene();
  const mesh = new Mesh(
    sets.flat.native,
    nativeMaterial(ROWS[0], { dfgLut: lut }),
  );
  scene.add(mesh);
  resolveWorldTransforms(scene);
  const refMesh = new T.Mesh(sets.flat.reference, referenceMaterial(ROWS[0]));
  rs.add(refMesh);
  ref.setSize(size, size);
  ref.setRenderTarget(rt);

  const rows = [];
  try {
    for (const row of ROWS) {
      const mode = row.bent ? "bent" : "flat";
      const material = nativeMaterial(row, { dfgLut: lut });
      const reference = referenceMaterial(row);
      mesh.geometry = sets[mode].native;
      mesh.material = material;
      refMesh.geometry = sets[mode].reference;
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
            expectedPixels.push(
              channels(row.cpu({ u, v, ...rowInputs(u, v) })),
            );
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
    mesh.geometry = sets.flat.native;
    refMesh.geometry = sets.flat.reference;
    for (const set of Object.values(sets)) {
      set.native.dispose();
      set.reference.dispose();
    }
    lut.dispose();
    refLut.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
  }
  return { ops: ROWS.map(({ op }) => op), rows };
};
document.body.dataset.bsdfGgx = "ready";
