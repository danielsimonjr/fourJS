import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";
import { shaderDFGLUT } from "./shader-bsdf.js";

/** `1/π`, the Lambert normalization r187's EON lobes are divided by. */
const RECIPROCAL_PI = 1 / Math.PI;

/** r187's `EON_EPSILON` — the floor under every EON divisor and the zero-roughness gate. */
const EON_EPSILON = 1e-7;

/** `0.5 - 2/(3π)` from the Portsmouth EON model, the `A` amplitude's slope. */
const FON_A_COEFFICIENT = 0.5 - 2 / (3 * Math.PI);

/** `2/3 - 28/(15π)`, the average-albedo slope of the EON multi-scatter term. */
const FON_AVERAGE_ALBEDO_COEFFICIENT = 2 / 3 - 28 / (15 * Math.PI);

/** The nine real spherical-harmonic basis weights `getShIrradianceAt` applies. */
const SH_BAND_0 = 0.886227;
const SH_BAND_1 = 2 * 0.511664;
const SH_BAND_2 = 2 * 0.429043;
const SH_BAND_8 = 0.429043;

/**
 * r187's `FON_DirectionalAlbedo` — the polynomial fit of the directional
 * albedo of the EON lobe at `mu = dot(N, L)`.
 *
 * Not exported by `three/tsl` (the plan records that `FON_DirectionalAlbedo` is
 * not an export and must not be credited); it is inlined into both credited
 * EON helpers exactly as `BRDF_EON.js` does.
 */
function fonDirectionalAlbedo(
  mu: ShaderExpression,
  roughness: ShaderExpression,
  amplitude: ShaderExpression,
): ShaderExpression {
  const complement = mu.oneMinus();
  const gOverPi = complement.multiply(
    complement
      .multiply(
        complement
          .multiply(complement.multiply(0.0714429953).subtract(0.332181442))
          .add(0.491881867),
      )
      .add(0.0571085289),
  );
  return amplitude.multiply(roughness.multiply(gOverPi).add(1));
}

/** Inputs for {@link shaderBrdfEon}. */
export interface ShaderBrdfEonInputs {
  readonly lightDirection: ShaderOperand;
  readonly diffuseColor: ShaderOperand;
  readonly roughness: ShaderOperand;
  /** Shading normal in view space; r187 defaults to `normalView`. */
  readonly normalView: ShaderOperand;
  /** View direction; r187 defaults to `positionViewDirection`. */
  readonly viewDirection: ShaderOperand;
}

/**
 * `BRDF_EON` — Portsmouth et al. 2025's energy-preserving rough diffuse BRDF:
 * a single-scatter lobe plus the multi-scatter compensation r187's
 * `BSDF/BRDF_EON.js` adds to it.
 *
 * A roughness at or below `1e-7` collapses to `diffuseColor / π`; the helper
 * computes the general path and selects between them, as r187 does. Pass
 * `normalView` and `viewDirection` explicitly — r187's defaults read the
 * material's own view-space nodes, which a hand-built graph does not have.
 */
export function shaderBrdfEon(
  b: ShaderGraphBuilder,
  inputs: ShaderBrdfEonInputs,
): ShaderExpression {
  const lightDirection = b.expression(inputs.lightDirection),
    normalView = b.expression(inputs.normalView),
    viewDirection = b.expression(inputs.viewDirection),
    roughness = b.expression(inputs.roughness);
  // r187 clamps both the albedo and the two cosines into [0, 1].
  const rho = b.expression(inputs.diffuseColor).clamp(0, 1);
  const dotNL = normalView.dot(lightDirection).clamp(0, 1);
  const dotNV = normalView.dot(viewDirection).clamp(0, 1);

  // The grazing-angle term, divided by `max(dotNL, dotNV)` only when it is
  // positive — behind the half-way tilt r187 keeps the raw difference.
  const s = lightDirection.dot(viewDirection).subtract(dotNL.multiply(dotNV));
  const sOverT = s
    .compare(">", 0)
    .choose(s.divide(dotNL.max(dotNV).max(EON_EPSILON)), s);

  const amplitude = roughness.multiply(FON_A_COEFFICIENT).add(1).reciprocal();
  const singleScatter = rho
    .multiply(RECIPROCAL_PI)
    .multiply(amplitude)
    .multiply(roughness.multiply(sOverT).add(1));

  const averageAlbedo = amplitude.multiply(
    roughness.multiply(FON_AVERAGE_ALBEDO_COEFFICIENT).add(1),
  );
  const averageComplement = averageAlbedo.oneMinus();
  const albedoV = fonDirectionalAlbedo(dotNV, roughness, amplitude);
  const albedoL = fonDirectionalAlbedo(dotNL, roughness, amplitude);
  const rhoMultiScatter = rho
    .multiply(rho)
    .multiply(averageAlbedo)
    .divide(rho.multiply(averageComplement).oneMinus().max(EON_EPSILON));
  const multiScatter = rhoMultiScatter
    .multiply(RECIPROCAL_PI)
    .multiply(albedoV.oneMinus().max(EON_EPSILON))
    .multiply(albedoL.oneMinus().max(EON_EPSILON))
    .divide(averageComplement.max(EON_EPSILON));

  return roughness
    .compare("<=", EON_EPSILON)
    .choose(rho.multiply(RECIPROCAL_PI), singleScatter.add(multiScatter));
}

/** Inputs for {@link shaderEonDirectionalAlbedo}. */
export interface ShaderEonDirectionalAlbedoInputs {
  readonly diffuseColor: ShaderOperand;
  readonly roughness: ShaderOperand;
  readonly dotNV: ShaderOperand;
}

