import {
  abs,
  cos,
  cross,
  float,
  max,
  mix,
  normalize,
  oneMinus,
  pow2,
  pow4,
  reflect,
  saturate,
  sin,
  sqrt,
  vec3,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

const PI = Math.PI;
const TWO_PI = Math.PI * 2;

/** Default far ray length used for environment reflections. */
export const ENV_RAY_LENGTH = float(1000);

/** Threshold above which a ray hit is treated as reaching the environment map. */
export const ENV_RAY_LENGTH_THRESHOLD = float(999);

/** GGX / GTR2 microfacet normal distribution function. */
export function D_GTR(ndoth: TslInput, alpha: TslInput): TslNode {
  const a2 = pow2(max(float(alpha), 1e-4));
  const denom = pow2(pow2(saturate(ndoth)).mul(a2.sub(1)).add(1)).mul(PI);
  return a2.div(max(denom, 1e-6));
}

/** Schlick Fresnel approximation `f0 + (f90 - f0) * (1 - vdotH)^5`. */
export function F_Schlick(f0: TslNode, f90: TslNode, vdotH: TslInput): TslNode {
  const om = oneMinus(saturate(vdotH));
  const f = pow4(om).mul(om);
  return f0.add(f90.sub(f0).mul(f));
}

/** Smith GGX single-direction masking-shadowing function. */
export function SmithG(ndotv: TslInput, alpha: TslInput): TslNode {
  const n = max(float(ndotv), 1e-4);
  const a2 = pow2(max(float(alpha), 1e-4));
  const denom = n.add(sqrt(a2.add(oneMinus(a2).mul(pow2(n)))));
  return n.mul(2).div(max(denom, 1e-6));
}

/** Joint Smith GGX geometry attenuation term `SmithG(NdotL) * SmithG(NdotV)`. */
export function GeometryTerm(
  ndotl: TslInput,
  ndotv: TslInput,
  alpha: TslInput,
): TslNode {
  return SmithG(ndotl, alpha).mul(SmithG(ndotv, alpha));
}

/** Converts an equirectangular UV coordinate in `[0, 1]^2` to a unit 3D direction. */
export function equirectUvToDir(uvNode: TslNode): TslNode {
  const phi = uvNode.x.sub(0.5).mul(TWO_PI);
  const theta = oneMinus(uvNode.y).mul(PI);
  const sinTheta = sin(theta);
  return normalize(
    vec3(sinTheta.mul(sin(phi)), cos(theta), sinTheta.mul(cos(phi))),
  );
}

/** Evaluates the solid-angle PDF of uniform sampling on an equirectangular map. */
export function equirectDirPdf(dir: TslNode): TslNode {
  const sinTheta = sqrt(max(oneMinus(pow2(dir.y)), 1e-6));
  return float(1).div(sinTheta.mul(2 * PI * PI));
}

/** Computes the Frostbite specular dominant direction blend factor. */
export function getSpecularDominantFactor(
  ndotv: TslInput,
  roughness: TslInput,
): TslNode {
  const smoothness = saturate(oneMinus(roughness));
  const base = oneMinus(smoothness).mul(
    sqrt(oneMinus(smoothness)).add(smoothness),
  );
  return saturate(mix(base, float(1), saturate(ndotv).mul(0.25)));
}

/** Importance-samples a GGX reflection direction around `normal` and `viewDir`. */
export function ggxReflectionSample(
  normal: TslNode,
  viewDir: TslNode,
  roughness: TslInput,
  rand: TslNode,
): TslNode {
  const a = pow2(max(float(roughness), 1e-3));
  const phi = rand.x.mul(TWO_PI);
  const cosTheta = sqrt(
    oneMinus(rand.y).div(float(1).add(pow2(a).sub(1).mul(rand.y))),
  );
  const sinTheta = sqrt(max(oneMinus(pow2(cosTheta)), 0));
  const up = vec3(0, 1, 0);
  const tangent = normalize(cross(up, normal.add(vec3(1e-4, 0, 1e-4))));
  const bitangent = normalize(cross(normal, tangent));
  const halfVec = normalize(
    tangent
      .mul(sinTheta.mul(cos(phi)))
      .add(bitangent.mul(sinTheta.mul(sin(phi))))
      .add(normal.mul(cosTheta)),
  );
  return normalize(reflect(viewDir.negate(), halfVec));
}

/** Power-2 Multiple Importance Sampling (MIS) heuristic weight. */
export function misPowerHeuristic(pdfA: TslInput, pdfB: TslInput): TslNode {
  const a2 = pow2(abs(float(pdfA)));
  const b2 = pow2(abs(float(pdfB)));
  return a2.div(max(a2.add(b2), 1e-6));
}
