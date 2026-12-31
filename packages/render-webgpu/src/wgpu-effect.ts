/**
 * §70's full-screen effects in hand-written WGSL — the blit, the colour grade,
 * and §60a's output transform (WP-R1.6; the WGSL port of `gl-effect.ts`).
 *
 * `@fourjs/render`'s `effect-pass.ts` owns the *policy* — which of §70's ten
 * effects this tier ships and what each staged one waits on — and this module
 * owns the WGSL. What the port keeps: the full-screen triangle generated from
 * the vertex index with no vertex buffer at all, the exact grading arithmetic
 * (exposure, contrast about a linear 0.5 pivot, saturation toward the Rec. 709
 * linear luma), the exact IEC 61966-2-1 encode with its odd extension below
 * zero, and alpha carried through both untouched. What it does not keep is the
 * one-program-two-switches shape, and the inversion is the R-19 argument this
 * backend has now applied three times: GL made `useGrade`/`useEncode` uniforms
 * because variants meant more programs compiled at init; here the pipeline
 * cache is lazy, so each effect kind is its **own module**, compiled only when
 * a frame first draws it, with no per-fragment branch — and the copy's
 * bit-exactness is a property of its module (one sample, one return) rather
 * than of a mirror having stayed at `false`.
 *
 * ## The (kind × format) pipeline space
 *
 * A `GPURenderPipeline` bakes in its colour format, and an effect can draw
 * into the swap chain (`bgra8unorm` on most hosts) or into a render target
 * (`rgba8unorm` — `wgpu-render-target.ts`). Effect pipelines therefore live in
 * the same lazy cache as every other family (`wgpu-pipeline-cache.ts`), keyed
 * by kind and format through the descriptor's conditional `|e:` suffix — a
 * chain that only ever grades on screen compiles one module and one pipeline.
 *
 * ## Bindings
 *
 * The source is sampled through **the texture cache's group layout at group
 * 0** — the same object every `map` pipeline compiles against, exactly as the
 * mip blit reuses it, because an effect binds precisely a texture and a
 * sampler and a bind group carries no index. The grade's coefficients ride a
 * 16-byte uniform block at group 1 ({@link createEffectBindGroupLayout}),
 * which only the grade variant declares — a copy or an output transform keeps
 * the one-group layout and uploads nothing, which is what keeps §70's blit
 * free of uniform traffic here just as GL's mirror discipline kept it there.
 *
 * ## Orientation
 *
 * The vertex stage derives uv from the clip-space corner with the same
 * `(1 - y) / 2` flip the mip blit uses, so destination pixel (x, y) samples
 * source texel (x, y) exactly — a copy is a per-pixel identity, never a
 * mirror, whatever §7a orientation the surfaces carry.
 */

import {
  filmicToneShader,
  intersectScissor,
  type ScissorRect,
  type EffectDestinationRect,
} from "@fourjs/render";
import {
  GPU_SHADER_STAGE,
  type GpuBindGroupLayout,
  type GpuDevice,
  type GpuRenderPassEncoder,
} from "./webgpu-device.js";
import { MAP_SAMPLER_BINDING, MAP_TEXTURE_BINDING } from "./wgpu-bindings.js";
import { FRAGMENT_ENTRY_POINT, VERTEX_ENTRY_POINT } from "./wgpu-unlit.js";
import { FXAA_R187_WGSL } from "./fxaa-r187.wgsl.js";

/** Keep a pass's UV rectangle independent from its optional destination clip. */
export function setEffectRegion(
  pass: GpuRenderPassEncoder,
  rect: EffectDestinationRect | undefined,
  clip: ScissorRect | undefined,
  width: number,
  height: number,
): void {
  if (rect) {
    const x = Math.round(rect.x),
      y = Math.round(rect.y),
      w = Math.round(rect.width),
      h = Math.round(rect.height);
    // A WebGPU viewport must fit the attachment. Refuse invalid direct passes
    // without recording a command that would invalidate the entire encoder.
    if (!(
      x >= 0 &&
      y >= 0 &&
      w > 0 &&
      h > 0 &&
      x + w <= width &&
      y + h <= height
    )) {
      pass.setScissorRect(0, 0, 0, 0);
      return;
    }
    pass.setViewport(x, height - y - h, w, h, 0, 1);
  }
  if (clip) {
    const cut = intersectScissor({ x: 0, y: 0, width, height }, clip);
    if (cut.width > 0 && cut.height > 0)
      pass.setScissorRect(
        cut.x,
        height - cut.y - cut.height,
        cut.width,
        cut.height,
      );
    else pass.setScissorRect(0, 0, 0, 0);
  }
}

/**
 * The effect kinds this *fixed-effect family* draws — `ScreenEffect`'s closed
 * union minus `"graph"`, which is RFC 0001's WGSL emitter (WP-R1.9): drawn by
 * the registered node pipeline through its own per-graph modules
 * (`wgpu-node-program.ts`), so it is dispatched before this family and never
 * becomes a fourth member here.
 */
