import {
  float,
  luminance,
  mix,
  saturate,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Blend a high-contrast luminance grade into a color and preserve its alpha. */
export function bleach(color: TslNode, opacity: TslInput = 1): TslNode {
  const rgb = color.rgb;
  const light = luminance(rgb);
  const blend = saturate(light.sub(0.45).mul(10));
  const dark = rgb.mul(light).mul(2);
  const bright = rgb.oneMinus().mul(light.oneMinus()).mul(2).oneMinus();
  const graded = mix(dark, bright, blend);
  return vec4(mix(rgb, graded, color.a.mul(float(opacity))), color.a);
}
