import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** r187's `EPSILON`, the floor `V_GGX_SmithCorrelated` puts under its divisor. */
const BSDF_EPSILON = 1e-6;

/** The minimum perceptual roughness r187 gives a punctual-light highlight. */
const BSDF_MIN_ROUGHNESS = 0.045;

/** `1/π`, the Lambert normalization. */
const RECIPROCAL_PI = 1 / Math.PI;

/** `BRDF_Lambert` — r187's diffuse BRDF, `diffuseColor / π`, from its input object. */
export function shaderBrdfLambert(
  b: ShaderGraphBuilder,
  inputs: { readonly diffuseColor: ShaderOperand },
): ShaderExpression {
  return b.expression(inputs.diffuseColor).multiply(RECIPROCAL_PI);
}

/** `D_GGX` — Trowbridge-Reitz microfacet distribution for `alpha = roughness²`. */
export function shaderDGGX(
  b: ShaderGraphBuilder,
  inputs: { readonly alpha: ShaderOperand; readonly dotNH: ShaderOperand },
): ShaderExpression {
  const alpha = b.expression(inputs.alpha),
    dotNH = b.expression(inputs.dotNH);
  const a2 = alpha.multiply(alpha);
  // `1 - dotNH² (1 - alpha²)`, r187's `dotNH.pow2().mul(a2.oneMinus()).oneMinus()`.
  const denominator = dotNH.multiply(dotNH).multiply(a2.oneMinus()).oneMinus();
  return a2.divide(denominator.multiply(denominator)).multiply(RECIPROCAL_PI);
}

/**
 * `F_Schlick` — Epic's `exp2` Fresnel fit, `f0 (1 - F) + f90 F` with
 * `F = exp2(dotVH (-5.55473 dotVH - 6.98316))`.
 *
 * Deliberately **not** `pow(1 - dotVH, 5)`: the two disagree by more than a
 * thousandth near `dotVH = 0.5`, and r187 uses this one.
 */
export function shaderFSchlick(
  b: ShaderGraphBuilder,
  inputs: {
    readonly f0: ShaderOperand;
    readonly f90: ShaderOperand;
    readonly dotVH: ShaderOperand;
  },
): ShaderExpression {
  const f0 = b.expression(inputs.f0),
    f90 = b.expression(inputs.f90),
    dotVH = b.expression(inputs.dotVH);
  const fresnel = b.unary(
    "exp2",
    dotVH.multiply(-5.55473).subtract(6.98316).multiply(dotVH),
  );
  return f0.multiply(fresnel.oneMinus()).add(f90.multiply(fresnel));
}

/** `Schlick_to_F0` — inverts Schlick's Fresnel, clamping `x⁵` just below one. */
export function shaderSchlickToF0(
  b: ShaderGraphBuilder,
  inputs: {
    readonly f: ShaderOperand;
    readonly f90: ShaderOperand;
    readonly dotVH: ShaderOperand;
  },
): ShaderExpression {
  const f = b.expression(inputs.f),
    dotVH = b.expression(inputs.dotVH);
  const x = dotVH.oneMinus().saturate();
  const x2 = x.multiply(x);
  const x5 = x.multiply(x2).multiply(x2).clamp(0, 0.9999);
  return f
    .subtract(b.expression(inputs.f90).multiply(x5))
    .divide(x5.oneMinus());
}

/**
 * `V_GGX_SmithCorrelated` — height-correlated Smith visibility,
 * `0.5 / max(gv + gl, EPSILON)`.
 */
export function shaderVGGXSmithCorrelated(
  b: ShaderGraphBuilder,
  inputs: {
    readonly alpha: ShaderOperand;
    readonly dotNL: ShaderOperand;
    readonly dotNV: ShaderOperand;
  },
): ShaderExpression {
  const alpha = b.expression(inputs.alpha),
    dotNL = b.expression(inputs.dotNL),
    dotNV = b.expression(inputs.dotNV);
  const a2 = alpha.multiply(alpha);
  const gv = dotNL.multiply(
    b.unary("sqrt", a2.add(a2.oneMinus().multiply(dotNV.multiply(dotNV)))),
  );
  const gl = dotNV.multiply(
    b.unary("sqrt", a2.add(a2.oneMinus().multiply(dotNL.multiply(dotNL)))),
  );
  return b.constant(0.5).divide(gv.add(gl).max(BSDF_EPSILON));
}

