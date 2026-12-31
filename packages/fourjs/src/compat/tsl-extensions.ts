import {
  MaterialUniformGroup,
  ShaderReferenceNode,
  shaderBasicPointShadowFilter,
  shaderBasicShadowFilter,
  shaderBillboard,
  shaderBuiltinAOContext,
  shaderBuiltinGIContext,
  shaderBuiltinShadowContext,
  shaderDefined,
  shaderFog,
  shaderLtcEvaluate,
  shaderLtcEvaluateVolume,
  shaderLtcUv,
  shaderPcfShadowFilter,
  shaderPmremTexture,
  shaderPointShadowFilter,
  shaderRange,
  shaderSampleNode,
  shaderVSMShadowFilter,
  shaderViewportDepthTexture,
  shaderViewportLinearDepth,
  type ShaderExpression,
  type ShaderFloatType,
  type ShaderGraphBuilder,
  type ShaderReferenceTarget,
} from "@fourjs/materials";
import { Matrix4, Vector2, type Matrix3 } from "@fourjs/math";
import { Color } from "./basic.js";
import { Euler } from "./math.js";
import { Texture } from "./texture.js";
import { cameraFar, cameraNear, normalView } from "./tsl-attributes.js";
import {
  fromExpression,
  node,
  snapshot,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";
import { currentCompilingMaterial } from "./tsl-material-context.js";
import {
  texture,
  textureBindingSlot,
  type TslTextureNode,
} from "./tsl-textures.js";
import { materialValue } from "./tsl-uniforms.js";
import { viewportDepthTexture } from "./tsl-uv.js";
import type { UniformInput } from "./uniform-value.js";

/** A TSL fog node combining a fog color with a scalar blend factor. */
export type TslFogNode = TslNode & {
  readonly isFogNode: true;
  readonly colorNode: TslNode;
  readonly factorNode: TslNode;
  apply(output: TslInput): TslNode;
};

/** Pair a fog color with a scalar factor; evaluates to its factor and blends RGB via `apply`. */
export function fog(fogColor: TslInput | Color, factor: TslInput): TslFogNode {
  const colorNode =
    fogColor instanceof Color
      ? vec3(fogColor.r, fogColor.g, fogColor.b)
      : vec3(fogColor);
  const factorNode = node(snapshot(factor));
  return node((b) => factorNode.build(b), false, undefined, {
    isFogNode: true,
    colorNode,
    factorNode,
    apply(output: TslInput): TslNode {
      const base = vec4(output).build;
      return node((b) =>
        shaderFog(b, base(b), colorNode.build(b), factorNode.build(b)),
      );
    },
  }) as TslFogNode;
}

/** Camera-facing clip-space vertex position for a billboarded mesh. */
export function billboarding(
  options: {
    readonly position?: TslInput | null;
    readonly horizontal?: boolean;
    readonly vertical?: boolean;
    readonly horizontalRotation?: boolean;
  } = {},
): TslNode {
  const pos = options.position == null ? undefined : snapshot(options.position);
  const { horizontal, vertical, horizontalRotation } = options;
  return node((b) =>
    shaderBillboard(b, {
      position: pos?.(b),
      horizontal,
      vertical,
      horizontalRotation,
    }),
  );
}

type TextureInput = Parameters<typeof textureBindingSlot>[0];

/** Sample a prefiltered cubemap environment at a roughness-derived mip level. */
export function pmremTexture(
  source: TextureInput,
  uvNode?: TslInput | null,
  levelNode?: TslInput | null,
): TslNode {
  const bound = textureBindingSlot(source);
  if (bound.dimension !== "cube")
    throw new TypeError("pmremTexture requires a prefiltered cube texture.");
  const direction = uvNode == null ? undefined : snapshot(uvNode);
  const roughness = levelNode == null ? undefined : snapshot(levelNode);
  return node((b) =>
    shaderPmremTexture(b, {
      sampler: bound.name(b),
      direction: direction?.(b),
      roughness: roughness?.(b),
    }),
  );
}

/** Linearized depth from the active viewport depth attachment (screen) or sampled depth (surface). */
export const viewportLinearDepth: TslNode = /* @__PURE__ */ node((b) =>
  b.domain === "screen"
    ? shaderViewportLinearDepth(
        b,
        viewportDepthTexture().x.build(b),
        b.uniform("cameraNear", "float"),
        b.uniform("cameraFar", "float"),
      )
    : shaderViewportLinearDepth(
        b,
        shaderViewportDepthTexture(b, b.uv()).swizzle("x"),
        cameraNear.build(b),
        cameraFar.build(b),
      ),
);

/** Lookup coordinates into the 64x64 LTC table for rectangular area lighting. */
export function LTC_Uv(inputs: {
  readonly N: TslInput;
  readonly V: TslInput;
  readonly roughness: TslInput;
}): TslNode {
  const n = snapshot(inputs.N),
    v = snapshot(inputs.V),
    r = snapshot(inputs.roughness);
  return node((b) => shaderLtcUv(b, { N: n(b), V: v(b), roughness: r(b) }));
}

/** Horizon-clipped rectangular area-light form factor with LTC matrix transform. */
export function LTC_Evaluate(inputs: {
  readonly N: TslInput;
  readonly V: TslInput;
  readonly P: TslInput;
  readonly mInv: TslInput | Matrix3;
  readonly p0: TslInput;
  readonly p1: TslInput;
  readonly p2: TslInput;
  readonly p3: TslInput;
}): TslNode {
  const n = snapshot(inputs.N),
    v = snapshot(inputs.V),
    p = snapshot(inputs.P),
    p0 = snapshot(inputs.p0),
    p1 = snapshot(inputs.p1),
    p2 = snapshot(inputs.p2),
    p3 = snapshot(inputs.p3);
  const matrix =
    inputs.mInv && typeof inputs.mInv === "object" && "elements" in inputs.mInv
      ? inputs.mInv
      : snapshot(inputs.mInv);
  return node((b) =>
    shaderLtcEvaluate(b, {
      N: n(b),
      V: v(b),
      P: p(b),
      mInv: typeof matrix === "function" ? matrix(b) : matrix,
      p0: p0(b),
      p1: p1(b),
      p2: p2(b),
      p3: p3(b),
    }),
  );
}

/** Volumetric rectangular area-light form factor projected onto the unit sphere. */
export function LTC_Evaluate_Volume(inputs: {
  readonly P: TslInput;
  readonly p0: TslInput;
  readonly p1: TslInput;
  readonly p2: TslInput;
  readonly p3: TslInput;
}): TslNode {
  const p = snapshot(inputs.P),
    p0 = snapshot(inputs.p0),
    p1 = snapshot(inputs.p1),
    p2 = snapshot(inputs.p2),
    p3 = snapshot(inputs.p3);
  return node((b) =>
    shaderLtcEvaluateVolume(b, {
      P: p(b),
      p0: p0(b),
      p1: p1(b),
      p2: p2(b),
      p3: p3(b),
    }),
  );
}

interface PlanarShadowInput {
  readonly depthTexture: TextureInput;
  readonly shadowCoord: TslInput;
  readonly depthLayer?: TslInput | null;
  readonly reversedDepth?: boolean;
}

/** Single-tap planar shadow map comparison. */
export function BasicShadowFilter(inputs: PlanarShadowInput): TslNode {
  const bound = textureBindingSlot(inputs.depthTexture);
  const coord = snapshot(inputs.shadowCoord);
  const layer =
    inputs.depthLayer == null ? undefined : snapshot(inputs.depthLayer);
  const reversedDepth = inputs.reversedDepth;
  return node((b) =>
    shaderBasicShadowFilter(b, bound.name(b), coord(b), {
      depthLayer: layer?.(b),
      reversedDepth,
    }),
  );
}

/** Single-tap cubemap point shadow comparison. */
export function BasicPointShadowFilter(inputs: {
  readonly depthTexture: TextureInput;
  readonly bd3D: TslInput;
  readonly dp: TslInput;
  readonly reversedDepth?: boolean;
}): TslNode {
  const bound = textureBindingSlot(inputs.depthTexture);
  const dir = snapshot(inputs.bd3D);
  const dp = snapshot(inputs.dp);
  const reversedDepth = inputs.reversedDepth;
  return node((b) =>
    shaderBasicPointShadowFilter(b, bound.name(b), dir(b), dp(b), {
      reversedDepth,
    }),
  );
}

/** Variance shadow map filter over a two-moment shadow texture. */
export function VSMShadowFilter(inputs: PlanarShadowInput): TslNode {
  const bound = textureBindingSlot(inputs.depthTexture);
  const coord = snapshot(inputs.shadowCoord);
  const layer =
    inputs.depthLayer == null ? undefined : snapshot(inputs.depthLayer);
  const reversedDepth = inputs.reversedDepth;
  return node((b) =>
    shaderVSMShadowFilter(b, bound.name(b), coord(b), {
      depthLayer: layer?.(b),
      reversedDepth,
    }),
  );
}

interface ShadowConfigLike {
  readonly radius?: TslInput;
  readonly mapSize?: { readonly x: number; readonly y?: number } | TslInput;
  readonly bias?: TslInput;
  readonly camera?: { readonly near: TslInput; readonly far: TslInput };
}

function shadowMapSize(shadow?: ShadowConfigLike): TslInput {
  const raw = shadow?.mapSize;
  if (raw && typeof raw === "object" && "x" in raw && typeof raw.x === "number")
    return raw.x;
  return (raw as TslInput | undefined) ?? 512;
}

/** Five-tap rotated Vogel-disk PCF planar shadow filter. */
export function PCFShadowFilter(
  inputs: PlanarShadowInput & {
    readonly shadow?: ShadowConfigLike;
    readonly rotation?: TslInput | null;
  },
): TslNode {
  const bound = textureBindingSlot(inputs.depthTexture);
  const coord = snapshot(inputs.shadowCoord);
  const radius = snapshot(inputs.shadow?.radius ?? 1);
  const mapSize = snapshot(shadowMapSize(inputs.shadow));
  const layer =
    inputs.depthLayer == null ? undefined : snapshot(inputs.depthLayer);
  const rotation =
    inputs.rotation == null ? undefined : snapshot(inputs.rotation);
  const reversedDepth = inputs.reversedDepth;
  return node((b) =>
    shaderPcfShadowFilter(b, {
      depthTexture: bound.name(b),
      shadowCoord: coord(b),
      radius: radius(b),
      mapSize: mapSize(b),
      depthLayer: layer?.(b),
      rotation: rotation?.(b),
      reversedDepth,
    }),
  );
}

/** Five-tap rotated Vogel-disk cubemap point shadow filter. */
export function PointShadowFilter(inputs: {
  readonly depthTexture: TextureInput;
  readonly bd3D: TslInput;
  readonly distance: TslInput;
  readonly shadow?: ShadowConfigLike;
  readonly rotation?: TslInput | null;
  readonly reversedDepth?: boolean;
}): TslNode {
  const bound = textureBindingSlot(inputs.depthTexture);
  const dir = snapshot(inputs.bd3D);
  const distance = snapshot(inputs.distance);
  const radius = snapshot(inputs.shadow?.radius ?? 1);
  const mapSize = snapshot(shadowMapSize(inputs.shadow));
  const near = snapshot(inputs.shadow?.camera?.near ?? 0.5);
  const far = snapshot(inputs.shadow?.camera?.far ?? 500);
  const bias =
    inputs.shadow?.bias === undefined
      ? undefined
      : snapshot(inputs.shadow.bias);
  const rotation =
    inputs.rotation == null ? undefined : snapshot(inputs.rotation);
  const reversedDepth = inputs.reversedDepth;
  return node((b) =>
    shaderPointShadowFilter(b, {
      depthTexture: bound.name(b),
      bd3D: dir(b),
      distance: distance(b),
      radius: radius(b),
      mapSize: mapSize(b),
      near: near(b),
      far: far(b),
      bias: bias?.(b),
      rotation: rotation?.(b),
      reversedDepth,
    }),
  );
}

/** Evaluate a sampling callback at explicit or default geometry UV coordinates. */
export function sample(
  callback: (uv: TslNode) => TslInput,
  coord?: TslInput | null,
): TslNode {
  if (typeof callback !== "function")
    throw new TypeError("TSL sample requires an evaluation callback.");
  const readUv = coord == null ? undefined : snapshot(coord);
  return node((b) =>
    shaderSampleNode(
      b,
      (uvExpr) => snapshot(callback(fromExpression(uvExpr)))(b),
      readUv?.(b),
    ),
  );
}

/** Evaluate whether a TSL expression is statically defined (nonzero for constants, true for dynamic nodes). */
export function defined(value: TslInput | null | undefined): TslNode {
  if (value == null) return node((b) => b.constant(0));
  const read = snapshot(value);
  return node((b) => b.constant(shaderDefined(read(b), b) ? 1 : 0));
}

function activeRefractionRatio(b: ShaderGraphBuilder): ShaderExpression {
  const mat = currentCompilingMaterial();
  if (mat && typeof mat.refractionRatio === "number")
    return materialValue(b, () => (mat.refractionRatio as number) ?? 0.98);
  return b.constant(0.98);
}

/** Refracted direction in world space using the active material's refractionRatio. */
export const refractVector: TslNode = /* @__PURE__ */ node((b) =>
  b.cubeDirection(activeRefractionRatio(b), "world"),
);

/** Refracted direction in view space using the active material's refractionRatio. */
export const refractView: TslNode = /* @__PURE__ */ node((b) =>
  b.cubeDirection(activeRefractionRatio(b), "view"),
);

/** Per-instance deterministic random value interpolated between constant bounds. */
export function range(min: TslInput, max: TslInput, seed = 0): TslNode {
  const lo = snapshot(min),
    hi = snapshot(max);
  return node((b) => shaderRange(b, lo(b), hi(b), { seed }));
}

function readTypedReference(refNode: ShaderReferenceNode): () => UniformInput {
  return () => {
    const val = refNode.read();
    return (Array.isArray(val) ? Float32Array.from(val) : val) as UniformInput;
  };
}

/** Live uniform reading a dotted property path on an explicit object. */
function tslReference(
  name: string,
  type: ShaderFloatType,
  object?: object | null,
  count: number | null = null,
): TslNode {
  const refNode = new ShaderReferenceNode(
    name,
    type,
    (object as ShaderReferenceTarget | null | undefined) ?? null,
    count,
  );
  return node((b) => {
    if (!refNode.reference) {
      const mat = currentCompilingMaterial();
      if (!mat)
        throw new TypeError(
          `Reference ${JSON.stringify(name)} requires an object or active material.`,
        );
      refNode.updateReference(mat);
    }
    return materialValue(b, readTypedReference(refNode));
  });
}
export { tslReference as reference };

/** Live uniform reading a property from the compiling NodeMaterial or an explicit material. */
export function materialReference(
  name: string,
  type: ShaderFloatType,
  material?: object | null,
): TslNode {
  return node((b) => {
    const target =
      (material as ShaderReferenceTarget | null | undefined) ??
      currentCompilingMaterial();
    if (!target)
      throw new Error(
        `materialReference(${JSON.stringify(name)}) requires a NodeMaterial compilation context.`,
      );
    const refNode = new ShaderReferenceNode(name, type, target);
    return materialValue(b, readTypedReference(refNode));
  });
}

function scalarMaterialAccessor(property: string, fallback: number): TslNode {
  return node((b) => {
    const mat = currentCompilingMaterial();
    if (!mat) return b.constant(fallback);
    return materialValue(b, () => {
      const value = mat[property];
      return typeof value === "number" ? value : fallback;
    });
  });
}

function colorMaterialAccessor(property: string, fallbackHex: number): TslNode {
  const fallbackColor = new Color(fallbackHex);
  return node((b) => {
    const mat = currentCompilingMaterial();
    if (!mat) return b.constant([...fallbackColor.native]);
    return materialValue(b, () => {
      const value = mat[property];
      return value instanceof Color ? value : fallbackColor;
    });
  });
}

/** Live RGB color of the compiling NodeMaterial. */
export const materialColor = /* @__PURE__ */ colorMaterialAccessor(
  "color",
  0xffffff,
);
/** Live scalar opacity of the compiling NodeMaterial. */
export const materialOpacity = /* @__PURE__ */ scalarMaterialAccessor(
  "opacity",
  1,
);
/** Live emissive color multiplied by emissiveIntensity on the compiling NodeMaterial. */
export const materialEmissive: TslNode = /* @__PURE__ */ node((b) => {
  const mat = currentCompilingMaterial();
  if (!mat) return b.constant([0, 0, 0]);
  const zero = new Color(0);
  const rgb = materialValue(b, () =>
    mat.emissive instanceof Color ? mat.emissive : zero,
  );
  const intensity = materialValue(b, () =>
    typeof mat.emissiveIntensity === "number" ? mat.emissiveIntensity : 1,
  );
  return rgb.multiply(intensity);
});
/** Live view-space normal of the compiling NodeMaterial (normalNode or smooth view normal). */
export const materialNormal: TslNode = /* @__PURE__ */ node((b) => {
  const mat = currentCompilingMaterial();
  const custom = mat?.normalNode as TslNode | null | undefined;
  return custom ? snapshot(custom)(b) : normalView.build(b);
});
/** Live scalar roughness of the compiling NodeMaterial. */
export const materialRoughness = /* @__PURE__ */ scalarMaterialAccessor(
  "roughness",
  1,
);
/** Live scalar metalness of the compiling NodeMaterial. */
export const materialMetalness = /* @__PURE__ */ scalarMaterialAccessor(
  "metalness",
  0,
);
/** Live Blinn-Phong shininess exponent of the compiling NodeMaterial. */
export const materialShininess = /* @__PURE__ */ scalarMaterialAccessor(
  "shininess",
  30,
);
/** Live Blinn-Phong specular highlight color of the compiling NodeMaterial. */
export const materialSpecular = /* @__PURE__ */ colorMaterialAccessor(
  "specular",
  0x111111,
);
/** Live alphaTest threshold of the compiling NodeMaterial. */
export const materialAlphaTest = /* @__PURE__ */ scalarMaterialAccessor(
  "alphaTest",
  0,
);
/** Live clearcoat weight of the compiling NodeMaterial. */
export const materialClearcoat = /* @__PURE__ */ scalarMaterialAccessor(
  "clearcoat",
  0,
);
/** Live clearcoat roughness of the compiling NodeMaterial. */
export const materialClearcoatRoughness =
  /* @__PURE__ */ scalarMaterialAccessor("clearcoatRoughness", 0);
/** Live dielectric index of refraction of the compiling NodeMaterial. */
export const materialIOR = /* @__PURE__ */ scalarMaterialAccessor("ior", 1.5);
/** Live dielectric specular tint of the compiling NodeMaterial. */
export const materialSpecularColor = /* @__PURE__ */ colorMaterialAccessor(
  "specularColor",
  0xffffff,
);
/** Live dielectric specular intensity of the compiling NodeMaterial. */
export const materialSpecularIntensity = /* @__PURE__ */ scalarMaterialAccessor(
  "specularIntensity",
  1,
);
/** Live environment map intensity of the compiling NodeMaterial. */
export const materialEnvIntensity = /* @__PURE__ */ scalarMaterialAccessor(
  "envMapIntensity",
  1,
);
/** Live line width of the compiling NodeMaterial. */
export const materialLineWidth = /* @__PURE__ */ scalarMaterialAccessor(
  "linewidth",
  1,
);
/** Live dashed-line scale of the compiling NodeMaterial. */
export const materialLineScale = /* @__PURE__ */ scalarMaterialAccessor(
  "scale",
  1,
);
/** Live dashed-line dashSize of the compiling NodeMaterial. */
export const materialLineDashSize = /* @__PURE__ */ scalarMaterialAccessor(
  "dashSize",
  3,
);
/** Live dashed-line gapSize of the compiling NodeMaterial. */
export const materialLineGapSize = /* @__PURE__ */ scalarMaterialAccessor(
  "gapSize",
  1,
);
/** Live dashed-line dashOffset of the compiling NodeMaterial. */
export const materialLineDashOffset = /* @__PURE__ */ scalarMaterialAccessor(
  "dashOffset",
  0,
);
/** Live point size of the compiling NodeMaterial. */
export const materialPointSize = /* @__PURE__ */ scalarMaterialAccessor(
  "size",
  1,
);
/** Live sprite rotation of the compiling NodeMaterial. */
export const materialRotation = /* @__PURE__ */ scalarMaterialAccessor(
  "rotation",
  0,
);
/** Live sheen RGB color multiplied by sheen weight of the compiling NodeMaterial. */
export const materialSheen: TslNode = /* @__PURE__ */ node((b) => {
  const mat = currentCompilingMaterial();
  if (!mat) return b.constant([0, 0, 0]);
  const white = new Color(0xffffff);
  const rgb = materialValue(b, () =>
    mat.sheenColor instanceof Color ? mat.sheenColor : white,
  );
  const weight = materialValue(b, () =>
    typeof mat.sheen === "number" ? mat.sheen : 0,
  );
  return rgb.multiply(weight);
});
/** Live sheen roughness of the compiling NodeMaterial. */
export const materialSheenRoughness = /* @__PURE__ */ scalarMaterialAccessor(
  "sheenRoughness",
  1,
);
/** Live iridescence weight of the compiling NodeMaterial. */
export const materialIridescence = /* @__PURE__ */ scalarMaterialAccessor(
  "iridescence",
  0,
);
/** Live iridescence IOR of the compiling NodeMaterial. */
export const materialIridescenceIOR = /* @__PURE__ */ scalarMaterialAccessor(
  "iridescenceIOR",
  1.3,
);
/** Live iridescence film thickness (nm) of the compiling NodeMaterial. */
export const materialIridescenceThickness: TslNode = /* @__PURE__ */ node(
  (b) => {
    const mat = currentCompilingMaterial();
    if (!mat) return b.constant(400);
    return materialValue(b, () => {
      const range = mat.iridescenceThicknessRange;
      if (Array.isArray(range) && typeof range[1] === "number") return range[1];
      return 400;
    });
  },
);
/** Live anisotropy strength of the compiling NodeMaterial. */
export const materialAnisotropy = /* @__PURE__ */ scalarMaterialAccessor(
  "anisotropy",
  0,
);
/** Live 2D anisotropy direction vector `[cos(rot) * a, sin(rot) * a]`. */
export const materialAnisotropyVector: TslNode = /* @__PURE__ */ node((b) => {
  const mat = currentCompilingMaterial();
  if (!mat) return b.constant([0, 0]);
  const out = new Vector2();
  return materialValue(b, () => {
    const a = typeof mat.anisotropy === "number" ? mat.anisotropy : 0;
    const rot =
      typeof mat.anisotropyRotation === "number" ? mat.anisotropyRotation : 0;
    return out.set(Math.cos(rot) * a, Math.sin(rot) * a);
  });
});
/** Live dielectric transmission factor of the compiling NodeMaterial. */
export const materialTransmission = /* @__PURE__ */ scalarMaterialAccessor(
  "transmission",
  0,
);
/** Live volumetric thickness of the compiling NodeMaterial. */
export const materialThickness = /* @__PURE__ */ scalarMaterialAccessor(
  "thickness",
  0,
);
/** Live Beer-Lambert volume attenuation color of the compiling NodeMaterial. */
export const materialAttenuationColor = /* @__PURE__ */ colorMaterialAccessor(
  "attenuationColor",
  0xffffff,
);
/** Live Beer-Lambert volume attenuation distance of the compiling NodeMaterial. */
export const materialAttenuationDistance =
  /* @__PURE__ */ scalarMaterialAccessor("attenuationDistance", 1e6);
/** Live chromatic dispersion factor of the compiling NodeMaterial. */
export const materialDispersion = /* @__PURE__ */ scalarMaterialAccessor(
  "dispersion",
  0,
);
/** Live reflectivity scalar of the compiling NodeMaterial. */
export const materialReflectivity = /* @__PURE__ */ scalarMaterialAccessor(
  "reflectivity",
  0.5,
);
/** Live refraction ratio of the compiling NodeMaterial. */
export const materialRefractionRatio = /* @__PURE__ */ scalarMaterialAccessor(
  "refractionRatio",
  0.98,
);
/** Live Oren-Nayar diffuse roughness of the compiling NodeMaterial. */
export const materialDiffuseRoughness = /* @__PURE__ */ scalarMaterialAccessor(
  "diffuseRoughness",
  0,
);
/** Live retroreflectivity scalar of the compiling NodeMaterial. */
export const materialRetroreflectivity = /* @__PURE__ */ scalarMaterialAccessor(
  "retroreflectivity",
  0,
);
/** Live Phong/Lambert specular strength scalar of the compiling NodeMaterial. */
export const materialSpecularStrength = /* @__PURE__ */ scalarMaterialAccessor(
  "specularStrength",
  1,
);
/** Live 4x4 environment rotation matrix of the compiling NodeMaterial. */
export const materialEnvRotation: TslNode = /* @__PURE__ */ node((b) => {
  const mat = currentCompilingMaterial();
  const rotMat = new Matrix4();
  if (!mat) return b.constant(Array.from(rotMat.elements), { type: "mat4" });
  return materialValue(b, () => {
    const euler = mat.envMapRotation;
    if (euler instanceof Euler) {
      rotMat.makeRotationFromEuler(euler);
    } else {
      rotMat.identity();
    }
    return rotMat;
  });
});
/** Live view-space clearcoat normal of the compiling NodeMaterial. */
export const materialClearcoatNormal: TslNode = /* @__PURE__ */ node((b) => {
  const mat = currentCompilingMaterial();
  const custom = mat?.clearcoatNormalNode as TslNode | null | undefined;
  return custom ? snapshot(custom)(b) : normalView.build(b);
});
/** Live ambient occlusion factor sampled from `aoMap` scaled by `aoMapIntensity`, or 1. */
export const materialAO: TslNode = /* @__PURE__ */ node((b) => {
  const mat = currentCompilingMaterial();
  if (!mat || !(mat.aoMap instanceof Texture)) return b.constant(1);
  const sampleAo = texture(mat.aoMap).r.build(b);
  const intensity = materialValue(b, () =>
    typeof mat.aoMapIntensity === "number" ? mat.aoMapIntensity : 1,
  );
  return b.constant(1).mix(sampleAo, intensity);
});
/** Live lightmap irradiance sampled from `lightMap` scaled by `lightMapIntensity`, or black. */
export const materialLightMap: TslNode = /* @__PURE__ */ node((b) => {
  const mat = currentCompilingMaterial();
  if (!mat || !(mat.lightMap instanceof Texture)) return b.constant([0, 0, 0]);
  const sampleLight = texture(mat.lightMap).rgb.build(b);
  const intensity = materialValue(b, () =>
    typeof mat.lightMapIntensity === "number" ? mat.lightMapIntensity : 1,
  );
  return sampleLight.multiply(intensity);
});

/** Named uniform group handle backed by native MaterialUniformGroup storage. */
export interface TslUniformGroup {
  readonly isUniformGroupNode: true;
  readonly name: string;
  readonly shared: boolean;
  readonly order: number;
  readonly native: MaterialUniformGroup;
}

/** Create a per-material named uniform group. */
export function uniformGroup(name: string): TslUniformGroup {
  return {
    isUniformGroupNode: true,
    name,
    shared: false,
    order: 0,
    native: new MaterialUniformGroup(),
  };
}

/** Create a shared uniform group for values reused across materials. */
export function sharedUniformGroup(name: string): TslUniformGroup {
  return {
    isUniformGroupNode: true,
    name,
    shared: true,
    order: 0,
    native: new MaterialUniformGroup(),
  };
}

/** Built-in per-frame uniform group handle. */
export const frameGroup: TslUniformGroup =
  /* @__PURE__ */ sharedUniformGroup("frame");
/** Built-in per-render uniform group handle. */
export const renderGroup: TslUniformGroup =
  /* @__PURE__ */ sharedUniformGroup("render");
/** Built-in per-object uniform group handle. */
export const objectGroup: TslUniformGroup =
  /* @__PURE__ */ uniformGroup("object");

/** Ambient occlusion lighting context hook backed by native shaderBuiltinAOContext. */
export function builtinAOContext(ao: TslInput) {
  const readAo = snapshot(ao);
  return {
    getAO(
      builder: ShaderGraphBuilder,
      input: ShaderExpression | null,
      transparent = false,
    ): ShaderExpression | null {
      return shaderBuiltinAOContext(readAo(builder)).getAO(input, transparent);
    },
  };
}

/** Global illumination lighting context hook backed by native shaderBuiltinGIContext. */
export function builtinGIContext(ao: TslInput, indirect: TslInput) {
  const readAo = snapshot(ao);
  const readIndirect = snapshot(indirect);
  return {
    getAO(
      builder: ShaderGraphBuilder,
      input: ShaderExpression | null,
      transparent = false,
    ): ShaderExpression | null {
      return shaderBuiltinGIContext(
        readAo(builder),
        readIndirect(builder),
      ).getAO(input, transparent);
    },
    getGI(
      builder: ShaderGraphBuilder,
      input: ShaderExpression | null,
      transparent = false,
    ): ShaderExpression | null {
      return shaderBuiltinGIContext(
        readAo(builder),
        readIndirect(builder),
      ).getGI(input, transparent);
    },
  };
}

/** Per-light shadow modulation hook backed by native shaderBuiltinShadowContext. */
export function builtinShadowContext(factor: TslInput, light: object) {
  const readFactor = snapshot(factor);
  return {
    getShadow(
      builder: ShaderGraphBuilder,
      input: ShaderExpression,
      source: object,
    ): ShaderExpression {
      return shaderBuiltinShadowContext(readFactor(builder), light).getShadow(
        input,
        source,
      );
    },
  };
}

export type { TslTextureNode };
