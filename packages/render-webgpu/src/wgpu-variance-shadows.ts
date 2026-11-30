import { installVarianceShadowWgsl } from "./wgpu-shadow.js";

const moments = `fn filteredShadowVisibility(uv: vec2<f32>, stepSize: vec2<f32>, lo: vec2<f32>, hi: vec2<f32>, receiver: f32) -> f32 {
  let radius = i32(lights.shadowParams.w);
  let dimensions = vec2<i32>(textureDimensions(shadowMap));
  var moments = vec2<f32>(0.0);
  for (var y = -radius; y <= radius; y++) {
    for (var x = -radius; x <= radius; x++) {
      let weight = f32((radius + 1 - abs(x)) * (radius + 1 - abs(y)));
      let tap = clamp(uv + vec2<f32>(f32(x), f32(y)) * stepSize, lo, hi);
      let coordinate = clamp(vec2<i32>(tap * vec2<f32>(dimensions)), vec2<i32>(0), dimensions - vec2<i32>(1));
      let depth = textureLoad(shadowMap, coordinate, 0);
      moments += weight * vec2<f32>(depth, depth * depth);
    }
  }
  let axisWeight = f32((radius + 1) * (radius + 1));
  moments /= axisWeight * axisWeight;
  if (receiver <= moments.x) { return 1.0; }
  let variance = max(moments.y - moments.x * moments.x, lights.atlasRange[0].z);
  let delta = receiver - moments.x;
  let bound = variance / (variance + delta * delta);
  let bleed = lights.atlasRange[0].w;
  return clamp((bound - bleed) / (1.0 - bleed), 0.0, 1.0);
}`;

/** Enables scene-selectable variance shadow maps on subsequently initialized WebGPU renderers. */
export function registerWebgpuVarianceShadows(): void {
  installVarianceShadowWgsl(
    (source) =>
      moments +
      "\n" +
      source
        .replace(
          "let receiver = c.z - lights.shadowParams.x;",
          (match) =>
            match +
            `
  if (lights.shadowParams.w > 0.0) { return filteredShadowVisibility(c.xy, vec2<f32>(lights.shadowParams.z), vec2<f32>(0.0), vec2<f32>(1.0), receiver); }`,
        )
        .replace(
          "let base = origin + uv / grid;",
          (match) =>
            match +
            `
  if (lights.shadowParams.w > 0.0) { return filteredShadowVisibility(base, texel, lo, hi, receiver); }`,
        ),
  );
}