/** `D_GGX_Anisotropic` — Filament's anisotropic Trowbridge-Reitz distribution. */
export function shaderDGGXAnisotropic(
  b: ShaderGraphBuilder,
  inputs: {
    readonly alphaT: ShaderOperand;
    readonly alphaB: ShaderOperand;
    readonly dotNH: ShaderOperand;
    readonly dotTH: ShaderOperand;
    readonly dotBH: ShaderOperand;
  },
): ShaderExpression {
  const alphaT = b.expression(inputs.alphaT),
    alphaB = b.expression(inputs.alphaB);
  const a2 = alphaT.multiply(alphaB);
  const v = b.vec3(
    alphaB.multiply(inputs.dotTH),
    alphaT.multiply(inputs.dotBH),
    a2.multiply(inputs.dotNH),
  );
  const w2 = a2.divide(v.dot(v));
  return w2.multiply(w2).multiply(a2).multiply(RECIPROCAL_PI);
}

/** `V_GGX_SmithCorrelated_Anisotropic` — Smith visibility with two roughnesses. */
export function shaderVGGXSmithCorrelatedAnisotropic(
  b: ShaderGraphBuilder,
  inputs: {
    readonly alphaT: ShaderOperand;
    readonly alphaB: ShaderOperand;
    readonly dotTV: ShaderOperand;
    readonly dotBV: ShaderOperand;
    readonly dotTL: ShaderOperand;
    readonly dotBL: ShaderOperand;
    readonly dotNV: ShaderOperand;
    readonly dotNL: ShaderOperand;
  },
): ShaderExpression {
  const alphaT = b.expression(inputs.alphaT),
    alphaB = b.expression(inputs.alphaB);
  const gv = b
    .expression(inputs.dotNL)
    .multiply(
      b
        .vec3(
          alphaT.multiply(inputs.dotTV),
          alphaB.multiply(inputs.dotBV),
          inputs.dotNV,
        )
        .length(),
    );
  const gl = b
    .expression(inputs.dotNV)
    .multiply(
      b
        .vec3(
          alphaT.multiply(inputs.dotTL),
          alphaB.multiply(inputs.dotBL),
          inputs.dotNL,
        )
        .length(),
    );
  return b.constant(0.5).divide(gv.add(gl).max(BSDF_EPSILON));
}

/** Inputs for {@link shaderBrdfGgx}: the specular lobe r187's lighting model adds per light. */
export interface ShaderBrdfGgxInputs {
  readonly lightDirection: ShaderOperand;
  readonly f0: ShaderOperand;
  readonly f90: ShaderOperand;
  readonly roughness: ShaderOperand;
  /** Shading normal in view space; r187 defaults to `normalView`. */
  readonly normalView: ShaderOperand;
  /** View direction; r187 defaults to `positionViewDirection`. */
  readonly viewDirection: ShaderOperand;
  /**
   * Selects r187's `USE_ANISOTROPY` branch. `alphaT` is clamped up to `alpha`
   * by the helper, exactly as r187 does.
   */
  readonly anisotropy?: {
    readonly tangent: ShaderOperand;
    readonly bitangent: ShaderOperand;
    readonly alphaT: ShaderOperand;
  };
}

/**
 * `BRDF_GGX` — Schlick Fresnel times correlated Smith visibility times the GGX
 * distribution, with the punctual-light roughness floor built in
 * (`alpha = max(roughness, 0.045)²`).
 */
export function shaderBrdfGgx(
  b: ShaderGraphBuilder,
  inputs: ShaderBrdfGgxInputs,
): ShaderExpression {
  const lightDirection = b.expression(inputs.lightDirection);
  const normalView = b.expression(inputs.normalView);
  const viewDirection = b.expression(inputs.viewDirection);

  const floored = b.expression(inputs.roughness).max(BSDF_MIN_ROUGHNESS);
  const alpha = floored.multiply(floored);
  const halfDir = lightDirection.add(viewDirection).normalize();
  const dotNL = normalView.dot(lightDirection).saturate();
  const dotNV = normalView.dot(viewDirection).saturate();
  const dotNH = normalView.dot(halfDir).saturate();
  const dotVH = viewDirection.dot(halfDir).saturate();

  const fresnel = shaderFSchlick(b, {
    f0: inputs.f0,
    f90: inputs.f90,
    dotVH,
  });

  const anisotropy = inputs.anisotropy;
  if (anisotropy === undefined)
    return fresnel
      .multiply(shaderVGGXSmithCorrelated(b, { alpha, dotNL, dotNV }))
      .multiply(shaderDGGX(b, { alpha, dotNH }));

  const tangent = b.expression(anisotropy.tangent),
    bitangent = b.expression(anisotropy.bitangent);
  const alphaT = b.expression(anisotropy.alphaT).max(alpha);
  return fresnel
    .multiply(
      shaderVGGXSmithCorrelatedAnisotropic(b, {
        alphaT,
        alphaB: alpha,
        dotTV: tangent.dot(viewDirection),
        dotBV: bitangent.dot(viewDirection),
        dotTL: tangent.dot(lightDirection),
        dotBL: bitangent.dot(lightDirection),
        dotNV,
        dotNL,
      }),
    )
    .multiply(
      shaderDGGXAnisotropic(b, {
        alphaT,
        alphaB: alpha,
        dotNH,
        dotTH: tangent.dot(halfDir),
        dotBH: bitangent.dot(halfDir),
      }),
    );
}

