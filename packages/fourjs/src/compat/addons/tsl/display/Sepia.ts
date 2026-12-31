import { dot, saturate, vec3, vec4, type TslNode } from "../../../tsl.js";

/**
 * Applies the r187 3x3 sepia tone color transform to an RGBA TSL color expression.
 */
export function sepia(color: TslNode): TslNode {
  const rgb = color.rgb;
  const r = saturate(dot(rgb, vec3(0.393, 0.769, 0.189)));
  const g = saturate(dot(rgb, vec3(0.349, 0.686, 0.168)));
  const b = saturate(dot(rgb, vec3(0.272, 0.534, 0.131)));
  return vec4(r, g, b, color.a);
}
