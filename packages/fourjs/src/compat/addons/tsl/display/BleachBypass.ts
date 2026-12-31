import {
  dot,
  float,
  mix,
  saturate,
  step,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Applies a bleach-bypass high-contrast desaturated silver-retention grade
 * to an RGBA TSL color expression.
 */
export function bleach(color: TslNode, opacity: TslInput = 1): TslNode {
  const rgb = color.rgb;
  const luma = dot(rgb, vec3(0.25, 0.65, 0.1));
  const lumVec = vec3(luma, luma, luma);
  const blend = saturate(luma.sub(0.45).mul(10));
  const result1 = lumVec.mul(rgb).mul(2);
  const result2 = vec3(1, 1, 1).sub(
    vec3(1, 1, 1)
      .sub(lumVec)
      .mul(vec3(1, 1, 1).sub(rgb))
      .mul(2),
  );
  const bypassed = mix(result1, result2, blend);
  const alphaWeight = saturate(float(opacity)).mul(step(0, float(opacity)));
  return vec4(mix(rgb, bypassed, alphaWeight), color.a);
}