/**
 * `BRDF_Sheen` — `sheen · D_Charlie · V_Neubelt`, with both factors inline.
 *
 * r187's helper reads the `sheen`/`sheenRoughness` property nodes and the
 * material's `normalView`/`positionViewDirection`; this port takes the same
 * values as explicit operands so a graph can bind them.
 */
export function shaderBrdfSheen(
  b: ShaderGraphBuilder,
  inputs: {
    readonly lightDirection: ShaderOperand;
    readonly normalView: ShaderOperand;
    readonly viewDirection: ShaderOperand;
    readonly sheen: ShaderOperand;
    readonly sheenRoughness: ShaderOperand;
  },
): ShaderExpression {
  const lightDirection = b.expression(inputs.lightDirection);
  const normalView = b.expression(inputs.normalView);
  const viewDirection = b.expression(inputs.viewDirection);
  const halfDir = lightDirection.add(viewDirection).normalize();
  const dotNL = normalView.dot(lightDirection).saturate();
  const dotNV = normalView.dot(viewDirection).saturate();
  const dotNH = normalView.dot(halfDir).saturate();

  // `D_Charlie`: Estevez and Kulla 2017, with r187's fp16-safe `sin²h` floor.
  const alpha = b
    .expression(inputs.sheenRoughness)
    .multiply(inputs.sheenRoughness);
  const invAlpha = b.constant(1).divide(alpha);
  const sin2h = dotNH.multiply(dotNH).oneMinus().max(0.0078125);
  const charlie = b
    .constant(2)
    .add(invAlpha)
    .multiply(sin2h.pow(invAlpha.multiply(0.5)))
    .divide(2 * Math.PI);

  // `V_Neubelt`: Neubelt and Pettineo 2013, clamped to one.
  const neubelt = b
    .constant(1)
    .divide(
      b.constant(4).multiply(dotNL.add(dotNV).subtract(dotNL.multiply(dotNV))),
    )
    .saturate();

  return b.expression(inputs.sheen).multiply(charlie).multiply(neubelt);
}

/**
 * `DFGLUT` — samples r187's 16×16 RG16F DFG table at `uv = (roughness, dotNV)`
 * and returns scale and bias as a `vec2`.
 *
 * Bind the table through the material's texture slots; `ggxDfgLutBytes()` in
 * `@fourjs/render` is the same data r187 ships.
 */
export function shaderDFGLUT(
  b: ShaderGraphBuilder,
  inputs: {
    readonly roughness: ShaderOperand;
    readonly dotNV: ShaderOperand;
    readonly sampler?: string;
  },
): ShaderExpression {
  return b
    .sampler(inputs.sampler ?? "dfgLut", b.vec2(inputs.roughness, inputs.dotNV))
    .swizzle("xy");
}

/**
 * `getGeometryRoughness` — `max(|dFdx(n)|, |dFdy(n)|)` of the geometric normal,
 * reduced to its largest component. r187 returns `0` for geometry with no
 * `normal` attribute; pass `hasNormals: false` for that case.
 */
export function shaderGetGeometryRoughness(
  b: ShaderGraphBuilder,
  inputs: {
    readonly normalViewGeometry: ShaderOperand;
    readonly hasNormals?: boolean;
  },
): ShaderExpression {
  if (inputs.hasNormals === false) return b.constant(0);
  const normal = b.expression(inputs.normalViewGeometry);
  const dxy = normal.dFdx().abs().max(normal.dFdy().abs());
  return dxy.swizzle("x").max(dxy.swizzle("y")).max(dxy.swizzle("z"));
}

/**
 * `getRoughness` — `min(max(roughness, 0.045) + getGeometryRoughness(), 1)`, the
 * roughness a prefiltered environment sample should use.
 */
export function shaderGetRoughness(
  b: ShaderGraphBuilder,
  inputs: {
    readonly roughness: ShaderOperand;
    readonly normalViewGeometry: ShaderOperand;
    readonly hasNormals?: boolean;
  },
): ShaderExpression {
  return b
    .expression(inputs.roughness)
    .max(BSDF_MIN_ROUGHNESS)
    .add(
      shaderGetGeometryRoughness(b, {
        normalViewGeometry: inputs.normalViewGeometry,
        hasNormals: inputs.hasNormals,
      }),
    )
    .min(1);
}
