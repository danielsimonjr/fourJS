import { MAP_BINDING_WGSL } from "./wgpu-bindings.js";
import { FRAGMENT_ENTRY_POINT, VERTEX_ENTRY_POINT } from "./wgpu-unlit.js";

/** Masked shadow and picking passes use the same sampling and coverage rule. */
export const CUTOUT_SHADER_SOURCE = `struct CutoutDraw {
  viewProjection : mat4x4<f32>,
  model : mat4x4<f32>,
  outputColor : vec4<f32>,
  mask : vec4<f32>,
  uvRows : array<vec4<f32>, 2>,
}
@group(0) @binding(0) var<uniform> draw : CutoutDraw;
${MAP_BINDING_WGSL}
struct CutoutVertex {
  @builtin(position) position : vec4<f32>,
  @location(0) uv : vec2<f32>,
}
@vertex fn ${VERTEX_ENTRY_POINT}(@location(0) position : vec3<f32>, @location(2) uv : vec2<f32>) -> CutoutVertex {
  let clip = draw.viewProjection * (draw.model * vec4<f32>(position, 1.0));
  let point = vec3<f32>(uv, 1.0);
  let transformed = uv + vec2<f32>(dot(draw.uvRows[0].xyz, point), dot(draw.uvRows[1].xyz, point));
  return CutoutVertex(vec4<f32>(clip.xy, (clip.z + clip.w) * 0.5, clip.w), transformed);
}
@fragment fn ${FRAGMENT_ENTRY_POINT}(input : CutoutVertex) -> @location(0) vec4<f32> {
  if (textureSample(mapTexture, mapSampler, input.uv).a * draw.mask.x < draw.mask.y) { discard; }
  return draw.outputColor;
}`;

/** Writes base-map UV rows for shadow and picking draws, including identity resets. */
export function writeCutoutUvRows(
  staging: Float32Array,
  offset: number,
  rows?: Float32Array | null,
): void {
  for (let i = 0; i < 8; i++) staging[offset + i] = rows?.[i] ?? 0;
}
