import {
  clamp,
  float,
  length,
  mix,
  oneMinus,
  pow,
  saturate,
  sin,
  step,
  vec2,
  vec3,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Applies radial barrel distortion to normalized `[0, 1]` screen UVs. */
export function barrelUV(uvNode: TslNode, curvature: TslInput = 0.15): TslNode {
  const centered = uvNode.sub(vec2(0.5, 0.5)).mul(2);
  const r2 = centered.dot(centered);
  const warped = centered.mul(float(1).add(r2.mul(float(curvature))));
  return warped.mul(0.5).add(vec2(0.5, 0.5));
}

/** Returns `1` inside `[0, 1] x [0, 1]` and `0` outside for barrel-warped UVs. */
export function barrelMask(uvNode: TslNode): TslNode {
  const inX = step(0, uvNode.x).mul(step(uvNode.x, 1));
  const inY = step(0, uvNode.y).mul(step(uvNode.y, 1));
  return inX.mul(inY);
}

/** Computes a sinusoidal CRT horizontal scanline brightness multiplier. */
export function scanlines(
  uvNode: TslNode,
  count: TslInput = 240,
  intensity: TslInput = 0.15,
): TslNode {
  const wave = sin(uvNode.y.mul(float(count)).mul(Math.PI * 2))
    .mul(0.5)
    .add(0.5);
  return oneMinus(saturate(float(intensity)).mul(oneMinus(wave)));
}

/** Computes a radial CRT corner vignette attenuation factor in `[0, 1]`. */
export function vignette(
  uvNode: TslNode,
  strength: TslInput = 0.5,
  power: TslInput = 2,
): TslNode {
  const dist = length(uvNode.sub(vec2(0.5, 0.5))).mul(Math.SQRT2);
  const falloff = pow(clamp(dist, 0, 1), float(power));
  return saturate(oneMinus(falloff.mul(float(strength))));
}

/** Blends subtle phosphor cross-channel bleeding into an RGB or RGBA TSL color. */
export function colorBleeding(color: TslNode, bleed: TslInput = 0.1): TslNode {
  const amount = saturate(float(bleed));
  const rgb = color.rgb;
  const shifted = vec3(
    mix(rgb.r, rgb.g, amount.mul(0.5)),
    mix(rgb.g, rgb.r.add(rgb.b).mul(0.5), amount.mul(0.35)),
    mix(rgb.b, rgb.g, amount.mul(0.5)),
  );
  return vec4(shifted, 1);
}
