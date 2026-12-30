import {
  shaderBrdfEon,
  shaderBrdfGgx,
  shaderBrdfLambert,
  shaderBrdfSheen,
  shaderDFGLUT,
  shaderDGGX,
  shaderDGGXAnisotropic,
  shaderEnvironmentBrdf,
  shaderEonDirectionalAlbedo,
  shaderFSchlick,
  shaderGetGeometryRoughness,
  shaderGetRoughness,
  shaderGetShIrradianceAt,
  shaderSchlickToF0,
  shaderVGGXSmithCorrelated,
  shaderVGGXSmithCorrelatedAnisotropic,
  type ShaderExpression,
  type ShaderGraphBuilder,
} from "@fourjs/materials";
import {
  normalView,
  normalViewGeometry,
  positionViewDirection,
} from "./tsl-attributes.js";
import {
  node,
  snapshot,
  type TslInput,
  type TslNode,
  type TslArray,
} from "./tsl-core.js";

type Fields<K extends string> = Readonly<Record<K, TslInput>>;
type Values<K extends string> = Record<K, ShaderExpression>;

// Snapshot only named operands. Unrelated properties on a material or light
// record must never be evaluated while preparing a shader.
function read<K extends string>(source: Fields<K>, names: readonly K[]) {
  const fields = names.map((key) => [key, snapshot(source[key])] as const);
  return (b: ShaderGraphBuilder): Values<K> =>
    Object.fromEntries(
      fields.map(([key, value]) => [key, value(b)]),
    ) as Values<K>;
}
function expression<const K extends string>(
  names: readonly K[],
  build: (b: ShaderGraphBuilder, fields: Values<K>) => ShaderExpression,
) {
  return (source: Fields<K>) => {
    const values = read(source, names);
    return node((b) => build(b, values(b)));
  };
}

/** Diffuse reflectance normalized by pi. */
export const BRDF_Lambert = /* @__PURE__ */ expression(
  ["diffuseColor"],
  shaderBrdfLambert,
);
/** Isotropic GGX microfacet distribution. */
export const D_GGX = /* @__PURE__ */ expression(["alpha", "dotNH"], shaderDGGX);
/** Distribution across distinct tangent and bitangent roughnesses. */
export const D_GGX_Anisotropic = /* @__PURE__ */ expression(
  ["alphaT", "alphaB", "dotNH", "dotTH", "dotBH"],
  shaderDGGXAnisotropic,
);
/** Fresnel reflectance fitted with an exponential. */
export const F_Schlick = /* @__PURE__ */ expression(
  ["f0", "f90", "dotVH"],
  shaderFSchlick,
);
/** Recover normal-incidence reflectance. */
export const Schlick_to_F0 = /* @__PURE__ */ expression(
  ["f", "f90", "dotVH"],
  shaderSchlickToF0,
);
/** Correlated Smith visibility for a single roughness. */
export const V_GGX_SmithCorrelated = /* @__PURE__ */ expression(
  ["alpha", "dotNL", "dotNV"],
  shaderVGGXSmithCorrelated,
);
/** Correlated Smith visibility for tangent and bitangent roughnesses. */
export const V_GGX_SmithCorrelated_Anisotropic = /* @__PURE__ */ expression(
  ["alphaT", "alphaB", "dotTV", "dotBV", "dotTL", "dotBL", "dotNV", "dotNL"],
  shaderVGGXSmithCorrelatedAnisotropic,
);
/** View-dependent diffuse reflectance for the EON model. */
export const EON_DirectionalAlbedo = /* @__PURE__ */ expression(
  ["diffuseColor", "roughness", "dotNV"],
  shaderEonDirectionalAlbedo,
);

type Light = Fields<"lightDirection"> & {
  normalView?: TslInput;
  viewDirection?: TslInput;
};
function directions(input: Light) {
  return read(
    {
      lightDirection: input.lightDirection,
      normalView: input.normalView ?? normalView,
      viewDirection: input.viewDirection ?? positionViewDirection,
    },
    ["lightDirection", "normalView", "viewDirection"],
  );
}

