import { forwardClipZ } from "./camera-depth.js";
import { MAP_BINDING_WGSL } from "./wgpu-bindings.js";
import {
  COLOR_BUFFER_LAYOUT,
  POSITION_BUFFER_LAYOUT,
  UV_BUFFER_LAYOUT,
  FRAGMENT_ENTRY_POINT,
  VERTEX_ENTRY_POINT,
} from "./wgpu-unlit.js";

/** Masked shadow and picking passes use the same sampling and coverage rule. */
export function cutoutVertexLayouts(map: boolean, vertexColors: boolean) {
  const buffers = [POSITION_BUFFER_LAYOUT];
  if (map) buffers.push(UV_BUFFER_LAYOUT);
  if (vertexColors) buffers.push(COLOR_BUFFER_LAYOUT);
  return buffers;
}

/** Builds the silhouette shader for the alpha sources present on this geometry. */
export function cutoutShaderSource(
  map: boolean,
  vertexColors: boolean,
  skin?: { declarations: string; inputs: string },
): string {
  const position = skin
    ? "(skinMatrix(joints, weights) * vec4<f32>(position, 1.0))"
    : "vec4<f32>(position, 1.0)";
  return `struct CutoutDraw {
  viewProjection : mat4x4<f32>,
  model : mat4x4<f32>,
  outputColor : vec4<f32>,
  mask : vec4<f32>,
  uvRows : array<vec4<f32>, 2>,
}
@group(0) @binding(0) var<uniform> draw : CutoutDraw;
${map ? MAP_BINDING_WGSL : ""}
${skin?.declarations ?? ""}
struct CutoutVertex {
  @builtin(position) position : vec4<f32>,
  ${map ? "@location(0) uv : vec2<f32>," : ""}
  ${vertexColors ? "@location(1) alpha : f32," : ""}
}
@vertex fn ${VERTEX_ENTRY_POINT}(@location(0) position : vec3<f32>, ${map ? "@location(2) uv : vec2<f32>," : ""} ${vertexColors ? "@location(1) color : vec4<f32>," : ""}${skin?.inputs ?? ""}) -> CutoutVertex {
  let clip = draw.viewProjection * (draw.model * ${position});
${
  map
    ? `  let point = vec3<f32>(uv, 1.0);
  let transformed = uv + vec2<f32>(dot(draw.uvRows[0].xyz, point), dot(draw.uvRows[1].xyz, point));`
    : ""
}
  return CutoutVertex(vec4<f32>(clip.xy, ${forwardClipZ}, clip.w)${map ? ", transformed" : ""}${vertexColors ? ", color.a" : ""});
}
@fragment fn ${FRAGMENT_ENTRY_POINT}(input : CutoutVertex) -> @location(0) vec4<f32> {
  if (draw.mask.x${map ? " * textureSample(mapTexture, mapSampler, input.uv).a" : ""}${vertexColors ? " * input.alpha" : ""} < draw.mask.y) { discard; }
  return draw.outputColor;
}`;
}

/** Writes base-map UV rows for shadow and picking draws, including identity resets. */
export function writeCutoutUvRows(
  staging: Float32Array,
  offset: number,
  rows?: Float32Array | null,
): void {
  for (let i = 0; i < 8; i++) staging[offset + i] = rows?.[i] ?? 0;
}
