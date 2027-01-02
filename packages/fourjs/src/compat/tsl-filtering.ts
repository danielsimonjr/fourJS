import {
  shaderTextureBicubic,
  shaderTextureBicubicLevel,
  shaderNormalFromDepth,
  shaderBumpMap,
} from "@fourjs/materials";
import type { DepthRange } from "@fourjs/math";
import {
  normalView,
  positionView,
  TBNViewMatrix,
  normalLocal,
} from "./tsl-attributes.js";
import { positionLocal } from "./tsl-uv.js";
import { node, snapshot, type TslInput } from "./tsl-core.js";
import { filteredSource } from "./tsl-textures.js";

type Sampled = Parameters<typeof filteredSource>[0];

function cubic(sample: typeof shaderTextureBicubicLevel) {
  return (input: Sampled, strength: TslInput = 0) => {
    const map = filteredSource(input),
      value = snapshot(strength);
    return node((b) => sample(b, map.name(b), value(b), map.uv(b)));
  };
}
/** Bicubic reconstruction on a linearly filtered image with a normalized blur amount. */
export const textureBicubic = /* @__PURE__ */ cubic(shaderTextureBicubic);
/** Bicubic reconstruction at an explicit fractional mip level. */
export const textureBicubicLevel = /* @__PURE__ */ cubic(
  shaderTextureBicubicLevel,
);

/** Blend three planar projections according to the absolute surface normal. Missing maps reuse the X projection's image. */
export function triplanarTextures(
  x: Sampled,
  y?: Sampled | null,
  z?: Sampled | null,
  scale: TslInput = 1,
  position: TslInput = positionLocal,
  normal: TslInput = normalLocal,
) {
  const a = filteredSource(x),
    c = y == null ? undefined : filteredSource(y),
    d = z == null ? undefined : filteredSource(z);
  const factor = snapshot(scale),
    point = snapshot(position),
    axis = snapshot(normal);
  return node((b) =>
    b.triplanarTexture(a.name(b), {
      ySampler: c?.name(b),
      zSampler: d?.name(b),
      scale: factor(b),
      position: point(b),
      normal: axis(b),
    }),
  );
}
/** Project a shared image onto the three principal planes. */
export function triplanarTexture(
  image: Sampled,
  scale: TslInput = 1,
  position?: TslInput,
  normal?: TslInput,
) {
  return triplanarTextures(image, null, null, scale, position, normal);
}
/** Decode an RGB tangent-space normal using the authored or derivative tangent frame. */
export function normalMap(input: TslInput, scale?: TslInput | null) {
  const sample = snapshot(input),
    strength = scale == null ? undefined : snapshot(scale);
  return node((b) => {
    const color = sample(b);
    if (b.typeOf(color) !== "vec3" && b.typeOf(color) !== "vec4")
      throw new TypeError("Expected an RGB normal sample.");
    const local = color.swizzle("xyz").multiply(2).subtract(1);
    const scaled = strength
      ? b.vec3(local.swizzle("xy").multiply(strength(b)), local.swizzle("z"))
      : local;
    return TBNViewMatrix.build(b).multiply(scaled).normalize();
  });
}
/** Perturb the view normal from red-channel height differences at adjacent fragments. */
export function bumpMap(input: Sampled, scale: TslInput = 1) {
  const map = filteredSource(input),
    strength = snapshot(scale);
  return node((b) => {
    const name = map.name(b),
      level = map.level?.(b);
    return shaderBumpMap(
      b,
      (uv) => {
        const color = b.sampler(name, uv);
        return (level ? color.level(level) : color).swizzle("x");
      },
      {
        uv: map.uv(b),
        scale: strength(b),
        normalView: normalView.build(b),
        positionView: positionView.build(b),
      },
    );
  });
}
/** Reconstruct a view-space normal using depth neighbors and top-left screen coordinates. */
export function getNormalFromDepth(
  uv: TslInput,
  depth: Sampled,
  inverseProjection: TslInput,
  range: DepthRange = "negative-one-to-one",
) {
  const coords = snapshot(uv),
    matrix = snapshot(inverseProjection),
    map = filteredSource(depth);
  return node((b) =>
    shaderNormalFromDepth(b, coords(b), map.name(b), matrix(b), range),
  );
}