export type WgpuEffectKind =
  "fxaa" | "fxaa-r187" | "copy" | "grade" | "output-transform" | "tone-map";

/** Vertices of the effect's full-screen triangle — the clear draw's idiom. */
export const EFFECT_PASS_VERTEX_COUNT = 3;

/** Byte offset of the grade coefficients inside the effect uniform block. */
export const EFFECT_GRADE_OFFSET = 0;

/**
 * Size of the effect uniform block: one `vec4<f32>` — exposure, contrast,
 * saturation, and a padding lane written as zero (`wgpu-lights.ts`'s
 * all-`vec4` rule: no member whose alignment the CPU packer must guess).
 */
export const EFFECT_UNIFORM_BYTES = 16;

/** The bind-group index the grade's uniform block occupies. */
export const EFFECT_BIND_GROUP_INDEX = 1;

/**
 * The WGSL declaration of the grade's uniform block, spliced into the grade
 * module — beside {@link createEffectBindGroupLayout} for `DRAW_UNIFORM_WGSL`'s
 * reason: the layout the pipeline declares and the block the shader reads are
 * two definitions in one file, so they cannot drift.
 */
export const EFFECT_UNIFORM_WGSL = `struct EffectUniforms {
  grade : vec4<f32>,
};

@group(${String(EFFECT_BIND_GROUP_INDEX)}) @binding(0) var<uniform> effect : EffectUniforms;`;

/**
 * The grade uniform block's bind-group layout: group 1, binding 0, sixteen
 * bytes, fragment-only — the coefficients are fragment arithmetic and the
 * vertex stage has no use for a reserved slot. No dynamic offset: one effect
 * draw per `renderEffect` call binds one block.
 */
export function createEffectBindGroupLayout(
  device: GpuDevice,
): GpuBindGroupLayout {
  return device.createBindGroupLayout({
    label: "fourJS:effect-uniforms",
    entries: [
      {
        binding: 0,
        visibility: GPU_SHADER_STAGE.FRAGMENT,
        buffer: { type: "uniform", minBindingSize: EFFECT_UNIFORM_BYTES },
      },
    ],
  });
}

/**
 * The shared half of every effect module: the source bindings at group 0 (the
 * texture cache's layout — module header) and the full-screen-triangle vertex
 * stage with its identity-preserving uv derivation.
 */
const EFFECT_COMMON_WGSL = `@group(0) @binding(${String(MAP_TEXTURE_BINDING)}) var sourceTexture : texture_2d<f32>;
@group(0) @binding(${String(MAP_SAMPLER_BINDING)}) var sourceSampler : sampler;

struct EffectOutput {
  @builtin(position) position : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@vertex
fn ${VERTEX_ENTRY_POINT}(@builtin(vertex_index) index : u32) -> EffectOutput {
  let corner = i32(index);
  let x = f32(corner / 2) * 4.0 - 1.0;
  let y = f32(corner & 1) * 4.0 - 1.0;
  var output : EffectOutput;
  output.position = vec4<f32>(x, y, 0.0, 1.0);
  output.uv = vec2<f32>((x + 1.0) * 0.5, (1.0 - y) * 0.5);
  return output;
}`;

/**
 * The WGSL module for one effect kind — a pure function of the kind, so two
 * calls produce byte-identical source and the pipeline cache can key on the
 * descriptor (§33's rule, as every generated module in this package states it).
 *
 * - **`"copy"`** assigns the sampled texel to the output with no arithmetic
 *   between — the bit-exact blit `CopyEffect` promises, by construction.
 * - **`"grade"`** runs `ColorGradeEffect`'s three operations in its documented
 *   order on straight linear-light RGB, alpha untouched, nothing clamped (the
 *   `rgba8` destination saturates on write; a future float target must not be
 *   silently clamped into agreeing with it).
 * - **`"output-transform"`** encodes linear-light RGB as sRGB — the piecewise
 *   IEC 61966-2-1 curve `@fourjs/math`'s `linearToSrgb` computes on the CPU,
 *   odd-extended below zero by taking the magnitude and restoring the sign so
 *   a negative texel never reaches `pow` (undefined for a negative base).
 *   Alpha is a coverage fraction, not a light quantity, and is not encoded.
 */