/**
 * `EON_DirectionalAlbedo` — the share of incident light the EON lobe reflects
 * toward a viewer at `dotNV`, which is the quantity an environment lookup
 * multiplies.
 *
 * A roughness at or below `1e-7` returns the clamped diffuse colour itself, not
 * `diffuse / π`: this is an albedo, not a BRDF.
 */
export function shaderEonDirectionalAlbedo(
  b: ShaderGraphBuilder,
  inputs: ShaderEonDirectionalAlbedoInputs,
): ShaderExpression {
  const roughness = b.expression(inputs.roughness);
  const rho = b.expression(inputs.diffuseColor).clamp(0, 1);
  const amplitude = roughness.multiply(FON_A_COEFFICIENT).add(1).reciprocal();
  const directionalAlbedo = fonDirectionalAlbedo(
    b.expression(inputs.dotNV).clamp(0, 1),
    roughness,
    amplitude,
  );
  const averageAlbedo = amplitude.multiply(
    roughness.multiply(FON_AVERAGE_ALBEDO_COEFFICIENT).add(1),
  );
  const rhoMultiScatter = rho
    .multiply(rho)
    .multiply(averageAlbedo)
    .divide(rho.multiply(averageAlbedo.oneMinus()).oneMinus().max(EON_EPSILON));
  const eonAlbedo = rho
    .multiply(directionalAlbedo)
    .add(rhoMultiScatter.multiply(directionalAlbedo.oneMinus()));

  return roughness.compare("<=", EON_EPSILON).choose(rho, eonAlbedo);
}

/** Inputs for {@link shaderEnvironmentBrdf}. */
export interface ShaderEnvironmentBrdfInputs {
  /** Cosine between the shading normal and the view direction. */
  readonly dotNV: ShaderOperand;
  /** Fresnel reflectance at normal incidence — `f0`, a colour. */
  readonly specularColor: ShaderOperand;
  /** Fresnel reflectance at grazing incidence — usually one. */
  readonly specularF90: ShaderOperand;
  readonly roughness: ShaderOperand;
  /** Bind a table other than `dfgLut`; see {@link shaderDFGLUT}. */
  readonly sampler?: string;
}

/**
 * `EnvironmentBRDF` — the split-sum scale-and-bias pair from r187's 16×16 RG16F
 * DFG table, combined as `specularColor · x + specularF90 · y`.
 *
 * The table is sampled at `uv = (roughness, dotNV)`, so bind the words
 * `ggxDfgLutBytes()` in `@fourjs/render` supply through the same sampler name
 * {@link shaderDFGLUT} uses.
 */
export function shaderEnvironmentBrdf(
  b: ShaderGraphBuilder,
  inputs: ShaderEnvironmentBrdfInputs,
): ShaderExpression {
  const fab = shaderDFGLUT(b, {
    roughness: inputs.roughness,
    dotNV: inputs.dotNV,
    ...(inputs.sampler === undefined ? {} : { sampler: inputs.sampler }),
  });
  return b
    .expression(inputs.specularColor)
    .multiply(fab.swizzle("x"))
    .add(b.expression(inputs.specularF90).multiply(fab.swizzle("y")));
}

/** Inputs for {@link shaderGetShIrradianceAt}. */
export interface ShaderGetShIrradianceAtInputs {
  /** The unit shading normal, in the space the coefficients were baked in. */
  readonly normal: ShaderOperand;
  /**
   * The nine real SH coefficients in r187's order — `L00`, `L1-1` (`y`),
   * `L10` (`z`), `L11` (`x`), `L2-2` (`xy`), `L2-1` (`yz`), `L20`, `L21`
   * (`xz`), `L22` (`x² - y²`). Element order is the argument, as r187's
   * two-element array call reads it.
   */
  readonly shCoefficients: readonly ShaderOperand[];
}

/**
 * `getShIrradianceAt` — irradiance from nine real spherical-harmonic
 * coefficients at a unit normal, the CPU-side evaluation `LightProbe` uses.
 *
 * r187 takes a two-element array (`[normal, shCoefficients]`); this port takes
 * the same pair as named inputs. Bands 1–3 read `y`, `z`, `x` in that order and
 * band 8 carries no extra factor of two, so swapping the `y` and `x` bands moves
 * the result for a `(0, 1, 0)` normal.
 */
export function shaderGetShIrradianceAt(
  b: ShaderGraphBuilder,
  inputs: ShaderGetShIrradianceAtInputs,
): ShaderExpression {
  const coefficients = inputs.shCoefficients.map((value) =>
    b.expression(value),
  );
  if (coefficients.length !== 9)
    throw new RangeError(
      "getShIrradianceAt takes nine spherical-harmonic coefficients.",
    );
  const normal = b.expression(inputs.normal);
  const x = normal.swizzle("x"),
    y = normal.swizzle("y"),
    z = normal.swizzle("z");

  let result = coefficients[0].multiply(SH_BAND_0);
  result = result.add(coefficients[1].multiply(SH_BAND_1).multiply(y));
  result = result.add(coefficients[2].multiply(SH_BAND_1).multiply(z));
  result = result.add(coefficients[3].multiply(SH_BAND_1).multiply(x));
  result = result.add(
    coefficients[4].multiply(SH_BAND_2).multiply(x).multiply(y),
  );
  result = result.add(
    coefficients[5].multiply(SH_BAND_2).multiply(y).multiply(z),
  );
  result = result.add(
    coefficients[6].multiply(
      z.multiply(z).multiply(0.743125).subtract(0.247708),
    ),
  );
  result = result.add(
    coefficients[7].multiply(SH_BAND_2).multiply(x).multiply(z),
  );
  result = result.add(
    coefficients[8]
      .multiply(SH_BAND_8)
      .multiply(x.multiply(x).subtract(y.multiply(y))),
  );
  return result;
}