/** Energy-preserving diffuse response with optional explicit view directions. */
export function BRDF_EON(
  input: Light & Fields<"diffuseColor" | "roughness">,
): TslNode {
  const basis = directions(input);
  const value = read(input, ["diffuseColor", "roughness"]);
  return node((b) => shaderBrdfEon(b, { ...basis(b), ...value(b) }));
}

/** Velvet sheen response using explicit color and perceptual roughness. */
export function BRDF_Sheen(
  input: Light & Fields<"sheen" | "sheenRoughness">,
): TslNode {
  const basis = directions(input);
  const value = read(input, ["sheen", "sheenRoughness"]);
  return node((b) => shaderBrdfSheen(b, { ...basis(b), ...value(b) }));
}

/** Specular GGX with a caller-supplied tangent frame for anisotropic highlights. */
export function BRDF_GGX(
  input: Light &
    Fields<"f0" | "f90" | "roughness"> & {
      anisotropy?: Fields<"tangent" | "bitangent" | "alphaT">;
      USE_ANISOTROPY?: boolean;
      USE_IRIDESCENCE?: boolean;
    },
): TslNode {
  if (input.USE_IRIDESCENCE || ("f" in input && input.f != null))
    throw new TypeError("GGX requires the native Schlick Fresnel response.");
  if (input.USE_ANISOTROPY && !input.anisotropy)
    throw new TypeError("Provide a tangent frame for anisotropic GGX.");
  const basis = directions(input);
  const value = read(input, ["f0", "f90", "roughness"]);
  const frame =
    input.anisotropy && input.USE_ANISOTROPY !== false
      ? read(input.anisotropy, ["tangent", "bitangent", "alphaT"])
      : undefined;
  return node((b) =>
    shaderBrdfGgx(b, { ...basis(b), ...value(b), anisotropy: frame?.(b) }),
  );
}

type Geometry = { normalViewGeometry?: TslInput; hasNormals?: boolean };
/** Largest screen-space derivative of the geometric normal. */
export function getGeometryRoughness(input: Geometry = {}): TslNode {
  const normal = snapshot(
    input.hasNormals === false
      ? 0
      : (input.normalViewGeometry ?? normalViewGeometry),
  );
  const hasNormals = input.hasNormals;
  return node((b) =>
    shaderGetGeometryRoughness(b, {
      normalViewGeometry: normal(b),
      hasNormals,
    }),
  );
}
/** Combine authored and geometric roughness within the physical range. */
export function getRoughness(input: Geometry & Fields<"roughness">): TslNode {
  const normal = snapshot(
    input.hasNormals === false
      ? 0
      : (input.normalViewGeometry ?? normalViewGeometry),
  );
  const roughness = snapshot(input.roughness);
  const hasNormals = input.hasNormals;
  return node((b) =>
    shaderGetRoughness(b, {
      roughness: roughness(b),
      normalViewGeometry: normal(b),
      hasNormals,
    }),
  );
}

/** Evaluate nine real spherical-harmonic coefficients in the supplied normal direction. */
export function getShIrradianceAt([normal, coefficients]: readonly [
  TslInput,
  readonly TslInput[] | TslArray,
]): TslNode {
  const direction = snapshot(normal);
  const packed = "getArrayCount" in coefficients;
  if ((packed ? coefficients.getArrayCount() : coefficients.length) !== 9)
    throw new RangeError("Expected nine spherical harmonic coefficients.");
  const values = Array.from({ length: 9 }, (_, i) =>
    snapshot(packed ? coefficients.element(i) : coefficients[i]),
  );
  return node((b) =>
    shaderGetShIrradianceAt(b, {
      normal: direction(b),
      shCoefficients: values.map((get) => get(b)),
    }),
  );
}

/** Sample the native half-float GGX scale and bias table. */
export const DFGLUT = /* @__PURE__ */ expression(
  ["roughness", "dotNV"],
  (b, fields) => shaderDFGLUT(b, { ...fields, sampler: "fourDfgLut" }),
);
/** Apply the GGX table to the specular color and grazing reflectance. */
export const EnvironmentBRDF = /* @__PURE__ */ expression(
  ["roughness", "dotNV", "specularColor", "specularF90"],
  (b, fields) => shaderEnvironmentBrdf(b, { ...fields, sampler: "fourDfgLut" }),
);