export function effectShaderSource(kind: WgpuEffectKind): string {
  if (kind === "fxaa-r187") {
    return `${EFFECT_COMMON_WGSL}
${FXAA_R187_WGSL}
@fragment
fn ${FRAGMENT_ENTRY_POINT}(input: EffectOutput) -> @location(0) vec4<f32> {
  let uv = input.uv;
  let texel = textureSampleLevel(sourceTexture, sourceSampler, uv, 0.0);
  return vec4<f32>(fxaaR187(uv), texel.a);
}`;
  }
  if (kind === "fxaa") {
    return `${EFFECT_COMMON_WGSL}
const LUMA = vec3<f32>(0.2126, 0.7152, 0.0722);
fn sampleColor(uv: vec2<f32>) -> vec3<f32> {
  return textureSampleLevel(sourceTexture, sourceSampler, uv, 0.0).rgb;
}
@fragment
fn ${FRAGMENT_ENTRY_POINT}(input: EffectOutput) -> @location(0) vec4<f32> {
  let uv = input.uv;
  let texel = textureSampleLevel(sourceTexture, sourceSampler, uv, 0.0);
  let center = texel.rgb;
  let pixel = vec2<f32>(1.0) / vec2<f32>(textureDimensions(sourceTexture));
  let nw = dot(sampleColor(uv + pixel * vec2<f32>(-1,-1)), LUMA);
  let ne = dot(sampleColor(uv + pixel * vec2<f32>(1,-1)), LUMA);
  let sw = dot(sampleColor(uv + pixel * vec2<f32>(-1,1)), LUMA);
  let se = dot(sampleColor(uv + pixel * vec2<f32>(1,1)), LUMA);
  let m = dot(center, LUMA);
  let low = min(m, min(min(nw, ne), min(sw, se)));
  let high = max(m, max(max(nw, ne), max(sw, se)));
  if (high - low < max(0.0312, high * 0.125)) { return vec4<f32>(center, texel.a); }
  var dir = vec2<f32>(sw + se - nw - ne, nw + sw - ne - se);
  let reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), vec2<f32>(-8.0), vec2<f32>(8.0)) * pixel;
  let a = 0.5 * (sampleColor(uv - dir / 6.0) + sampleColor(uv + dir / 6.0));
  let b = 0.5 * a + 0.25 * (sampleColor(uv - dir * 0.5) + sampleColor(uv + dir * 0.5));
  let luma = dot(b, LUMA);
  return vec4<f32>(select(b, a, luma < low || luma > high), texel.a);
}`;
  }
  if (kind === "copy") {
    return `${EFFECT_COMMON_WGSL}

@fragment
fn ${FRAGMENT_ENTRY_POINT}(input : EffectOutput) -> @location(0) vec4<f32> {
  return textureSample(sourceTexture, sourceSampler, input.uv);
}
`;
  }
  if (kind === "grade") {
    return `${EFFECT_COMMON_WGSL}

${EFFECT_UNIFORM_WGSL}

const LUMA = vec3<f32>(0.2126, 0.7152, 0.0722);

@fragment
fn ${FRAGMENT_ENTRY_POINT}(input : EffectOutput) -> @location(0) vec4<f32> {
  let texel = textureSample(sourceTexture, sourceSampler, input.uv);
  var color = texel.rgb * effect.grade.x;
  color = (color - 0.5) * effect.grade.y + 0.5;
  color = mix(vec3<f32>(dot(color, LUMA)), color, effect.grade.z);
  return vec4<f32>(color, texel.a);
}
`;
  }
  return `${EFFECT_COMMON_WGSL}

${kind === "tone-map" ? EFFECT_UNIFORM_WGSL + filmicToneShader("wgsl") : ""}
@fragment
fn ${FRAGMENT_ENTRY_POINT}(input : EffectOutput) -> @location(0) vec4<f32> {
  let texel = textureSample(sourceTexture, sourceSampler, input.uv);
  ${
    kind === "tone-map"
      ? `var color = texel.rgb * effect.grade.x;
  if (effect.grade.y > 0.0) {
    let x = max(color, vec3<f32>(0));
    if (effect.grade.y == 1.0) {
      color = x / (1.0 + x);
    } else if (effect.grade.y == 2.0) {
      color = clamp((x * (2.51*x + 0.03)) / (x * (2.43*x + 0.59) + 0.14), vec3<f32>(0), vec3<f32>(1));
    } else if (effect.grade.y >= 5.0) {
      color = filmicTone(color,effect.grade.y);
    } else if (effect.grade.y == 3.0) {
      let f = max(vec3<f32>(0),x-0.004);
      color = pow(f*(6.2*f+0.5)/(f*(6.2*f+1.7)+0.06),vec3<f32>(2.2));
    } else {
      let low = min(x.r,min(x.g,x.b));
      color = x-select(0.04,low-6.25*low*low,low<0.08);
      let peak = max(color.r,max(color.g,color.b));
      if (peak > 0.76) {
        let compressed = 1.0-0.0576/(peak-0.52);
        color = mix(color*(compressed/peak),vec3<f32>(compressed),1.0-1.0/(1.0+0.15*(peak-compressed)));
      }
    }
  }`
      : "let color = texel.rgb;"
  }
  let m = abs(color);
  let high = 1.055 * pow(m, vec3<f32>(1.0 / 2.4)) - 0.055;
  let encoded = sign(color) * mix(high, m * 12.92, step(m, vec3<f32>(0.0031308)));
  return vec4<f32>(encoded, texel.a);
}
`;
}
