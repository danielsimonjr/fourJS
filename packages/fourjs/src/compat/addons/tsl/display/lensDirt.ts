import {
  dot,
  float,
  max,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Configuration options for {@link lensDirt}. */
export interface LensDirtOptions {
  readonly intensity?: TslInput;
  readonly threshold?: TslInput;
}

/**
 * Composites optical lens-dirt scattering weighted by scene or bloom luminance.
 */
export function lensDirt(
  inputColor: TslNode,
  dirtColor: TslNode,
  bloomColor?: TslNode,
  options: LensDirtOptions = {},
): TslNode {
  const source = bloomColor ?? inputColor;
  const intensity = float(options.intensity ?? 1);
  const threshold = float(options.threshold ?? 0);
  const luma = max(
    dot(source.rgb, vec3(0.2126, 0.7152, 0.0722)).sub(threshold),
    0,
  );
  const contrib = dirtColor.rgb.mul(source.rgb).mul(luma).mul(intensity);
  return vec4(inputColor.rgb.add(contrib), inputColor.a);
}
