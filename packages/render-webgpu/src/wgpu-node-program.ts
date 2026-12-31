import { materialXNoiseSource, materialXNoiseCall } from "@fourjs/render";
import {
  isShaderComparison,
  isShaderIntegerType,
  shaderIntegerLiteral,
  shaderVaryingName,
  shaderPackingExpression,
  resolveNodeEnvironment,
  writeEffectViewport,
} from "@fourjs/render";
import {
  effectColorAttachments,
  effectAttachmentFeedback,
  type EffectRenderPass,
} from "@fourjs/render";
import type { Node as SceneRoot } from "@fourjs/scene";
import { nodeStorage } from "./wgpu-compute-storage.js";
import {
  countDraw,
  resolveShaderVertexColor,
  resolveShaderAttributeReference,
  usesGeometryAttributeRate,
} from "@fourjs/render";
import { ALPHA_HASH_WGSL } from "./alpha-hash.js";
import type { EffectDestinationRect } from "@fourjs/render";
import { renderItemFace } from "@fourjs/render";
import { wgpuPrimitive } from "./wgpu-material-face.js";
import { biasKey, biasState, polygonBias } from "./wgpu-depth-bias.js";
import {
  createTargetPipeline,
  targetColorAttachment,
  targetPipeline,
} from "./wgpu-multisample.js";
import { forwardClipZ, cameraDepthShader } from "./camera-depth.js";
import { submitMeshDraw } from "./wgpu-geometry.js";
import { fogFragmentEntry } from "./wgpu-fog.js";
/**
 * The node-material pipeline for WebGPU (§60, §62; RFC 0001 — WP-R1.9): a
 * WGSL emitter over `@fourjs/materials`' shader-graph IR, and the per-renderer
 * pipeline store — reached only through
 * {@link registerWebgpuNodeMaterialPipeline}. The twin of
 * `@fourjs/render-webgl`'s `gl-node-program.ts`; where the two backends can
 * agree they do, and every place they cannot is named here.
 *
 * ## No user shader source, at any tier
 *
 * Nothing here accepts WGSL text from outside this repository. The emitter's
 * input is the closed-operator graph (`ShaderGraph`, read through the types
 * `@fourjs/render` re-exposes — the frozen §3.1 row is untouched), its output
 * is a pure, deterministic function of that graph (§33: nodes are visited in
 * **array order**, dead-node elimination is the only transform), and the same
 * closed operators emit the same arithmetic the GLSL emitter emits — WGSL's
 * builtins `sin`/`cos`/`abs`/`floor`/`fract`/`normalize`/`length`/`min`/
 * `max`/`dot`/`step`/`mix`/`saturate` are componentwise IEEE single-precision
 * exactly as GLSL ES 3.00's are, and the infix operators are the same
 * operators. Two spelling divergences, neither a numeric one:
 *
 * - **Mixed scalar/vector `min`/`max`/`step` splat explicitly.** GLSL's
 *   `genType` overloads accept a scalar beside a vector; WGSL's builtins
 *   require matching types, so the emitter splats the scalar operand
 *   (`min(vec3<f32>(n1), n2)`) — the identical componentwise arithmetic,
 *   spelled out.
 * - **`saturate` is the builtin.** GLSL has no `saturate`, so the GLSL
 *   emitter spells `clamp(x, 0.0, 1.0)`; WGSL defines `saturate(x)` as that
 *   very clamp.
 *
 * And two structural divergences, both forced by the backend:
 *
 * - **The §3.3.8 depth remap rides the surface vertex stage** — the same
 *   `(clip.z + clip.w) * 0.5` every family in this package applies
 *   (`wgpu-unlit.ts` owns the argument). Same picture, different clip
 *   convention; the emitted *source* therefore cannot be byte-compared across
 *   backends, which is why each backend has its own §33 golden.
 * - **Uniforms travel as `vec4` lanes in one block, not as locations.** WebGPU
 *   has no `uniform1f`; a program's uniforms are a buffer whose layout the
 *   pipeline bakes in. The block is **all-`vec4`** (`wgpu-lights.ts`' rule:
 *   no member whose alignment the CPU packer must guess): every uniform
 *   occupies whole 16-byte lanes — `float`/`vec2`/`vec3` pad to one lane and
 *   read back narrow (`node.u[k].x`, `.xy`, `.xyz`), `mat3` takes three
 *   lanes, `mat4` four — which is the GLSL emitter's declare-wide/read-narrow
 *   padding rule generalised to a buffer.
 *
 * ## Orientation: the screen domain flips its samples, the surface domain
 * does not
 *
 * The `"screen"` domain's `"uv"` attribute means §7a's normalized coordinate
 * — `v = 0` the **bottom** edge, exactly as the GLSL emitter's screen vertex
 * stage documents — so a procedural screen gradient paints the same picture
 * on both backends. But a sampled *render target* stores its picture
 * top-down on WebGPU (texel row 0 is the top — `wgpu-effect.ts`'s
 * orientation note), so screen-domain `texture` nodes backed by rendering sample at
 * `(u, 1 − v)`: a graph copy is then the per-pixel identity the fixed
 * `"copy"` effect ships. Authored textures retain their storage coordinates. Surface-domain samples are **not**
 * flipped — mesh uvs address plain textures identically on both backends
 * (the landed `map` path's convention), and a surface graph sampling a
 * render-target texture inherits this backend's top-left target origin,
 * exactly as the landed unlit/`map`-samples-a-target path does.
 *
 * ## One program per graph structure; pipelines per (source × state)
 *
 * The store keys programs on the **emitted source** (two graphs that emit
 * the same WGSL are one module; a `WeakMap` identity fast path per graph
 * object) — RFC 0001's structural cache, one language over — and, beneath
 * each program, pipelines on the §57 state the descriptor bakes in
 * (blend × depth × colour-write × topology × formats × §67 stencil), the
 * same conditional-suffix key discipline `wgpu-pipeline-cache.ts` uses.
 *
 * ## Lazy in both directions (the pipeline-cost law)
 *
 * Nothing here is reachable from `WebgpuRenderer` — the renderer imports only
 * the registry slot (`wgpu-node-registry.ts`), and this module links into a
 * bundle only when the application calls
 * {@link registerWebgpuNodeMaterialPipeline}. Registration compiles nothing:
 * WGSL modules compile per distinct graph on the first frame that needs
 * them, so a scene with no node material records the byte-identical device
 * transcript it always did (pinned in
 * `tests/integration/webgpu-node-materials.test.ts`).
 *
 * ## Two draw-path divergences from GL, both stated rather than papered over
 *
 * - **A graph that reads a vertex stream its geometry does not carry skips
 *   the draw** (one §85 warning). GL leaves the location disabled and the
 *   attribute reads the constant default `(0, 0, 0, 1)`; a WebGPU pipeline
 *   that declares a vertex buffer must be given one, and inventing a
 *   default-value variant per missing-stream subset would multiply modules
 *   for what is almost surely an authoring error.
 * - **A `"surface"` program drawn as an effect — or a `"screen"` graph on a
 *   renderable — skips.** The domains bake different bind-group and vertex
 *   shapes into their pipelines here, so the cross-domain draw GL happens to
 *   rasterise (garbage, but rasterised) is refused as absence.
 */

import { DEV, FourError, devWarnOnce, type Disposable } from "@fourjs/core";
import {
  CacheSweepSchedule,
  WeakOwners,
  SHADER_VALUE_COMPONENTS,
  shaderStorageStride,
  createShaderComponentArray,
  analyzeShaderGraph,
  createShaderSourceMap,
  resolveShaderSelect,
  graphForTangentStream,
  SHADER_LIGHT_ARRAY_TYPES,
  MAX_LIGHT_SLOTS,
  type ShaderStorageReflection,
  type ShaderStorageBuffer,
  type ShaderSourceMap,
  isRenderTargetTexture,
  type GraphEffect,
  type NodeRenderItem,
  type RenderItem,
  type RenderStatistics,
  type ShaderAttributeName,
  type ShaderCustomAttribute,
  type ShaderDomain,
  type ShaderGraph,
  type ShaderGraphAnalysis,
  type ShaderNode,
  type ShaderUniformReflection,
  type ShaderValueType,
  type ShaderFloatType,
} from "@fourjs/render";

import {
  GPU_BUFFER_USAGE,
  GPU_SHADER_STAGE,
  type GpuBindGroup,
  type GpuBindGroupEntry,
  type GpuBindGroupLayout,
  type GpuBuffer,
  type GpuPipelineLayout,
  type GpuRenderPassEncoder,
  type GpuRenderPipeline,
  type GpuShaderModule,
  type GpuTextureView,
  type GpuVertexBufferLayout,
} from "./webgpu-device.js";
import {
  createShadowLightsBindGroupLayout,
  SHADOW_FACTOR_WGSL,
  SHADOW_LIGHT_UNIFORM_WGSL,
} from "./wgpu-shadow.js";
import { EFFECT_PASS_VERTEX_COUNT, setEffectRegion } from "./wgpu-effect.js";
import { NORMAL_BUFFER_LAYOUT } from "./wgpu-lit.js";
import {
  blendStateFor,
  blendKey,
  materialBlend,
  depthCompareFor,
  depthKey,
  materialDepthTest,
  type WgpuDepthTest,
  stencilStateFor,
  rememberPipeline,
  type WgpuPipelineDescriptor,
  type WgpuStencilDescriptor,
} from "./wgpu-pipeline-cache.js";
import {
  setWebgpuNodeMaterialPipelineFactory,
  type WgpuNodeFrameState,
  type WgpuNodeItemMaterial,
  type WgpuNodeMaterialPipelines,
  type WgpuNodePipelineHost,
} from "./wgpu-node-registry.js";
import type {
  WgpuCacheableRenderTarget,
  WgpuRenderTargetRecord,
  WgpuRenderTargetCache,
} from "./wgpu-render-target.js";
import {
  LIGHT_UNIFORM_BYTES,
  LIGHT_UNIFORM_FLOATS,
  LIGHT_UNIFORM_MEMBERS_WGSL,
  LIGHT_UNIFORM_STRIDE_FLOATS,
  writeLightUniforms,
  PUNCTUAL_PROFILE_WGSL,
} from "./wgpu-lights.js";
import { wgpuIes } from "./wgpu-ies-registry.js";
import { applyStencilReference, stencilDescriptor } from "./wgpu-stencil.js";
import {
  COLOR_BUFFER_LAYOUT,
  FRAGMENT_ENTRY_POINT,
  POSITION_BUFFER_LAYOUT,
  UV_BUFFER_LAYOUT,
  VERTEX_ENTRY_POINT,
} from "./wgpu-unlit.js";

/**
 * Byte size of a surface program's fixed block prefix: `viewProjection`
 * (64) + `model` (64) + `params` (16 — opacity in `x`, §9 render time in
 * `y`, two written-zero lanes). Material uniforms follow as `vec4` lanes.
 */
export const NODE_SURFACE_BLOCK_BASE_BYTES = 144;

/**
 * Byte size of a screen program's fixed block prefix: `params` alone (§9
 * render time in `x`, three written-zero lanes). Present only when the graph
 * reads time or uniforms — a graph copy binds no block at all, the landed
 * `"copy"` effect's zero-uniform-traffic property, held structurally.
 */
export const NODE_SCREEN_BLOCK_BASE_BYTES = 16;

/** The bind group a surface program's uniform block occupies. */
export const NODE_SURFACE_BLOCK_GROUP = 0;

/**
 * The bind group a surface program's texture/sampler pairs occupy — group 1,
 * the per-draw-block-then-resources order every family in this package uses.
 * Sampler *i* is `@binding(2i)` (texture) and `@binding(2i + 1)` (sampler),
 * in reflection order (§33).
 */
export const NODE_SURFACE_TEXTURE_GROUP = 1;

/**
 * The bind group a screen program's texture pairs occupy — group 0, the
 * effect family's source-first convention (`wgpu-effect.ts`); its block, when
 * the graph has one, follows at the next index (`EmittedWgslNodeShader.
 * blockGroup` carries the resolved value: 1 behind textures, 0 for a
 * texture-less graph).
 */
export const NODE_SCREEN_TEXTURE_GROUP = 0;

/** What the emitter hands the store — one WGSL module plus its binding data. */
export interface EmittedWgslNodeShader {
  readonly domain: ShaderDomain;
  /** The module: both entry points (`vertexMain`/`fragmentMain`), one string. */
  readonly code: string;
  readonly sourceMap: ShaderSourceMap;
  /** Whether any reachable node reads §9 render time. */
  readonly usesTime: boolean;
  /** Screen block ends with a live viewport rectangle. */
  readonly usesViewport?: boolean;
  readonly usesScreenDPR?: boolean;
  /** Reachable uniforms, reflection order (§33). */
  readonly uniforms: readonly ShaderUniformReflection[];
  /** Reachable sampler names, reflection order (§33). */
  readonly textures: readonly string[];
  readonly viewDimensions?: readonly string[];
  readonly sampleTypes?: readonly string[];
  readonly vertexTextures?: readonly number[];
  /**
   * The vertex streams a surface pipeline binds, **in slot order** —
   * `"position"` always first, then whichever of `"normal"`/`"uv"`/`"color"`
   * the graph reaches, in that fixed order. Empty for a screen program (its
   * triangle comes from the vertex index).
   */
  readonly vertexStreams: readonly ShaderAttributeName[];
  /** Named inputs following the built-in vertex streams in declaration order. */
  readonly customAttributes?: readonly ShaderCustomAttribute[];
  /** Storage buffers read (§82), reflection order; bound as read-only storage. */
  readonly storage: readonly ShaderStorageReflection[];
  /** The bind group the storage buffers occupy (`@binding(i)`), or `null`. */
  readonly storageGroup: number | null;
  /**
   * Whether the graph reads the §68 light block. The block then ends with the
   * renderer's own `LightUniforms` member layout ({@link LIGHT_UNIFORM_BYTES}
   * bytes, packed by `writeLightUniforms`) at {@link lightsByteOffset}.
   */
  readonly usesLights: boolean;
  /** Byte offset of the light tail inside the block, or `-1`. */
  readonly lightsByteOffset: number;
  /** Bind group for the shared native atlas and the per-view lighting block. */
  readonly shadowGroup?: number;
  /** The graph reads the registered photometric profile storage. */
  readonly profileBuffer?: true;
  /** `vec4` lanes the material uniforms occupy (after the fixed prefix). */
  readonly uniformSlots: number;
  /** Bytes of the uniform block, or `0` for a block-less screen program. */
  readonly blockBytes: number;
  /** The bind group the block occupies, or `null` when there is none. */
  readonly blockGroup: number | null;
  /** The bind group the texture pairs occupy, or `null` when there are none. */
  readonly textureGroup: number | null;
}

/** The WGSL spelling of each IR value type. */
const WGSL_TYPES: Readonly<Record<ShaderValueType, string>> = {
  int: "i32",
  uint: "u32",
  ivec2: "vec2i",
  uvec2: "vec2u",
  ivec3: "vec3i",
  uvec3: "vec3u",
  ivec4: "vec4i",
  uvec4: "vec4u",
  float: "f32",
  vec2: "vec2<f32>",
  vec3: "vec3<f32>",
  vec4: "vec4<f32>",
  mat2: "mat2x2<f32>",
  mat3: "mat3x3<f32>",
  mat4: "mat4x4<f32>",
};

/** `vec4` lanes each uniform type occupies — the all-`vec4` transport rule. */
const UNIFORM_SLOT_COUNTS: Readonly<Record<ShaderFloatType, number>> = {
  float: 1,
  vec2: 1,
  vec3: 1,
  vec4: 1,
  mat2: 1,
  mat3: 3,
  mat4: 4,
};

/** The fixed slot (and declaration) order of the four vertex streams. */
const ATTRIBUTE_ORDER: readonly ShaderAttributeName[] = [
  "position",
  "normal",
  "uv",
  "color",
  "uv1",
  "tangent",
  "worldTangent",
  "worldBitangent",
];

const TANGENT_BUFFER_LAYOUT: GpuVertexBufferLayout = {
  arrayStride: 16,
  attributes: [{ shaderLocation: 15, offset: 0, format: "float32x4" }],
};

/**
 * The package's shader-location *names* per attribute (`wgpu-unlit.ts` /
 * `wgpu-lit.ts`: 0 position, 1 colour, 2 uv, 3 normal — a location is a name,
 * and this family reuses the names every other family reads them by), and
 * the buffer layout each stream binds.
 */
const ATTRIBUTE_LAYOUTS: Readonly<
  Record<ShaderAttributeName, GpuVertexBufferLayout>
> = {
  tangent: TANGENT_BUFFER_LAYOUT,
  worldTangent: TANGENT_BUFFER_LAYOUT,
  worldBitangent: TANGENT_BUFFER_LAYOUT,
  position: POSITION_BUFFER_LAYOUT,
  normal: NORMAL_BUFFER_LAYOUT,
  uv: UV_BUFFER_LAYOUT,
  uv1: {
    arrayStride: 8,
    attributes: [{ shaderLocation: 4, offset: 0, format: "float32x2" }],
  },
  color: COLOR_BUFFER_LAYOUT,
};

/** The vertex-stage parameter declaration per attribute. */
const ATTRIBUTE_DECLARATIONS: Readonly<Record<ShaderAttributeName, string>> = {
  position: `@location(${String(POSITION_BUFFER_LAYOUT.attributes[0].shaderLocation)}) position : vec3<f32>`,
  normal: `@location(${String(NORMAL_BUFFER_LAYOUT.attributes[0].shaderLocation)}) normal : vec3<f32>`,
  tangent: "",
  worldTangent: "@location(15) tangent : vec4<f32>",
  worldBitangent: "",
  uv1: "@location(4) uv1 : vec2<f32>",
  uv: `@location(${String(UV_BUFFER_LAYOUT.attributes[0].shaderLocation)}) uv : vec2<f32>`,
  color: `@location(${String(COLOR_BUFFER_LAYOUT.attributes[0].shaderLocation)}) color : vec4<f32>`,
};

/** The varying each attribute travels to the fragment stage in. */
const VARYING_NAMES: Readonly<Record<ShaderAttributeName, string>> = {
  position: "v_position",
  normal: "v_normal",
  uv: "v_uv",
  tangent: "v_tangent",
  worldTangent: "v_worldTangent",
  worldBitangent: "v_worldBitangent",
  uv1: "v_uv1",
  color: "v_color",
};

/** The varying types, matching {@link ATTRIBUTE_DECLARATIONS}. */
const VARYING_TYPES: Readonly<Record<ShaderAttributeName, string>> = {
  position: "vec3<f32>",
  normal: "vec3<f32>",
  uv: "vec2<f32>",
  tangent: "vec4<f32>",
  worldTangent: "vec3<f32>",
  worldBitangent: "vec3<f32>",
  uv1: "vec2<f32>",
  color: "vec4<f32>",
};

/** A number as a WGSL float literal — deterministic, exact for every finite value. */
function wgslNumber(value: number): string {
  const text = String(value);
  return /[.e]/i.test(text) ? text : `${text}.0`;
}

/** What {@link nodeExpression} reads beside the node itself. */
interface EmissionContext {
  readonly directionalShadow?: boolean;
  /** Each node's value type, index-aligned (`analyzeShaderGraph`). */
  readonly types: readonly ShaderValueType[];
  /**
   * Each uniform's first `vec4` lane, by name — a plain record rather than a
   * `Map` so the read is total by type: every reachable `uniform` node's name
   * is a reflection entry, the record is built over the reflection, and a
   * lookup that could type as `undefined` would need an unreachable fallback
   * (the recorded coverage-hole rule).
   */
  readonly uniformSlots: Readonly<Record<string, number>>;
  /** The graph's domain — screen samples flip, surface samples do not. */
  readonly domain: ShaderDomain;
  readonly depthInput?: boolean;
  readonly authoredTextures?: readonly string[];
  /** The expression §9 render time reads back from. */
  readonly timeExpression: string;
  /** The graph's compile-time defines (select resolution). */
  readonly defines: Readonly<Record<string, boolean>> | undefined;
}

/** Light-block WGSL member and swizzle per scalar `"light"` member. */
const LIGHT_SCALAR_READS: Readonly<Record<string, string>> = {
  ambient: "node.lights.ambientColor.xyz",
  directionalDirection: "node.lights.lightDirection.xyz",
  directionalColor: "node.lights.lightColor.xyz",
  cameraPosition: "node.lights.cameraPosition.xyz",
  punctualCount: "node.lights.counts.x",
};

/** Light-block WGSL array member per array `"light"` member. */
const LIGHT_ARRAY_MEMBERS: Readonly<Record<string, string>> = {
  punctualPosition: "punctualPosition",
  punctualDecay: "punctualPosition",
  punctualColor: "punctualColor",
  punctualDirection: "punctualDirection",
  punctualParams: "punctualParams",
};

/** The expression reading uniform lane(s) back at the IR type. */
function uniformReadExpression(type: ShaderValueType, slot: number): string {
  switch (type) {
    case "float":
      return `node.u[${String(slot)}].x`;
    case "vec2":
      return `node.u[${String(slot)}].xy`;
    case "vec3":
      return `node.u[${String(slot)}].xyz`;
    case "vec4":
      return `node.u[${String(slot)}]`;
    case "mat2":
      return `mat2x2<f32>(node.u[${slot}].xy, node.u[${slot}].zw)`;
    case "mat3":
      return (
        `mat3x3<f32>(node.u[${String(slot)}].xyz, ` +
        `node.u[${String(slot + 1)}].xyz, node.u[${String(slot + 2)}].xyz)`
      );
    default:
      // "mat4" — the union's last member.
      return (
        `mat4x4<f32>(node.u[${String(slot)}], node.u[${String(slot + 1)}], ` +
        `node.u[${String(slot + 2)}], node.u[${String(slot + 3)}])`
      );
  }
}

/** WGSL infix operator per componentwise binary op; others are builtins. */
const BINARY_OPERATORS: Readonly<Record<string, string>> = {
  bitAnd: "&",
  bitOr: "|",
  bitXor: "^",
  shiftLeft: "<<",
  shiftRight: ">>",
  add: "+",
  subtract: "-",
  multiply: "*",
  divide: "/",
};

/** Emits a componentwise binary builtin with equal-width arguments. Floor-based modulo follows GLSL mod. */
function builtinCall(
  op: string,
  left: string,
  leftType: ShaderValueType,
  right: string,
  rightType: ShaderValueType,
): string {
  if (leftType !== rightType) {
    if (leftType === "float") left = `${WGSL_TYPES[rightType]}(${left})`;
    else right = `${WGSL_TYPES[leftType]}(${right})`;
  }
  if (op === "mod") return `(${left} - ${right} * floor(${left} / ${right}))`;
  return `${op}(${left}, ${right})`;
}

/** Uploaded float data and the immutable source identity used to retire it. */
interface NamedStreamRecord {
  lastFrame: number;
  /** A zero-instance draw still owns the published data but binds no buffer. */
  pausedFrame?: number;
  vertexColor?: true;
  source: NonNullable<ReturnType<NodeRenderItem["geometry"]["getAttribute"]>>;
  gpu: GpuBuffer;
  version: number;
}

/** Prefix user names to keep WGSL identifiers valid and cache identity rate-specific. */
function customInputName(input: ShaderCustomAttribute): string {
  return `attr_${input.vertexColor ? "color" : input.rate}_${input.name}`;
}

const CUSTOM_WIDTH = { float: 1, vec2: 2, vec3: 3, vec4: 4 } as const;

/** Custom shader locations follow position, color, UV and normal (0 through 3). */
function customLayout(
  input: ShaderCustomAttribute,
  index: number,
): GpuVertexBufferLayout {
  const width = CUSTOM_WIDTH[input.type];
  return {
    arrayStride: width * 4,
    stepMode: input.rate,
    attributes: [
      {
        shaderLocation: index + 4,
        offset: 0,
        format: width === 1 ? "float32" : `float32x${width}`,
      },
    ],
  };
}

/** WGSL provides determinant but no matrix inverse. Emit the transposed cofactor matrix divided by its determinant. */
function inverseMatrixExpression(
  matrix: string,
  type: ShaderValueType,
): string {
  const size = type === "mat2" ? 2 : type === "mat3" ? 3 : 4;
  const axes = Array.from({ length: size }, (_, index) => index);
  const cofactors: string[] = [];
  for (const column of axes) {
    const minorRows = axes
      .filter((row) => row !== column)
      .map((row) => "xyzw"[row])
      .join("");
    for (const row of axes) {
      const minorColumns = axes
        .filter((index) => index !== row)
        .map((index) => `${matrix}[${index}].${minorRows}`);
      const minor =
        size === 2
          ? minorColumns[0]
          : `determinant(mat${size - 1}x${size - 1}<f32>(${minorColumns.join(", ")}))`;
      cofactors.push((column + row) % 2 === 0 ? minor : `(-${minor})`);
    }
  }
  return `(${WGSL_TYPES[type]}(${cofactors.join(", ")}) * (1.0 / determinant(${matrix})))`;
}

/** The WGSL expression computing `node`, referencing locals `n<id>`. */
function nodeExpression(
  node: ShaderNode,
  index: number,
  resultType: ShaderValueType,
  stage: "vertex" | "fragment",
  context: EmissionContext,
): string {
  switch (node.kind) {
    case "constant":
      if (isShaderIntegerType(node.type))
        return shaderIntegerLiteral(node.type, node.value, true);
      return node.value.length === 1
        ? wgslNumber(node.value[0])
        : `${WGSL_TYPES[resultType]}(${node.value.map(wgslNumber).join(", ")})`;
    case "uniform":
      return uniformReadExpression(node.type, context.uniformSlots[node.name]);
    case "materialXNoise":
      return materialXNoiseCall(node, context.types, true);
    case "lightProfile":
      return `nodeLightProfile(i32(n${node.slot}), n${node.position})`;
    case "lightShadow":
      return context.directionalShadow
        ? `nodeLightShadow(n${node.slot}, n${node.position}, n${node.normal})`
        : "1.0";
    case "directionalShadow":
      return context.directionalShadow
        ? `${node.lightIndex ? `selectedSun(${node.lightIndex}, ` : "shadowFactor("}n${node.position}, n${node.normal})`
        : "1.0";
    case "matcapUv":
      return `matcapUv(n${String(node.position)}, n${String(node.normal)}, n${String(node.eye)}, ${node.worldNormal ? "true" : "false"})`;
    case "customAttribute":
      return (stage === "vertex" ? "" : "input.") + customInputName(node);
    case "attribute":
      return stage === "vertex"
        ? node.name
        : `input.${VARYING_NAMES[node.name]}`;
    case "textureSize":
      return `vec2<f32>(textureDimensions(t_${node.name}, i32(n${String(node.level)})).xy)`;
    case "texture": {
      const uv = `n${String(node.uv)}`;
      const d = node.offset;
      const delta = d
        ? d.length === 3
          ? `vec3<i32>(${+d[0]}, ${+d[1]}, ${+d[2]})`
          : `vec2<i32>(${+d[0]}, ${+d[1]})`
        : "";
      const offset = delta ? ", " + delta : "";
      if (node.gather !== undefined)
        return `textureGather(${node.gather}, t_${node.name}, s_${node.name}, ${uv}${offset})`;
      if (node.load) {
        // textureLoad accepts no offset operand. Add after integer conversion,
        // leaving the independent array layer and mip arguments untouched.
        const shift = delta ? " + " + delta : "";
        const coords =
          node.dimension === "array"
            ? `vec2<i32>(${uv}.xy)${shift}, i32(${uv}.z)`
            : node.dimension === "3d"
              ? `vec3<i32>(${uv})${shift}`
              : `vec2<i32>(${uv})${shift}`;
        return `textureLoad(t_${node.name}, ${coords}, i32(n${String(node.level)}))`;
      }
      if (node.integer)
        return `vec4<f32>(textureLoad(t_${node.name},clamp(vec2<i32>(${uv}),vec2<i32>(0),vec2<i32>(textureDimensions(t_${node.name}))-vec2<i32>(1)),0))`;
      const fn =
        node.level !== undefined
          ? "textureSampleLevel"
          : node.bias !== undefined
            ? "textureSampleBias"
            : node.grad
              ? "textureSampleGrad"
              : "textureSample";
      const lod = node.level ?? node.bias;
      const flip =
        context.domain === "screen" &&
        !context.authoredTextures?.includes(node.name);
      const extra = node.grad
        ? node.grad
            .map((id) =>
              flip ? `, vec2<f32>(n${id}.x, -n${id}.y)` : `, n${id}`,
            )
            .join("")
        : lod === undefined
          ? ""
          : ", n" + String(lod);
      if (node.dimension === "array")
        return `${fn}(t_${node.name}, s_${node.name}, ${uv}.xy, i32(round(${uv}.z))${extra}${offset})`;
      // Screen-domain samples flip `v` (module header: a sampled target
      // stores its picture top-down here); surface-domain samples do not.
      const coordinate = flip ? `vec2<f32>(${uv}.x, 1.0 - ${uv}.y)` : uv;
      if (context.depthInput && node.name === "sourceDepth") {
        const dims = "vec2<i32>(textureDimensions(t_sourceDepth))";
        return `vec4<f32>(textureLoad(t_sourceDepth,clamp(vec2<i32>(${coordinate}*vec2<f32>(${dims})),vec2<i32>(0),${dims}-vec2<i32>(1)),0))`;
      }
      return `${fn}(t_${node.name}, s_${node.name}, ${coordinate}${extra}${offset})`;
    }
    case "modelMatrix":
    case "viewProjection":
      return node.kind === "modelMatrix" ? "node.model" : "node.viewProjection";
    case "modelViewProjection":
      return "(node.viewProjection * node.model)";
    case "meshIndex":
      return stage === "fragment"
        ? `input.v_value${index}`
        : `${node.scope}Index`;
    case "interpolate":
      return `input.${shaderVaryingName(node.source, node.mode)}`;
    case "screenCoordinate":
      return "input.position.xy";
    case "viewport":
      return "node.viewport";
    case "screenSize":
      return "node.params.yz";
    case "screenDPR":
      return "node.params.w";
    case "fragmentDepth":
      return "input.position.z";
    case "pointUV":
      return "vec2<f32>(0.5)";
    case "fragmentPixel":
      return "vec2<f32>(input.position.x, node.params.z - input.position.y)";
    case "faceDirection":
      return "select(-1.0, 1.0, frontFacing)";
    case "time":
      return context.timeExpression;
    case "arrayElement": {
      const size = node.elements.length;
      const args = node.elements.map((id) => `n${id}`).join(", ");
      const at = `clamp(n${node.index}, 0.0, ${size - 1}.0)`;
      return `array<${WGSL_TYPES[resultType]}, ${size}>(${args})[u32(${at})]`;
    }
    case "compose":
      return `${WGSL_TYPES[node.type]}(${node.parts
        .map((part) => `n${String(part)}`)
        .join(", ")})`;
    case "bitcast":
      return `bitcast<${WGSL_TYPES[node.type]}>(n${node.source})`;
    case "swizzle":
      return `n${String(node.source)}.${node.pattern}`;
    case "unary": {
      const source = `n${String(node.source)}`;
      if (node.op === "inverse")
        return inverseMatrixExpression(source, resultType);
      const packed = shaderPackingExpression(node.op, source, true);
      if (packed !== undefined) return packed;
      if (node.op === "bitNot") return `(~${source})`;
      if (node.op === "negate") {
        return `(-${source})`;
      }
      // `saturate` is WGSL's own builtin — defined as the very
      // `clamp(x, 0, 1)` the GLSL emitter spells out — and the remaining ops
      // (`sin`, `cos`, `abs`, `floor`, `fract`, `normalize`, `length`) keep
      // their names. `"angle"` is RFC 0001's closed-union amendment: WGSL's
      // `atan2(y, x)`, matching the GLSL emitter's `atan(y, x)`.
      if (node.op === "dFdx") return `dpdx(${source})`;
      // WebGPU framebuffer rows increase downwards; surface graphs use Y-up.
      if (node.op === "dFdy") return `(-dpdy(${source}))`;
      if (node.op === "angle") {
        return `atan2(${source}.y, ${source}.x)`;
      }
      return `${node.op}(${source})`;
    }
    case "binary": {
      if (node.op === "dot4I8Packed" || node.op === "dot4U8Packed")
        return shaderPackingExpression(
          node.op,
          `n${node.left}`,
          true,
          `n${node.right}`,
        )!;
      if (isShaderComparison(node.op))
        return `select(0.0, 1.0, n${String(node.left)} ${node.op} n${String(node.right)})`;
      const operator = BINARY_OPERATORS[node.op];
      const left = `n${String(node.left)}`;
      let right = `n${String(node.right)}`;
      const leftType = context.types[node.left],
        rightType = context.types[node.right];
      if (
        isShaderIntegerType(leftType) &&
        leftType.includes("vec") &&
        (rightType === "uint" || rightType === "int")
      ) {
        right = `vec${leftType.at(-1)}${rightType[0]}(${right})`;
      }
      return operator === undefined
        ? builtinCall(
            node.op,
            left,
            context.types[node.left],
            right,
            context.types[node.right],
          )
        : `(${left} ${operator} ${right})`;
    }
    case "ternary": {
      if (node.op === "choose") {
        const [cond, yes, no] = node.inputs.map(String);
        return `select(n${no}, n${yes}, n${cond} != 0.0)`;
      }
      const type = context.types[node.inputs[node.op === "smoothstep" ? 2 : 0]];
      const args = node.inputs.map((input) => {
        const name = "n" + String(input);
        return (node.op === "clamp" || node.op === "smoothstep") &&
          context.types[input] !== type
          ? `${WGSL_TYPES[type]}(${name})`
          : name;
      });
      const op = node.op;
      return `${op}(${args.join(", ")})`;
    }
    case "mix": {
      const endpoint = (id: number) =>
        context.types[id] === resultType
          ? `n${id}`
          : `${WGSL_TYPES[resultType]}(n${id})`;
      return `mix(${endpoint(node.a)}, ${endpoint(node.b)}, n${node.t})`;
    }
    case "select":
      // The dead branch was never marked reachable, so it has no local.
      return `n${String(resolveShaderSelect(node, context.defines))}`;
    case "storage":
      return (
        `st_${node.name}[min(u32(max(n${String(node.index)}, 0.0)), ` +
        `${String(node.count - 1)}u)]`
      );
    default: {
      // "light" — the union's last member. Array members clamp their float
      // index into the block's slot range; the block is all-vec4, so a vec3
      // member reads `.xyz` and `punctualParams` reads the whole lane.
      if (node.index === undefined) {
        return LIGHT_SCALAR_READS[node.member];
      }
      const lane =
        `node.lights.${LIGHT_ARRAY_MEMBERS[node.member]}[clamp(i32(n` +
        `${String(node.index)}), 0, ${String(MAX_LIGHT_SLOTS - 1)})]`;
      if (node.member === "punctualDecay")
        return `select(2.0, ${lane}.w - 1.0, ${lane}.w > 0.0)`;
      return SHADER_LIGHT_ARRAY_TYPES[
        node.member as keyof typeof SHADER_LIGHT_ARRAY_TYPES
      ] === "vec4"
        ? lane
        : `${lane}.xyz`;
    }
  }
}

/** One `let nK : T = expr;` line per reachable node, array order (§33). */
function emitLocals(
  graph: ShaderGraph,
  context: EmissionContext,
  reachable: readonly boolean[],
  stage: "vertex" | "fragment",
): string {
  let out = "";
  for (let index = 0; index < graph.nodes.length; index += 1) {
    if (!reachable[index]) {
      continue;
    }
    const node = graph.nodes[index];
    if (
      node.kind === "storage" &&
      (node.reduction === "sum" || node.find !== undefined)
    ) {
      const id = String(index);
      const declaration =
        node.find === undefined ? WGSL_TYPES[node.type] : "f32 = -1.0";
      out += `  var n${id} : ${declaration};\n`;
      out += `  let end${id} = u32(clamp(n${String(node.index)}, 0.0, ${String(node.count)}.0));\n`;
      let body = `n${id} += st_${node.name}[i];`;
      if (node.find !== undefined) {
        const equal = `st_${node.name}[i] == n${String(node.find)}`;
        const condition =
          SHADER_VALUE_COMPONENTS[node.type] === 1 ? equal : `all(${equal})`;
        body = `if (${condition}) { n${id} = f32(i); break; }`;
      }
      out += `  for (var i = 0u; i < end${id}; i++) { ${body} }\n`;
    } else {
      const expression = nodeExpression(
        node,
        index,
        context.types[index],
        stage,
        context,
      );
      out += `  let n${String(index)} : ${WGSL_TYPES[context.types[index]]} = ${expression};\n`;
    }
    if (
      stage === "fragment" &&
      graph.domain === "surface" &&
      index === graph.coverage
    )
      out += `  if (n${String(index)} <= 0.0) { discard; }\n`;
  }
  return out;
}

/** The attributes one subgraph reads, in fixed slot order. */
function attributesUsed(
  graph: ShaderGraph,
  reachable: readonly boolean[],
): ShaderAttributeName[] {
  const seen = new Set<ShaderAttributeName>();
  for (let index = 0; index < graph.nodes.length; index += 1) {
    const node = graph.nodes[index];
    if (reachable[index] && node.kind === "attribute") {
      seen.add(node.name);
    }
  }
  return ATTRIBUTE_ORDER.filter((name) => seen.has(name));
}

/** Assigns each reflected uniform its first `vec4` lane, reflection order. */
function assignUniformSlots(uniforms: readonly ShaderUniformReflection[]): {
  slots: Record<string, number>;
  total: number;
} {
  const slots: Record<string, number> = {};
  let total = 0;
  for (const uniform of uniforms) {
    slots[uniform.name] = total;
    total += UNIFORM_SLOT_COUNTS[uniform.type];
  }
  return { slots, total };
}

/** The texture/sampler declarations at `group`, reflection order (§33). */
function emitTextureDeclarations(
  textures: readonly string[],
  group: number,
  depthInput = false,
  viewDimensions?: readonly string[],
  sampleTypes?: readonly string[],
): string {
  let out = "";
  for (let index = 0; index < textures.length; index += 1) {
    const name = textures[index];
    out +=
      `@group(${String(group)}) @binding(${String(index * 2)}) ` +
      `var t_${name} : ${depthInput && name === "sourceDepth" ? "texture_depth_2d" : `texture_${(viewDimensions?.[index] ?? "2d").replace("-", "_")}<${sampleTypes?.[index] === "sint" ? "i32" : sampleTypes?.[index] === "uint" ? "u32" : "f32"}>`};\n` +
      `@group(${String(group)}) @binding(${String(index * 2 + 1)}) ` +
      `var s_${name} : sampler;\n`;
  }
  return out;
}

/** The read-only storage declarations at `group`, reflection order (§82, §33). */
function emitStorageDeclarations(
  storage: readonly ShaderStorageReflection[],
  group: number,
): string {
  let out = "";
  for (let index = 0; index < storage.length; index += 1) {
    const element = WGSL_TYPES[storage[index].type];
    out +=
      `@group(${String(group)}) @binding(${String(index)}) ` +
      `var<storage, read> st_${storage[index].name} : array<${element}>;\n`;
  }
  return out;
}

/**
 * Emits the WGSL module for `graph` — both stages plus the binding metadata
 * the store builds layouts and pipelines from.
 *
 * Pure and deterministic: the same graph emits the same bytes, every time, on
 * every platform (§33 — pinned by `tests/determinism/`'s
 * `node-material-wgsl.json` golden, beside the GLSL emitter's). Validation is
 * `analyzeShaderGraph`'s and throws its `RangeError` for a malformed graph; a
 * graph that validates always emits.
 */
export function emitShaderGraphWgsl(
  graph: ShaderGraph,
  authoredTextures?: readonly string[],
  depthInput = false,
  directionalShadow = true,
  supportsClipDistances = false,
): EmittedWgslNodeShader {
  const analysis: ShaderGraphAnalysis = analyzeShaderGraph(graph);
  const usesTime = graph.nodes.some(
    (node, index) =>
      node.kind === "time" &&
      (analysis.colorReachable[index] || analysis.offsetReachable[index]),
  );
  const textures = analysis.reflection.textures.map((record) => record.name);
  const { slots, total } = assignUniformSlots(analysis.reflection.uniforms);
  const sampled = new Set<string>();
  graph.nodes.forEach((node, index) => {
    if (
      node.kind === "texture" &&
      !node.load &&
      (analysis.colorReachable[index] || analysis.offsetReachable[index])
    )
      sampled.add(node.name);
  });
  const sampleTypes = analysis.reflection.textures.map(
    (t) => t.integer ?? (sampled.has(t.name) ? "float" : "unfilterable-float"),
  );
  if (graph.domain === "screen") {
    return emitScreen(
      graph,
      analysis,
      usesTime,
      textures,
      slots,
      total,
      authoredTextures,
      depthInput,
      sampleTypes,
    );
  }
  const viewDimensions = analysis.reflection.textures.map((t) =>
    t.dimension === "array" ? "2d-array" : (t.dimension ?? "2d"),
  );
  const usesLights = analysis.reflection.lights.length > 0;
  const lightsByteOffset = usesLights
    ? NODE_SURFACE_BLOCK_BASE_BYTES + total * 16
    : -1;
  const blockBytes =
    NODE_SURFACE_BLOCK_BASE_BYTES +
    total * 16 +
    (usesLights ? LIGHT_UNIFORM_BYTES : 0);
  const context: EmissionContext = {
    types: analysis.nodeTypes,
    uniformSlots: slots,
    domain: "surface",
    directionalShadow,
    timeExpression: "node.params.y",
    defines: graph.defines,
  };
  const storage = analysis.reflection.storage;

  // The block: prefix members plus the uniform lanes (module header).
  const clipDistances = graph.clipDistances ?? [];
  const hardwareClip = supportsClipDistances && clipDistances.length > 0;
  const clipGroups = Array.from(
    { length: hardwareClip ? 0 : Math.ceil(clipDistances.length / 4) },
    (_, i) => clipDistances.slice(i * 4, i * 4 + 4),
  );
  let code = hardwareClip ? "enable clip_distances;\n" : "";
  code += materialXNoiseSource(
    graph,
    true,
    analysis.colorReachable,
    analysis.offsetReachable,
  );
  if (usesLights) {
    // The renderer's own light-block members (`wgpu-lights.ts`), nested at the
    // block's tail — no extra bind group, one layout, one packer.
    code += `struct NodeLights {\n${LIGHT_UNIFORM_MEMBERS_WGSL}\n};\n\n`;
  }
  code += "struct NodeUniforms {\n";
  code += "  viewProjection : mat4x4<f32>,\n";
  code += "  model : mat4x4<f32>,\n";
  code += "  params : vec4<f32>,\n";
  if (total > 0) {
    code += `  u : array<vec4<f32>, ${String(total)}>,\n`;
  }
  if (usesLights) {
    code += "  lights : NodeLights,\n";
  }
  code += "};\n\n";
  code += `@group(${String(NODE_SURFACE_BLOCK_GROUP)}) @binding(0) var<uniform> node : NodeUniforms;\n`;
  if (textures.length > 0) {
    code += `\n${emitTextureDeclarations(textures, NODE_SURFACE_TEXTURE_GROUP, false, viewDimensions, sampleTypes)}`;
  }
  // §82: read-only storage buffers, one group after the textures'.
  const storageGroup =
    storage.length === 0
      ? null
      : textures.length > 0
        ? NODE_SURFACE_TEXTURE_GROUP + 1
        : NODE_SURFACE_TEXTURE_GROUP;
  const shadowGroup =
    directionalShadow && analysis.reflection.directionalShadow
      ? (storageGroup ??
          (textures.length
            ? NODE_SURFACE_TEXTURE_GROUP
            : NODE_SURFACE_BLOCK_GROUP)) + 1
      : undefined;
  if (shadowGroup !== undefined) {
    code +=
      SHADOW_LIGHT_UNIFORM_WGSL.replaceAll(
        "@group(1)",
        `@group(${shadowGroup})`,
      ) +
      "\n" +
      SHADOW_FACTOR_WGSL +
      "\n";
  }
  if (
    shadowGroup !== undefined &&
    graph.nodes.some((n) => n.kind === "directionalShadow" && n.lightIndex)
  ) {
    code += `fn selectedSun(ordinal : i32, p : vec3f, n : vec3f) -> f32 {
      var found = 0;
      for (var i = 0; i < i32(lights.counts.x); i++) {
        if (lights.punctualParams[i].w == 2.0) {
          found++;
          if (found == ordinal) { return punctualShadowFactor(i,p,n); }
        }
      }
      return 1.0;
    }\n`;
  }
  if (
    shadowGroup !== undefined &&
    graph.nodes.some((n) => n.kind === "lightShadow")
  )
    code += `fn nodeLightShadow(slot:f32, p:vec3<f32>, n:vec3<f32>) -> f32 {
      if (slot == 0.0) {return shadowFactor(p,n);}
      if (slot < 1.0 || slot > ${MAX_LIGHT_SLOTS}.0) {return 1.0;}
      return punctualShadowFactor(i32(slot)-1,p,n);
    }\n`;
  const profileBuffer = analysis.reflection.lightProfile && !!wgpuIes;
  if (analysis.reflection.lightProfile) {
    code +=
      (profileBuffer
        ? wgpuIes!
            .shader(PUNCTUAL_PROFILE_WGSL)
            .replace("@group(1)", "@group(0)")
        : PUNCTUAL_PROFILE_WGSL
      ).replace("lights.punctualDirection", "node.lights.punctualDirection") +
      `
fn nodeLightProfile(slot:i32, position:vec3f)->vec3f{
  let i=clamp(slot,0,${MAX_LIGHT_SLOTS - 1}); let offset=node.lights.punctualPosition[i].xyz-position;
  let d=length(offset);
  return punctualProfile(i,node.lights.punctualParams[i],node.lights.punctualDirection[i].xyz,offset,offset/select(d,1.0,d==0.0),1.0);
}
`;
  }
  if (storageGroup !== null) {
    code += `\n${emitStorageDeclarations(storage, storageGroup)}`;
  }

  if (
    graph.nodes.some(
      (node, i) => node.kind === "matcapUv" && analysis.colorReachable[i],
    )
  )
    code += `
// The perspective clip-W row is parallel to camera forward. Removing its
// component from the projection's Y row also handles off-axis frusta.
fn matcapUv(position:vec3<f32>, normal:vec3<f32>, eye:vec3<f32>, inWorldSpace:bool)->vec2<f32> {
  var right = vec3<f32>(node.viewProjection[0].x, node.viewProjection[1].x, node.viewProjection[2].x);
  var up = vec3<f32>(node.viewProjection[0].y, node.viewProjection[1].y, node.viewProjection[2].y);
  var w = vec3<f32>(node.viewProjection[0].w, node.viewProjection[1].w, node.viewProjection[2].w);
  var view = eye - (node.model * vec4<f32>(position,1.0)).xyz;
  if (dot(w, w) > 0.0) {
    up -= w * (dot(up,w) / dot(w,w));
    right -= w * (dot(right,w) / dot(w,w));
  }
  view = normalize(view);
  var x = cross(up,view);
  if (dot(x,x) < 1e-12) { x = right; }
  x = normalize(x);
  var y = normalize(cross(view,x));
  let a = node.model[0].xyz; let b = node.model[1].xyz; let c = node.model[2].xyz;
  var worldNormal = cross(b,c)*normal.x + cross(c,a)*normal.y + cross(a,b)*normal.z;
  if (dot(a,cross(b,c)) < 0.0) { worldNormal = -worldNormal; }
  if (inWorldSpace) { worldNormal = normal; }
  if (dot(worldNormal, worldNormal) > 0.0) { worldNormal = normalize(worldNormal); }
  return vec2<f32>(0.5) + 0.495 * vec2<f32>(dot(x,worldNormal), dot(y,worldNormal));
}
`;

  // The vertex stage declares the union of what either subgraph reads (plus
  // position); the fragment stage's attributes travel as varyings.
  const fragmentAttributes = attributesUsed(graph, analysis.colorReachable);
  const rule = graph.alphaDiscard;
  if (rule?.hash) {
    code += ALPHA_HASH_WGSL + "\n";
    if (!fragmentAttributes.includes("position"))
      fragmentAttributes.push("position");
  }
  const vertexAttributes = attributesUsed(graph, analysis.offsetReachable);
  const declared = new Set<ShaderAttributeName>(["position"]);
  for (const name of [...vertexAttributes, ...fragmentAttributes]) {
    declared.add(name);
  }
  const tangentFrame =
    declared.has("worldTangent") || declared.has("worldBitangent");
  const usesTangent = tangentFrame || declared.has("tangent");
  if (usesTangent) declared.add("worldTangent");
  if (tangentFrame) declared.add("normal");
  const vertexStreams = ATTRIBUTE_ORDER.filter(
    (name) =>
      name !== "tangent" && name !== "worldBitangent" && declared.has(name),
  );

  const customAttributes = analysis.reflection.customAttributes ?? [];
  if (
    usesTangent &&
    customAttributes.length + (declared.has("uv1") ? 1 : 0) > 11
  )
    throw new RangeError(
      "Named attributes exceed the available locations with a tangent frame.",
    );
  const fragmentNames = new Set(
    graph.nodes.flatMap((node, index) =>
      analysis.colorReachable[index] && node.kind === "customAttribute"
        ? [node.name]
        : [],
    ),
  );
  const customVaryings = customAttributes.filter((input) =>
    fragmentNames.has(input.name),
  );
  let fields = "  @builtin(position) position : vec4<f32>,\n";
  for (let index = 0; index < fragmentAttributes.length; index += 1) {
    const name = fragmentAttributes[index];
    fields += `  @location(${String(index)}) ${VARYING_NAMES[name]} : ${VARYING_TYPES[name]},\n`;
  }
  for (const [index, input] of customVaryings.entries()) {
    fields += `  @location(${String(fragmentAttributes.length + index)}) ${customInputName(input)} : ${WGSL_TYPES[input.type]},\n`;
  }
  for (const [
    index,
    { source: id, mode },
  ] of analysis.varyingFields.entries()) {
    const qualifier =
      mode === "centroid"
        ? "@interpolate(perspective, centroid) "
        : mode === "flat"
          ? "@interpolate(flat, either) "
          : isShaderIntegerType(analysis.nodeTypes[id])
            ? "@interpolate(flat) "
            : "";
    fields += `  @location(${fragmentAttributes.length + customVaryings.length + index}) ${qualifier}${shaderVaryingName(id, mode)} : ${WGSL_TYPES[analysis.nodeTypes[id]]},\n`;
  }
  for (const i of clipGroups.keys())
    fields += `  @location(${fragmentAttributes.length + customVaryings.length + analysis.varyingFields.length + i}) clip${i} : vec4<f32>,\n`;
  if (hardwareClip) code += "\nstruct FragmentInput {\n" + fields + "};\n";
  code += "\nstruct VertexOutput {\n" + fields;
  if (hardwareClip)
    code += `  @builtin(clip_distances) distances : array<f32, ${clipDistances.length}>,\n`;
  code += "};\n\n@vertex\nfn ";
  code += `${VERTEX_ENTRY_POINT}(\n`;
  code += vertexStreams
    .map((name) => `  ${ATTRIBUTE_DECLARATIONS[name]},`)
    .join("\n");
  for (const [index, input] of customAttributes.entries()) {
    code += `\n  @location(${String(index + (declared.has("uv1") ? 5 : 4))}) ${customInputName(input)} : ${WGSL_TYPES[input.type]},`;
  }
  for (const scope of ["vertex", "instance"]) {
    if (
      graph.nodes.some(
        (node, i) =>
          node.kind === "meshIndex" &&
          node.scope === scope &&
          analysis.offsetReachable[i],
      )
    )
      code += `\n  @builtin(${scope}_index) ${scope}Index : u32,`;
  }
  code += "\n) -> VertexOutput {\n  var output : VertexOutput;\n";
  if (tangentFrame)
    code += `  let a = node.model[0].xyz; let b = node.model[1].xyz; let c = node.model[2].xyz;
  let worldTangent = normalize((node.model * vec4<f32>(tangent.xyz,0.0)).xyz);
  let n = (cross(b,c)*normal.x + cross(c,a)*normal.y + cross(a,b)*normal.z)*sign(dot(a,cross(b,c)));
  let worldBitangent = normalize(cross(n,worldTangent)*tangent.w);
`;
  for (const name of fragmentAttributes) {
    code += `  output.${VARYING_NAMES[name]} = ${name};\n`;
  }
  for (const input of customVaryings) {
    const name = customInputName(input);
    code += `  output.${name} = ${name};\n`;
  }
  const offset = graph.positionOffset;
  if (
    graph.clipPosition !== undefined ||
    offset !== undefined ||
    analysis.varyingSources.length ||
    clipDistances.length
  ) {
    code += emitLocals(graph, context, analysis.offsetReachable, "vertex");
    for (const { source: id, mode } of analysis.varyingFields)
      code += `  output.${shaderVaryingName(id, mode)} = n${id};\n`;
  }
  if (hardwareClip)
    code += `  output.distances = array<f32, ${clipDistances.length}>(${clipDistances.map((id) => "n" + id).join(", ")});\n`;
  for (const [i, group] of clipGroups.entries()) {
    const values = group.map((id) => "n" + id);
    while (values.length < 4) values.push("1.0");
    code += `  output.clip${i} = vec4<f32>(${values.join(", ")});\n`;
  }
  const displaced =
    offset === undefined ? "position" : `(position + n${String(offset)})`;
  code +=
    graph.clipPosition !== undefined
      ? `  let clip = n${graph.clipPosition};\n`
      : `  let clip = node.viewProjection * node.model * vec4<f32>(${displaced}, 1.0);\n`;
  code +=
    "  // WebGL clip depth [-w, w] onto WebGPU's [0, w]; see wgpu-unlit.ts.\n";
  code += `  output.position = vec4<f32>(clip.x, clip.y, ${forwardClipZ}, clip.w);\n`;
  code += "  return output;\n}\n\n@fragment\nfn ";
  const facing = graph.nodes.some(
    (node, i) => node.kind === "faceDirection" && analysis.colorReachable[i],
  )
    ? ", @builtin(front_facing) frontFacing : bool"
    : "";
  code += `${FRAGMENT_ENTRY_POINT}(input : ${hardwareClip ? "FragmentInput" : "VertexOutput"}${facing}) -> @location(0) vec4<f32> {\n`;
  code += emitLocals(graph, context, analysis.colorReachable, "fragment");
  for (const i of clipGroups.keys())
    code += `  if (any(input.clip${i} < vec4<f32>(0.0))) { discard; }\n`;
  code += `  let c = n${String(graph.color)};\n`;
  // §57's opacity multiplies the graph's alpha — the family rule, packed per
  // draw into `params.x`.
  if (rule) {
    const source = rule.source === undefined ? "c.a" : `n${rule.source}`;
    code += `  var alpha = ${source} * node.params.x;\n`;
    if (rule.cutoff) {
      const cutoff = wgslNumber(rule.cutoff);
      code += rule.smooth
        ? `  alpha = smoothstep(${cutoff}, ${cutoff} + max(fwidth(alpha), 1e-8), alpha); if (alpha == 0.0) { discard; }\n`
        : `  if (alpha ${rule.discardEqual ? "<=" : "<"} ${cutoff}) { discard; }\n`;
    }
    if (rule.hash)
      code += "  if (alpha < hashThreshold(input.v_position)) { discard; }\n";
    code += `  return vec4<f32>(c.rgb, ${rule.opaque ? "1.0" : rule.source !== undefined ? "c.a * node.params.x" : "alpha"});\n}\n`;
  } else code += "  return vec4<f32>(c.rgb, c.a * node.params.x);\n}\n";

  return {
    domain: "surface",
    code,
    sourceMap: createShaderSourceMap(code),
    usesTime,
    uniforms: analysis.reflection.uniforms,
    textures,
    vertexStreams,
    customAttributes,
    storage,
    storageGroup,
    ...(shadowGroup === undefined ? {} : { shadowGroup }),
    ...(profileBuffer && { profileBuffer: true as const }),
    usesLights,
    lightsByteOffset,
    uniformSlots: total,
    blockBytes,
    blockGroup: NODE_SURFACE_BLOCK_GROUP,
    viewDimensions,
    sampleTypes,
    vertexTextures: textures.flatMap((name, index) =>
      graph.nodes.some(
        (node, i) =>
          (node.kind === "texture" || node.kind === "textureSize") &&
          node.name === name &&
          analysis.offsetReachable[i],
      )
        ? [index]
        : [],
    ),
    textureGroup: textures.length > 0 ? NODE_SURFACE_TEXTURE_GROUP : null,
  };
}

/** The `"screen"` half of {@link emitShaderGraphWgsl}. */
function emitScreen(
  graph: ShaderGraph,
  analysis: ShaderGraphAnalysis,
  usesTime: boolean,
  textures: readonly string[],
  slots: Record<string, number>,
  total: number,
  authoredTextures?: readonly string[],
  depthInput = false,
  sampleTypes?: readonly string[],
): EmittedWgslNodeShader {
  const usesScreenSize = graph.nodes.some(
    (n, i) =>
      analysis.colorReachable[i] &&
      (n.kind === "screenSize" || n.kind === "screenCoordinate"),
  );
  const usesViewport = graph.nodes.some(
    (node, i) => node.kind === "viewport" && analysis.colorReachable[i],
  );
  const usesScreenDPR = graph.nodes.some(
    (node, i) => analysis.colorReachable[i] && node.kind === "screenDPR",
  );
  const hasBlock =
    usesTime || total > 0 || usesScreenSize || usesViewport || usesScreenDPR;
  const blockBytes = hasBlock
    ? NODE_SCREEN_BLOCK_BASE_BYTES + (total + Number(usesViewport)) * 16
    : 0;
  const blockIndex = textures.length > 0 ? 1 : 0;
  const blockGroup = hasBlock ? blockIndex : null;
  const context: EmissionContext = {
    types: analysis.nodeTypes,
    uniformSlots: slots,
    domain: "screen",
    authoredTextures,
    depthInput,
    timeExpression: "node.params.x",
    defines: graph.defines,
  };
  const usesUv = attributesUsed(graph, analysis.colorReachable).length > 0;

  let code = materialXNoiseSource(graph, true, analysis.colorReachable);
  if (textures.length > 0) {
    code += emitTextureDeclarations(
      textures,
      NODE_SCREEN_TEXTURE_GROUP,
      depthInput,
      undefined,
      sampleTypes,
    );
    code += "\n";
  }
  if (hasBlock) {
    code += "struct NodeUniforms {\n  params : vec4<f32>,\n";
    if (total > 0) {
      code += `  u : array<vec4<f32>, ${String(total)}>,\n`;
    }
    if (usesViewport) code += "  viewport : vec4<f32>,\n";
    code += "};\n\n";
    code += `@group(${String(blockIndex)}) @binding(0) var<uniform> node : NodeUniforms;\n\n`;
  }
  code += "struct VertexOutput {\n";
  code += "  @builtin(position) position : vec4<f32>,\n";
  if (usesUv) {
    code += "  @location(0) v_uv : vec2<f32>,\n";
  }
  code += "};\n\n@vertex\nfn ";
  // The effect family's full-screen triangle, with §7a's coordinate: `v = 0`
  // is the **bottom** edge (clip `y = −1`), matching the GLSL screen vertex
  // stage — the flip a *sample* needs is applied at the sample (module
  // header), never to the coordinate itself.
  code += `${VERTEX_ENTRY_POINT}(@builtin(vertex_index) index : u32) -> VertexOutput {\n`;
  code += "  let corner = i32(index);\n";
  code += "  let x = f32(corner / 2) * 4.0 - 1.0;\n";
  code += "  let y = f32(corner & 1) * 4.0 - 1.0;\n";
  code += "  var output : VertexOutput;\n";
  code += "  output.position = vec4<f32>(x, y, 0.0, 1.0);\n";
  if (usesUv) {
    code += "  output.v_uv = vec2<f32>((x + 1.0) * 0.5, (y + 1.0) * 0.5);\n";
  }
  const colors = [graph.color, ...Object.values(graph.attachments ?? {})];
  let result = "@location(0) vec4<f32>";
  code += "  return output;\n}\n\n";
  if (colors.length > 1) {
    result = "FragmentOutputs";
    code +=
      "struct FragmentOutputs {\n" +
      colors.map((_, i) => `  @location(${i}) color${i}: vec4f,\n`).join("") +
      "};\n\n";
  }
  code += `@fragment\nfn ${FRAGMENT_ENTRY_POINT}(input : VertexOutput) -> ${result} {\n`;
  code += emitLocals(graph, context, analysis.colorReachable, "fragment");
  if (graph.coverage !== undefined)
    code += `  if (n${graph.coverage} <= 0.0) { discard; }\n`;
  const values = colors.map((id) => "n" + id).join(", ");
  code += `  return ${colors.length > 1 ? "FragmentOutputs(" + values + ")" : values};\n}\n`;

  return {
    domain: "screen",
    sampleTypes,
    ...(usesViewport && { usesViewport: true }),
    ...(usesScreenDPR && { usesScreenDPR: true }),
    code,
    sourceMap: createShaderSourceMap(code),
    usesTime,
    uniforms: analysis.reflection.uniforms,
    textures,
    vertexStreams: [],
    storage: [],
    storageGroup: null,
    usesLights: false,
    lightsByteOffset: -1,
    uniformSlots: total,
    blockBytes,
    blockGroup,
    textureGroup: textures.length > 0 ? NODE_SCREEN_TEXTURE_GROUP : null,
  };
}

/** All four colour channels writable (`GPUColorWrite.ALL`). */
const COLOR_WRITE_ALL = 0xf;

/** The dynamic-offset alignment node blocks stride at (`UNIFORM_STRIDE_BYTES`). */
const NODE_STRIDE_ALIGNMENT = 256;

/**
 * Scratch for texture-group resolution — `nodeTextureScratch`'s twin, one
 * flat array of interleaved (view, sampler) pairs so the cache comparison is
 * a single loop over one identity per slot (a paired-arrays comparison would
 * carry an unreachable second disjunct: a sampler never changes without its
 * view — the texture cache re-creates both on a version bump, and the target
 * cache's sampler is shared for its life).
 */
const pairScratch: object[] = [];

/** Scratch the light block is packed into before its prefix is copied. */
const lightScratch = new Float32Array(LIGHT_UNIFORM_STRIDE_FLOATS);

/** One uploaded storage buffer (§82): the GPU copy and the version it holds. */
interface StorageRecord {
  lastFrame: number;
  /** Cached padded CPU upload for vec3. Other element types already have native stride. */
  readonly padded?: ShaderStorageBuffer["data"];
  readonly gpu: GpuBuffer;
  version: number;
}

/** The shader's declared prefix, including WGSL array-stride padding. */
function storageBindingBytes(binding: ShaderStorageReflection): number {
  return (
    binding.count *
    shaderStorageStride(binding.type) *
    Float32Array.BYTES_PER_ELEMENT
  );
}

/** One material's cached storage bind group and the GPU buffers it spans. */
interface NodeStorageGroup {
  readonly layout: GpuBindGroupLayout;
  readonly sizes: readonly number[];
  readonly buffers: GpuBuffer[];
  readonly group: GpuBindGroup;
}

/** One material's (or effect's) cached texture bind group. */
interface NodeTextureGroup {
  layout: GpuBindGroupLayout;
  /** The interleaved (view, sampler) identities the group was built over. */
  keys: object[];
  group: GpuBindGroup;
}

/** The §57 state one node pipeline bakes in — the store's second key half. */
interface NodePipelineState {
  readonly instanceSlots?: number;
  readonly face?: number;
  readonly blend: WgpuPipelineDescriptor["blend"];
  readonly depthTest: WgpuDepthTest;
  readonly polygonOffset?: WgpuPipelineDescriptor["polygonOffset"];
  readonly depthWrite: boolean;
  readonly colorWrite: boolean;
  readonly topology: "triangle-list" | "line-list" | "point-list";
  readonly colorFormat: string;
  readonly extraFormats?: readonly string[];
  readonly depthFormat: string | null;
  readonly stencil: WgpuStencilDescriptor | null;
}

/** One compiled node program: module, layouts, and its pipeline map. */
interface NodeProgramRecord {
  readonly emitted: EmittedWgslNodeShader;
  readonly module: GpuShaderModule;
  /** Surface block stride: `blockBytes` aligned up to 256; `0` for screen. */
  readonly strideBytes: number;
  readonly pipelineLayout: GpuPipelineLayout;
  readonly storageLayout: GpuBindGroupLayout | null;
  readonly vertexLayouts: readonly GpuVertexBufferLayout[];
  /** Pipelines by {@link nodePipelineKey}. */
  readonly pipelines: Map<string, GpuRenderPipeline>;
  /** Which graphs still point at this record, held weakly. */
  readonly owners: WeakOwners;
  /** Surface: the group over the shared buffer; dropped on regrowth. */
  drawBindGroup: GpuBindGroup | null;
  profileBuffer?: GpuBuffer;
  /** Screen: this program's own block buffer, staging, and group. */
  screenBuffer: GpuBuffer | null;
  screenStaging: Float32Array | null;
  screenBindGroup: GpuBindGroup | null;
}

/** The canonical key for one pipeline's state — fixed order, total (§33). */
function nodePipelineKey(state: NodePipelineState): string {
  let key = [
    blendKey(state.blend),
    depthKey(state.depthTest),
    state.depthWrite ? "dw" : "-",
    state.colorWrite ? "cw" : "-",
    state.topology + (state.face ? "|face" + state.face : ""),
    state.extraFormats
      ? [state.colorFormat, ...state.extraFormats].join(",")
      : state.colorFormat,
    state.depthFormat ?? "-",
  ].join("|");
  key += biasKey(state.polygonOffset);
  if (state.instanceSlots) key += "|instances:" + state.instanceSlots;
  const stencil = state.stencil;
  if (stencil !== null) {
    key +=
      `|s:${stencil.func},${String(stencil.readMask)},` +
      `${String(stencil.writeMask)},${stencil.failOp},` +
      `${stencil.depthFailOp},${stencil.passOp}`;
  }
  return key;
}

/**
 * How many program records with no surviving graph the store keeps before it
 * looks for them. Content that keeps arriving with distinct graphs would
 * otherwise grow the device's module and pipeline count for the life of the
 * renderer.
 */
export const WGPU_NODE_PROGRAM_SLACK = 64;

/** Most asynchronous compiler diagnostics a store retains; older ones drop. */
export const MAXIMUM_RETAINED_COMPILATION_ERRORS = 32;

/**
 * One renderer's node pipeline store — the registry interface implemented
 * (`wgpu-node-registry.ts` owns each member's contract). Created per device
 * by the registered factory; forgotten on device loss, disposed with the
 * renderer.
 */
export class WgpuNodePipelineStore
  implements WgpuNodeMaterialPipelines, Disposable
{
  readonly #host: WgpuNodePipelineHost;

  /** Identity fast path plus the per-graph emission-failure latch (`null`). */
  readonly #screenLayouts = new Map<
    string,
    WeakMap<ShaderGraph, NodeProgramRecord | null>
  >();
  readonly #shadowGraphs = new WeakMap<ShaderGraph, NodeProgramRecord | null>();
  // Packed WGSL names uniform lanes by index. Byte-identical modules can bind different graph names.
  readonly #uniformsByGraph = new WeakMap<
    ShaderGraph,
    readonly ShaderUniformReflection[]
  >();
  readonly #byGraph = new WeakMap<ShaderGraph, NodeProgramRecord | null>();

  /** The structural cache: emitted WGSL → the one program record. */
  readonly #bySource = new Map<string, NodeProgramRecord>();

  readonly #sweep = new CacheSweepSchedule(WGPU_NODE_PROGRAM_SLACK);

  /** Block layouts by `${"d"|"s"}:${bytes}` (dynamic draw / static screen). */
  readonly #blockLayouts = new Map<string, GpuBindGroupLayout>();

  /** Texture-group layouts by pair count. */
  readonly #textureLayouts = new Map<string, GpuBindGroupLayout>();

  /** Storage-group layouts by buffer count (§82). */
  readonly #storageLayouts = new Map<string, GpuBindGroupLayout>();

  /** Named streams are scoped to geometry ownership and released on replacement. */
  readonly #customBuffers = new Map<
    NodeRenderItem["geometry"],
    Map<string, NamedStreamRecord>
  >();
  /** Referenced source versions can serve distinct objects sharing a geometry in a single submission. */
  readonly #referenceBuffers = new Map<
    NamedStreamRecord["source"],
    NamedStreamRecord[]
  >();
  readonly #retiredStreams = new Set<GpuBuffer>();
  #resourceFrame = 0;
  /** GPU copies of storage buffers, keyed by the application's buffer. */
  readonly #storageBuffers = new Map<ShaderStorageBuffer, StorageRecord>();

  readonly #storageScratch: GpuBuffer[] = [];

  /** Cached storage bind groups per material. */
  readonly #storageGroups = new WeakMap<object, NodeStorageGroup>();

  /** Cached texture bind groups per material / per graph effect. */
  readonly #textureGroups = new WeakMap<object, NodeTextureGroup>();

  /** The shared strided buffer surface draws offset into. Grows only. */
  #buffer: GpuBuffer | null = null;

  #staging = new Float32Array(0);

  #capacityBytes = 0;

  /** The frame's write cursor into the staging array, in bytes. */
  #cursorBytes = 0;

  /** Distinguishes the one-time warnings of distinct failed graphs. */
  #failureSerial = 0;

  readonly #compilationErrors: FourError[] = [];

  /** Asynchronous GPU compiler errors with graph provenance; authoring diagnostics. */
  get compilationErrors(): readonly FourError[] {
    return [...this.#compilationErrors];
  }

  #disposed = false;

  constructor(host: WgpuNodePipelineHost) {
    this.#host = host;
  }

  /** Distinct WGSL modules compiled so far. */
  get programCount(): number {
    return this.#bySource.size;
  }

  /** Whether {@link WgpuNodePipelineStore.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  #uploadStream(
    input: ShaderCustomAttribute,
    source: NamedStreamRecord["source"],
    existing?: NamedStreamRecord,
  ): NamedStreamRecord {
    const entry = existing ?? {
      source,
      gpu: this.#host.device.createBuffer({
        label: `fourJS:node-attribute:${input.name}`,
        size: source.array.length * 4,
        usage: GPU_BUFFER_USAGE.VERTEX | GPU_BUFFER_USAGE.COPY_DST,
      }),
      version: -1,
      lastFrame: -1,
      vertexColor: input.vertexColor,
    };
    if (entry.version !== source.version) {
      const version = source.version,
        ranges = source.uploadRangesSince?.(entry.version);
      if (ranges) {
        for (const { start, count } of ranges)
          this.#host.device.queue.writeBuffer(
            entry.gpu,
            start * 4,
            source.toFloat32(start, count),
          );
      } else
        this.#host.device.queue.writeBuffer(entry.gpu, 0, source.toFloat32());
      entry.version = version;
      source.onUpload?.();
    }
    entry.lastFrame = this.#resourceFrame;
    return entry;
  }

  beginFrame(
    items: readonly RenderItem[],
    viewCount: number,
    root?: SceneRoot,
  ): boolean {
    this.#cursorBytes = 0;
    if (this.#disposed) {
      return false;
    }
    // endFrame uploads uniforms before queue.submit. At the next beginFrame
    // the prior submission is complete on the CPU, so destroy() is safe even
    // if the GPU is still using a buffer. Keep the previous frame for reuse.
    this.#resourceFrame++;
    const previous = this.#resourceFrame - 1;
    this.#storageScratch.length = 0;
    for (const [source, entry] of this.#storageBuffers) {
      if (source.disposed || entry.lastFrame < previous) {
        entry.gpu.destroy();
        this.#storageBuffers.delete(source);
      }
    }
    for (const gpu of this.#retiredStreams) gpu.destroy();
    this.#retiredStreams.clear();
    for (const [source, entries] of this.#referenceBuffers) {
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i].lastFrame < previous) {
          entries[i].gpu.destroy();
          entries.splice(i, 1);
        }
      }
      if (!entries.length) this.#referenceBuffers.delete(source);
    }
    for (const [owner, inputs] of this.#customBuffers) {
      for (const [name, entry] of inputs) {
        if (
          (entry.lastFrame < previous && entry.pausedFrame !== previous) ||
          owner.disposed ||
          (entry.vertexColor
            ? resolveShaderVertexColor(owner, name)
            : owner.getAttribute(name)) !== entry.source
        ) {
          entry.gpu.destroy();
          inputs.delete(name);
        }
      }
      if (!inputs.size) this.#customBuffers.delete(owner);
    }
    let bytesPerView = 0;
    for (const item of items) {
      if (item.kind !== "node") {
        continue;
      }
      if (root) resolveNodeEnvironment(item.material, root);
      // `material.graph` is an application accessor on a structural double;
      // the renderer re-checks its own disposal after this call, and the
      // disposal check below keeps this store from allocating onto a dead
      // device if the accessor tore it down mid-scan.
      const record = this.#acquire(
        graphForTangentStream(item.material.graph, !!item.geometry.tangents),
      );
      if (record !== null && record.emitted.domain === "surface") {
        bytesPerView += record.strideBytes;
      }
    }
    if (bytesPerView === 0 || this.#disposed) {
      return false;
    }
    this.#growBuffer(bytesPerView * viewCount);
    return true;
  }

  draw(
    pass: GpuRenderPassEncoder,
    item: NodeRenderItem,
    frame: WgpuNodeFrameState,
    afterDraw?: () => void,
  ): number {
    if (this.#disposed) {
      return frame.stencilReference;
    }
    const material = item.material;
    const shadow =
      frame.shadowGroup &&
      item.receiveShadow &&
      material.reflection.directionalShadow;
    const graph = graphForTangentStream(
      material.graph,
      !!item.geometry.tangents,
    );
    const record = shadow
      ? this.#acquire(graph, undefined, false, true)
      : (this.#byGraph.get(graph) ?? null);
    // A latched or never-resolved graph, a `"screen"` graph on a renderable
    // (module header, draw-path divergence 2), or a frame that never sized
    // the buffer (a direct `draw` with no `beginFrame`): absence, not
    // approximation.
    const buffer = this.#buffer;
    if (
      record === null ||
      record.emitted.domain !== "surface" ||
      buffer === null
    ) {
      return frame.stencilReference;
    }

    // 1. Textures — resolved before anything is recorded (§61, §83; R-4's
    // feedback rule per sampled surface), exactly as the GL node arm orders
    // its skips.
    let textureGroup: GpuBindGroup | null = null;
    if (record.emitted.textures.length > 0) {
      textureGroup = this.#materialTextureGroup(
        material,
        record,
        frame.activeTarget,
      );
      if (textureGroup === null) {
        if (DEV) {
          devWarnOnce(
            `webgpu-node-texture:${material.id}`,
            `§60: node material "${material.id}" samples a texture that is ` +
              "unbound, disposed, or the surface being drawn into; its " +
              "draws are skipped (§83).",
          );
        }
        return frame.stencilReference;
      }
    }

    // 1b. Storage buffers (§82) — resolved and uploaded before anything is
    // recorded; an unbound or disposed buffer skips the draw.
    let storageGroup: GpuBindGroup | null = null;
    if (record.emitted.storage.length > 0) {
      storageGroup = this.#materialStorageGroup(material, record);
      if (storageGroup === null) {
        if (DEV) {
          devWarnOnce(
            `webgpu-node-storage:${material.id}`,
            `§82: node material "${material.id}" reads a storage buffer ` +
              "that is unbound or disposed; its draws are skipped.",
          );
        }
        return frame.stencilReference;
      }
    }

    // 2. Geometry — the shared cache's record, with the normal stream asked
    // for exactly when the graph reads it (the shaded arm's rule).
    const needsNormals = record.emitted.vertexStreams.includes("normal");
    const geometry = this.#host.geometries.acquire(item.geometry, needsNormals);
    if (geometry === null) {
      return frame.stencilReference;
    }
    for (const stream of record.emitted.vertexStreams) {
      if (this.#streamBuffer(geometry, stream) === null) {
        // GL leaves the location disabled and reads the default attribute; a
        // WebGPU pipeline must be given every buffer it declares (module
        // header, draw-path divergence 1).
        if (DEV) {
          devWarnOnce(
            `webgpu-node-stream:${material.id}`,
            `§60: node material "${material.id}" reads the "${stream}" ` +
              "vertex stream, which its geometry does not carry; on this " +
              "backend the draw is skipped (GL shades it with the default " +
              "attribute instead — a recorded divergence).",
          );
        }
        return frame.stencilReference;
      }
    }

    const customInputs = record.emitted.customAttributes ?? [];
    const limit = item.geometry.drawRange?.instanceCount;
    let instances =
      limit !== undefined && Number.isFinite(limit) ? limit : undefined;
    if (instances === 0) {
      // A temporary zero count does not detach these streams. Recreating a
      // buffer from the entire backing array would expose unpublished edits
      // outside the caller's dirty ranges. Preserve only existing inputs and
      // leave lastFrame unchanged since no command will bind them.
      const inputs = this.#customBuffers.get(item.geometry);
      if (inputs) {
        for (const input of customInputs) {
          const entry = inputs.get(input.name);
          if (entry) entry.pausedFrame = this.#resourceFrame;
        }
      }
      return frame.stencilReference;
    }
    // A single graph may draw both ordinary and instanced geometries. Each
    // inferred instance stream changes a vertex layout, never the shader.
    let instanceSlots = 0;
    const namedBuffers: GpuBuffer[] = [];
    for (const input of customInputs) {
      const reference = resolveShaderAttributeReference(item, input.name);
      if (reference === null) return frame.stencilReference;
      const source =
        reference ??
        (input.vertexColor
          ? resolveShaderVertexColor(item.geometry, input.name)
          : item.geometry.getAttribute(input.name));
      if (
        !source ||
        (source.rate !== input.rate &&
          !(
            source.rate === "instance" &&
            usesGeometryAttributeRate(item.material, input.name)
          )) ||
        source.itemSize !== CUSTOM_WIDTH[input.type] ||
        source.count === 0 ||
        (source.rate === "vertex" && source.count !== item.geometry.vertexCount)
      )
        return frame.stencilReference;
      if (source.rate === "instance") {
        if (input.rate !== source.rate)
          instanceSlots |=
            1 << (record.emitted.vertexStreams.length + namedBuffers.length);
        instances = Math.min(instances ?? source.count, source.count);
      }
      let entry: NamedStreamRecord;
      if (reference) {
        let versions = this.#referenceBuffers.get(source);
        if (!versions) {
          versions = [];
          this.#referenceBuffers.set(source, versions);
        }
        const found =
          versions.find((v) => v.version === source.version) ??
          versions.find((v) => v.lastFrame !== this.#resourceFrame);
        entry = this.#uploadStream(input, source, found);
        if (!found) versions.push(entry);
      } else {
        let inputs = this.#customBuffers.get(item.geometry);
        if (!inputs) {
          inputs = new Map<string, NamedStreamRecord>();
          this.#customBuffers.set(item.geometry, inputs);
        }
        let prior = inputs.get(input.name);
        if (
          prior &&
          (prior.source !== source ||
            (prior.lastFrame === this.#resourceFrame &&
              prior.version !== source.version))
        ) {
          if (prior.lastFrame === this.#resourceFrame)
            this.#retiredStreams.add(prior.gpu);
          else prior.gpu.destroy();
          prior = undefined;
        }
        entry = this.#uploadStream(input, source, prior);
        inputs.set(input.name, entry);
      }
      namedBuffers.push(entry.gpu);
    }

    // 3. Pipeline — §57's state as identity, the unlit arm's readings.
    const clip = item.clip ?? null;
    const stencilRecord = frame.frameStencil
      ? clip !== null
        ? clip.stencil
        : material.stencil
      : undefined;
    const pipeline = this.#pipelineFor(record, {
      instanceSlots,
      blend: materialBlend(material),
      polygonOffset: polygonBias(
        material.polygonOffset,
        geometry.topology,
        frame.depthFormat,
      ),
      depthTest:
        frame.depthFormat !== null &&
        !item.depthMode &&
        materialDepthTest(material),
      depthWrite:
        frame.depthFormat !== null &&
        !item.depthMode &&
        material.depthWrite !== false,
      colorWrite: material.colorWrite !== false,
      face: renderItemFace(item, frame.viewMirrored),
      topology: geometry.topology,
      colorFormat: frame.colorFormat,
      depthFormat: frame.depthFormat,
      stencil:
        stencilRecord === undefined ? null : stencilDescriptor(stencilRecord),
    });

    // 4. The uniform block — every byte of the stride written this frame
    // (§33: the staging array is reused, and an uploaded byte nobody wrote
    // is history).
    const cursor = this.#cursorBytes;
    const base = cursor / 4;
    const staging = this.#staging;
    for (let index = 0; index < 16; index += 1) {
      staging[base + index] = frame.viewProjection.elements[index];
      staging[base + 16 + index] = item.worldMatrix.elements[index];
    }
    staging[base + 32] = material.opacity ?? 1;
    staging[base + 33] = frame.renderTime;
    staging[base + 34] = frame.surfaceHeight ?? 0;
    staging[base + 35] = 0;
    let lane = base + 36;
    for (const uniform of this.#uniformsByGraph.get(graph)!) {
      lane = writeUniformLanes(
        staging,
        lane,
        uniform.type,
        material.getUniform(uniform.name),
      );
    }
    for (let index = lane; index < base + record.strideBytes / 4; index += 1) {
      staging[index] = 0;
    }
    if (record.emitted.usesLights) {
      // §68's block, packed by the renderer's own packer into scratch, whose
      // prefix (the `LightUniforms` members) is the node block's tail.
      const lights = frame.lights;
      const tail = base + record.emitted.lightsByteOffset / 4;
      if (lights === null) {
        staging.fill(0, tail, tail + LIGHT_UNIFORM_FLOATS);
      } else {
        writeLightUniforms(
          lightScratch,
          0,
          lights,
          frame.eyeX,
          frame.eyeY,
          frame.eyeZ,
        );
        for (let index = 0; index < LIGHT_UNIFORM_FLOATS; index += 1) {
          staging[tail + index] = lightScratch[index];
        }
      }
    }

    if (frame.fog)
      staging.set(frame.fog, base + record.emitted.blockBytes / 4 - 4);

    // 5. Record the draw.
    pass.setPipeline(pipeline);
    pass.setBindGroup(
      NODE_SURFACE_BLOCK_GROUP,
      this.#drawBindGroup(record, buffer),
      [cursor],
    );
    if (textureGroup !== null) {
      pass.setBindGroup(NODE_SURFACE_TEXTURE_GROUP, textureGroup);
    }
    if (storageGroup !== null) {
      pass.setBindGroup(record.emitted.storageGroup!, storageGroup);
    }
    if (record.emitted.shadowGroup !== undefined) {
      pass.setBindGroup(record.emitted.shadowGroup, frame.shadowGroup!, [
        frame.lightOffset!,
      ]);
    }
    let reference = frame.stencilReference;
    if (stencilRecord !== undefined) {
      reference = applyStencilReference(pass, reference, stencilRecord.ref);
    }
    let slot = 0;
    for (const stream of record.emitted.vertexStreams) {
      pass.setVertexBuffer(slot, this.#streamBuffer(geometry, stream));
      slot += 1;
    }
    for (const buffer of namedBuffers) pass.setVertexBuffer(slot++, buffer);
    const submitted = submitMeshDraw(
      pass,
      geometry,
      frame.statistics,
      instances,
      item,
    );
    this.#cursorBytes = cursor + record.strideBytes;
    if (submitted) afterDraw?.();
    return reference;
  }

  endFrame(): void {
    const buffer = this.#buffer;
    if (this.#cursorBytes === 0 || buffer === null || this.#disposed) {
      return;
    }
    this.#host.device.queue.writeBuffer(
      buffer,
      0,
      this.#staging,
      0,
      this.#cursorBytes / 4,
    );
    this.#cursorBytes = 0;
  }

  renderGraphEffect(
    effect: GraphEffect,
    source: WgpuCacheableRenderTarget,
    destination: WgpuCacheableRenderTarget | null,
    colorFormat: string,
    colorView: () => GpuTextureView,
    renderTime: number,
    statistics: RenderStatistics | null,
    rect?: EffectDestinationRect,
    destinationHeight?: number,
    destinationWidth?: number,
    pass?: EffectRenderPass,
    pixelRatio = 1,
  ): void {
    if (this.#disposed) {
      return;
    }
    const inputs = effect.textures;
    const authored =
      inputs &&
      Object.keys(inputs)
        .filter((name) => !isRenderTargetTexture(inputs[name]))
        .sort();
    const record = this.#acquire(effect.graph, authored, effect.sourceDepth);
    // A latched graph, or a `"surface"` graph reaching `renderEffect` past
    // `validateEffectRenderPass` (a hand-built pass): skipped, the module
    // header's divergence 2.
    if (record === null || record.emitted.domain !== "screen") {
      return;
    }
    const extra = pass && effectColorAttachments(pass);
    let additionalTargets: WgpuRenderTargetRecord[] | undefined;
    if (extra && pass) {
      if (effectAttachmentFeedback(pass, extra)) return;
      additionalTargets = [];
      for (const target of extra) {
        const record = this.#host.renderTargets.acquire(target);
        if (!record) return;
        additionalTargets.push(record);
      }
    }
    let textureGroup: GpuBindGroup | null = null;
    if (record.emitted.textures.length > 0) {
      textureGroup = this.#effectTextureGroup(
        effect,
        record,
        source,
        destination,
      );
      if (textureGroup === null) {
        return;
      }
    }
    const pipeline = this.#pipelineFor(record, {
      // §70: an effect replaces — no blend, no depth attachment at all.
      blend: "none",
      depthTest: false,
      depthWrite: false,
      colorWrite: true,
      topology: "triangle-list",
      colorFormat,
      ...(additionalTargets && {
        extraFormats: additionalTargets.map((t) => t.colorFormat),
      }),
      depthFormat: null,
      stencil: null,
    });
    // The block index doubles as the has-a-block discriminant: emission sets
    // it exactly when `blockBytes > 0`, so one branch serves both reads (an
    // index-and-group pair, rather than two nullables whose agreement would
    // be an unreachable re-check).
    const blockIndex = record.emitted.blockGroup;
    const blockBinding =
      blockIndex === null
        ? null
        : {
            index: blockIndex,
            group: this.#screenBlock(
              record,
              effect,
              renderTime,
              destination?.width ?? destinationWidth ?? 0,
              destination?.height ?? destinationHeight ?? 0,
              rect,
              pixelRatio,
            ),
          };

    const device = this.#host.device;
    const encoder = device.createCommandEncoder({ label: "fourJS:effect" });
    const renderPass = encoder.beginRenderPass({
      label: "fourJS:effect:graph",
      // "load", not "clear" — §70's replace contract, `wgpu-effect.ts`.
      colorAttachments: [
        targetColorAttachment(
          colorView(),
          destination
            ? this.#host.renderTargets.acquire(destination)?.multisampleView
            : undefined,
        ),
        ...(additionalTargets?.map((t) =>
          targetColorAttachment(t.colorView, t.multisampleView),
        ) ?? []),
      ],
    });
    // Legacy direct store callers supply only the Y-flip height. The public
    // renderer always supplies both destination dimensions.
    setEffectRegion(
      renderPass,
      rect,
      pass?.scissor,
      destination?.width ?? destinationWidth ?? source.width,
      destination?.height ?? destinationHeight ?? source.height,
    );
    renderPass.setPipeline(
      targetPipeline(device, pipeline, destination?.samples ?? 1),
    );
    if (textureGroup !== null) {
      renderPass.setBindGroup(NODE_SCREEN_TEXTURE_GROUP, textureGroup);
    }
    if (blockBinding !== null) {
      renderPass.setBindGroup(blockBinding.index, blockBinding.group);
    }
    renderPass.draw(EFFECT_PASS_VERTEX_COUNT);
    renderPass.end();
    device.queue.submit([encoder.finish()]);
    if (statistics !== null) {
      countDraw(statistics, true, EFFECT_PASS_VERTEX_COUNT);
    }
  }

  /**
   * Drops every reference **without destroying anything** — the device-loss
   * path (§61): the allocations belong to a device that no longer exists.
   */
  forget(): void {
    this.#screenLayouts.clear();
    this.#bySource.clear();
    this.#blockLayouts.clear();
    this.#textureLayouts.clear();
    this.#storageLayouts.clear();
    this.#customBuffers.clear();
    this.#referenceBuffers.clear();
    this.#retiredStreams.clear();
    this.#storageBuffers.clear();
    this.#storageScratch.length = 0;
    this.#buffer = null;
    this.#staging = new Float32Array(0);
    this.#capacityBytes = 0;
    this.#cursorBytes = 0;
    this.#disposed = true;
  }

  /** Destroys the store's buffers and drops everything else (§83). Idempotent. */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    for (const record of this.#bySource.values()) {
      record.screenBuffer?.destroy();
    }
    this.#buffer?.destroy();
    for (const inputs of this.#customBuffers.values()) {
      for (const entry of inputs.values()) entry.gpu.destroy();
    }
    for (const entries of this.#referenceBuffers.values())
      for (const entry of entries) entry.gpu.destroy();
    for (const gpu of this.#retiredStreams) gpu.destroy();
    for (const stored of this.#storageBuffers.values()) {
      stored.gpu.destroy();
    }
    this.forget();
  }

  /**
   * The program record for `graph`, compiling its module on first sight —
   * the RFC 0001 structural cache: identity fast path, then the emitted
   * source, then a fresh record. A malformed graph (a hand-built item or
   * pass that bypassed `NodeMaterial`/`validateEffectRenderPass`) is latched
   * `null` with one §85 warning; a WGSL *driver* refusal needs no latch
   * here — `createShaderModule` reports asynchronously through the device's
   * error scopes and the invalid pipeline draws nothing
   * (`wgpu-pipeline-cache.ts`'s recorded reading of the error model).
   */
  #acquire(
    graph: ShaderGraph,
    authored?: readonly string[],
    depthInput = false,
    directionalShadow = false,
  ): NodeProgramRecord | null {
    if (this.#disposed) {
      // A reentrant teardown inside an earlier item's `graph` accessor (the
      // pinned family): the rest of the scan must not compile modules onto a
      // device the application just released.
      return null;
    }
    let cache = directionalShadow ? this.#shadowGraphs : this.#byGraph;
    if (authored?.length || depthInput) {
      const key = (depthInput ? ":" : "") + (authored?.join(",") ?? "");
      cache = this.#screenLayouts.get(key) ?? new WeakMap();
      this.#screenLayouts.set(key, cache);
    }
    const cached = cache.get(graph);
    if (cached !== undefined) {
      return cached;
    }
    let emitted: EmittedWgslNodeShader;
    try {
      emitted = emitShaderGraphWgsl(
        graph,
        authored,
        depthInput,
        directionalShadow,
        this.#host.device.features?.has("clip-distances") === true,
      );
      const named = emitted.customAttributes?.length ?? 0;
      const limits = this.#host.device.limits;
      if (emitted.storage.length) {
        if (
          emitted.storage.some(
            (binding) =>
              storageBindingBytes(binding) >
              (limits?.maxStorageBufferBindingSize ?? Infinity),
          )
        )
          throw new RangeError(
            "Shader storage range exceeds the device binding size limit.",
          );
        const perStage = limits?.maxStorageBuffersPerShaderStage ?? 8;
        const vertexLimit = Math.min(
          perStage,
          limits?.maxStorageBuffersInVertexStage ?? perStage,
        );
        const fragmentLimit = Math.min(
          perStage,
          limits?.maxStorageBuffersInFragmentStage ?? perStage,
        );
        if (
          emitted.storage.filter((x) => x.stage !== "fragment").length >
            vertexLimit ||
          emitted.storage.filter((x) => x.stage !== "vertex").length >
            fragmentLimit
        )
          throw new RangeError(
            "Shader storage bindings exceed a device raster stage limit.",
          );
      }
      if (
        named &&
        (emitted.vertexStreams.length + named >
          (limits?.maxVertexBuffers ?? 8) ||
          named + 4 > (limits?.maxVertexAttributes ?? 16))
      ) {
        throw new RangeError(
          "Named vertex inputs exceed the device's vertex buffer or attribute limit.",
        );
      }
    } catch (error: unknown) {
      cache.set(graph, null);
      if (DEV) {
        this.#failureSerial += 1;
        devWarnOnce(
          `webgpu-node-material-failed:${String(this.#failureSerial)}`,
          "§60: a node-material graph failed to emit on this backend; its " +
            `draws are skipped (§61, §89). ${String(error)}`,
        );
      }
      return null;
    }
    this.#uniformsByGraph.set(graph, emitted.uniforms);
    const existing = this.#bySource.get(emitted.code);
    if (existing !== undefined) {
      cache.set(graph, existing);
      existing.owners.add(graph);
      return existing;
    }
    const record = this.#createRecord(emitted, depthInput);
    this.#bySource.set(emitted.code, record);
    cache.set(graph, record);
    record.owners.add(graph);
    if (this.#sweep.due(this.#bySource.size)) {
      this.#releaseUnowned();
    }
    return record;
  }

  /**
   * Drops the records no surviving graph points at. Only a collected graph
   * loses its record, so nothing a live material or effect draws with is
   * touched; a later graph emitting the same WGSL compiles it again. Modules,
   * layouts and pipelines have no `destroy()` and go with the record.
   */
  #releaseUnowned(): void {
    for (const [code, record] of this.#bySource) {
      if (!record.owners.live) {
        this.#bySource.delete(code);
        record.screenBuffer?.destroy();
      }
    }
    this.#sweep.swept(this.#bySource.size);
  }

  /** Builds one program record: module, layouts, empty pipeline map. */
  #createRecord(
    emitted: EmittedWgslNodeShader,
    depthInput = false,
  ): NodeProgramRecord {
    // The backend decorates runtime material programs; the standalone graph
    // compiler and its source maps retain their authored layout.
    if (emitted.domain === "surface") {
      const code = fogFragmentEntry(
        emitted.code.replace(
          /(struct NodeUniforms \{[\s\S]*?)\n\};/,
          "$1 sceneFog : vec4<f32>,\n};",
        ),
        "node.sceneFog",
      );
      emitted = {
        ...emitted,
        code,
        sourceMap: createShaderSourceMap(code),
        blockBytes: emitted.blockBytes + 16,
      };
    }
    const device = this.#host.device;
    const module = device.createShaderModule({
      label: `fourJS:node:${emitted.domain}`,
      code: cameraDepthShader(emitted.code, this.#host.reversedDepthBuffer),
    });
    this.#captureCompilationInfo(module, emitted);
    const groups: GpuBindGroupLayout[] = [];
    if (emitted.domain === "surface") {
      groups.push(
        this.#blockLayout(emitted.blockBytes, true, emitted.profileBuffer),
      );
      if (emitted.textureGroup !== null) {
        groups.push(
          this.#textureLayout(
            emitted.textures.length,
            -1,
            emitted.viewDimensions,
            emitted.vertexTextures,
            emitted.sampleTypes,
          ),
        );
      }
      if (emitted.storageGroup !== null) {
        groups.push(this.#storageLayout(emitted.storage));
      }
      if (emitted.shadowGroup !== undefined)
        groups.push(createShadowLightsBindGroupLayout(device));
    } else {
      if (emitted.textureGroup !== null) {
        groups.push(
          this.#textureLayout(
            emitted.textures.length,
            depthInput ? emitted.textures.indexOf("sourceDepth") : -1,
            undefined,
            undefined,
            emitted.sampleTypes,
          ),
        );
      }
      if (emitted.blockBytes > 0) {
        groups.push(this.#blockLayout(emitted.blockBytes, false));
      }
    }
    const pipelineLayout = device.createPipelineLayout({
      label: `fourJS:pipeline-layout:node:${emitted.domain}`,
      bindGroupLayouts: groups,
    });
    return {
      emitted,
      module,
      strideBytes:
        emitted.domain === "surface"
          ? Math.ceil(emitted.blockBytes / NODE_STRIDE_ALIGNMENT) *
            NODE_STRIDE_ALIGNMENT
          : 0,
      pipelineLayout,
      storageLayout:
        emitted.storageGroup === null ? null : groups[emitted.storageGroup],
      vertexLayouts: [
        ...emitted.vertexStreams.map((stream) => ATTRIBUTE_LAYOUTS[stream]),
        ...(emitted.customAttributes ?? []).map((input, index) =>
          customLayout(
            input,
            index + (emitted.vertexStreams.includes("uv1") ? 1 : 0),
          ),
        ),
      ],
      pipelines: new Map<string, GpuRenderPipeline>(),
      owners: new WeakOwners(),
      drawBindGroup: null,
      screenBuffer: null,
      screenStaging: null,
      screenBindGroup: null,
    };
  }

  /** The block layout for one size — dynamic per draw, static per effect. */
  #blockLayout(
    bytes: number,
    dynamic: boolean,
    profile = false,
  ): GpuBindGroupLayout {
    const key = `${dynamic ? "d" : "s"}:${String(bytes)}:${profile}`;
    const existing = this.#blockLayouts.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const layout = this.#host.device.createBindGroupLayout({
      label: `fourJS:node-uniforms:${key}`,
      entries: [
        ...(profile ? wgpuIes!.layout : []),
        {
          binding: 0,
          // The surface block feeds both stages (matrices in the vertex
          // stage, opacity/time/uniforms wherever the graph reads them); the
          // screen block is fragment arithmetic only.
          visibility: dynamic
            ? GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT
            : GPU_SHADER_STAGE.FRAGMENT,
          buffer: {
            type: "uniform",
            ...(dynamic ? { hasDynamicOffset: true } : {}),
            minBindingSize: bytes,
          },
        },
      ],
    });
    this.#blockLayouts.set(key, layout);
    return layout;
  }

  /** Bind group layouts are shared when each binding has identical raster visibility. */
  #storageLayout(
    bindings: readonly ShaderStorageReflection[],
  ): GpuBindGroupLayout {
    const key = bindings.map((binding) => binding.stage).join(",");
    const existing = this.#storageLayouts.get(key);
    if (existing) return existing;
    const entries = bindings.map(({ stage }, binding) => ({
      binding,
      visibility:
        stage === "vertex"
          ? GPU_SHADER_STAGE.VERTEX
          : stage === "fragment"
            ? GPU_SHADER_STAGE.FRAGMENT
            : GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
      buffer: { type: "read-only-storage" as const },
    }));
    const layout = this.#host.device.createBindGroupLayout({
      label: "fourJS:node-storage:" + key,
      entries,
    });
    this.#storageLayouts.set(key, layout);
    return layout;
  }

  /**
   * Resolves every storage buffer the program reads to its GPU copy —
   * allocating on first sight and re-uploading when the buffer's version
   * moved — and returns the material's bind group, or `null` when a buffer is
   * unbound or disposed. An earlier draw in this pass may still use the copy.
   */
  #materialStorageGroup(
    material: WgpuNodeItemMaterial,
    record: NodeProgramRecord,
  ): GpuBindGroup | null {
    const device = this.#host.device;
    const names = record.emitted.storage;
    const storageScratch = this.#storageScratch;
    for (let index = 0; index < names.length; index += 1) {
      const external = nodeStorage(device, material, names[index].name);
      if (external) {
        if (external.disposed) return null;
        storageScratch[index] = external.buffer;
        continue;
      }
      const bound = material.getStorage(names[index].name);
      if (bound === null || bound.disposed) return null;
      let stored = this.#storageBuffers.get(bound);
      if (stored === undefined) {
        const size = bound.count * shaderStorageStride(bound.type);
        stored = {
          ...(SHADER_VALUE_COMPONENTS[bound.type] === 3
            ? { padded: createShaderComponentArray(bound.type, size) }
            : {}),
          gpu: device.createBuffer({
            label: `fourJS:node-storage:${names[index].name}`,
            size: size * Float32Array.BYTES_PER_ELEMENT,
            usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
          }),
          version: 0,
          lastFrame: this.#resourceFrame,
        };
        this.#storageBuffers.set(bound, stored);
      }
      if (stored.version !== bound.version) {
        if (stored.padded) {
          for (let i = 0; i < bound.count; i++) {
            stored.padded[i * 4] = bound.data[i * 3];
            stored.padded[i * 4 + 1] = bound.data[i * 3 + 1];
            stored.padded[i * 4 + 2] = bound.data[i * 3 + 2];
          }
        }
        device.queue.writeBuffer(stored.gpu, 0, stored.padded ?? bound.data);
        stored.version = bound.version;
      }
      stored.lastFrame = this.#resourceFrame;
      storageScratch[index] = stored.gpu;
    }
    const cached = this.#storageGroups.get(material);
    if (
      cached !== undefined &&
      cached.layout === record.storageLayout &&
      cached.buffers.length === names.length
    ) {
      let same = true;
      for (let index = 0; index < names.length; index += 1) {
        if (
          cached.buffers[index] !== storageScratch[index] ||
          cached.sizes[index] !== storageBindingBytes(names[index])
        ) {
          same = false;
          break;
        }
      }
      if (same) {
        return cached.group;
      }
    }
    const entries: GpuBindGroupEntry[] = [];
    for (let index = 0; index < names.length; index += 1) {
      entries.push({
        binding: index,
        resource: {
          buffer: storageScratch[index],
          size: storageBindingBytes(names[index]),
        },
      });
    }
    const group = device.createBindGroup({
      label: "fourJS:node-storage",
      layout: record.storageLayout!,
      entries,
    });
    this.#storageGroups.set(material, {
      layout: record.storageLayout!,
      sizes: names.map(storageBindingBytes),
      buffers: storageScratch.slice(0, names.length),
      group,
    });
    return group;
  }

  /** The texture-group layout for one pair count — pairs at (2i, 2i + 1). */
  #textureLayout(
    count: number,
    depthIndex = -1,
    viewDimensions?: readonly string[],
    vertexTextures?: readonly number[],
    sampleTypes?: readonly string[],
  ): GpuBindGroupLayout {
    const key =
      count +
      ":" +
      depthIndex +
      ":" +
      (viewDimensions?.join(",") ?? "") +
      ":" +
      (vertexTextures?.join(",") ?? "") +
      ":" +
      (sampleTypes?.join(",") ?? "");
    const existing = this.#textureLayouts.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const entries = [];
    for (let index = 0; index < count; index += 1) {
      const visibility =
        GPU_SHADER_STAGE.FRAGMENT |
        (vertexTextures?.includes(index) ? GPU_SHADER_STAGE.VERTEX : 0);
      entries.push(
        {
          binding: index * 2,
          visibility,
          texture: {
            sampleType:
              index === depthIndex
                ? "depth"
                : (sampleTypes?.[index] ?? "float"),
            viewDimension: viewDimensions?.[index] ?? "2d",
          },
        },
        {
          binding: index * 2 + 1,
          visibility,
          sampler: { type: "filtering" },
        },
      );
    }
    const layout = this.#host.device.createBindGroupLayout({
      label: `fourJS:node-textures:${String(count)}`,
      entries,
    });
    this.#textureLayouts.set(key, layout);
    return layout;
  }

  /** Standard GPUShaderModule diagnostics are optional on minimal test contexts. */
  #captureCompilationInfo(
    module: GpuShaderModule,
    emitted: EmittedWgslNodeShader,
  ): void {
    const shader = module as {
      getCompilationInfo?: () => Promise<{
        messages: readonly {
          type: string;
          message: string;
          lineNum: number;
          linePos: number;
        }[];
      }>;
    };
    if (shader.getCompilationInfo === undefined) return;
    const getInfo = shader.getCompilationInfo.bind(module);
    void Promise.resolve()
      .then(getInfo)
      .then((info) => {
        if (this.#disposed) return;
        const errors = info.messages.filter(
          (message) => message.type === "error",
        );
        if (errors.length === 0) return;
        const messages = errors.map((message) => ({
          ...message,
          node: emitted.sourceMap.find(
            (location) => location.line === message.lineNum,
          ),
        }));
        const error = new FourError(
          "SHADER_COMPILATION_FAILED",
          "WebGPU node shader compilation failed.",
          {
            context: {
              source: emitted.code,
              sourceMap: emitted.sourceMap,
              messages,
            },
          },
        );
        this.#retainCompilationError(error);
        if (DEV) {
          this.#failureSerial += 1;
          devWarnOnce(
            `webgpu-node-compile:${String(this.#failureSerial)}`,
            `${error.message} ${JSON.stringify(messages)}`,
          );
        }
      })
      .catch((cause: unknown) => {
        if (!this.#disposed)
          this.#retainCompilationError(
            new FourError(
              "SHADER_COMPILATION_FAILED",
              "Unable to retrieve WebGPU node shader diagnostics.",
              {
                cause,
                context: { source: emitted.code, sourceMap: emitted.sourceMap },
              },
            ),
          );
      });
  }

  /**
   * Keeps the newest {@link MAXIMUM_RETAINED_COMPILATION_ERRORS} diagnostics.
   * Each carries a whole shader source, and content decides how many fail.
   */
  #retainCompilationError(error: FourError): void {
    const errors = this.#compilationErrors;
    errors.push(error);
    if (errors.length > MAXIMUM_RETAINED_COMPILATION_ERRORS) {
      errors.splice(0, errors.length - MAXIMUM_RETAINED_COMPILATION_ERRORS);
    }
  }

  /** The pipeline for one (program × state), created on first use. */
  #pipelineFor(
    record: NodeProgramRecord,
    state: NodePipelineState,
  ): GpuRenderPipeline {
    const key = nodePipelineKey(state);
    const existing = record.pipelines.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const blend = blendStateFor(state.blend);
    const mask = state.instanceSlots;
    const buffers = mask
      ? record.vertexLayouts.map((layout, i): GpuVertexBufferLayout =>
          mask & (1 << i) ? { ...layout, stepMode: "instance" } : layout,
        )
      : record.vertexLayouts;
    const pipeline = createTargetPipeline(this.#host.device, {
      label: `fourJS:node|${key}`,
      layout: record.pipelineLayout,
      vertex: {
        module: record.module,
        entryPoint: VERTEX_ENTRY_POINT,
        buffers,
      },
      fragment: {
        module: record.module,
        entryPoint: FRAGMENT_ENTRY_POINT,
        targets: [
          {
            format: state.colorFormat,
            ...(blend === undefined ? {} : { blend }),
            writeMask: state.colorWrite ? COLOR_WRITE_ALL : 0,
          },
          ...(state.extraFormats?.map((format) => ({
            format,
            writeMask: COLOR_WRITE_ALL,
          })) ?? []),
        ],
      },
      primitive: wgpuPrimitive(state.topology, state.face),
      ...(state.depthFormat === null
        ? {}
        : {
            depthStencil: {
              format: state.depthFormat,
              ...biasState(state.polygonOffset, this.#host.reversedDepthBuffer),
              depthWriteEnabled: state.depthWrite,
              depthCompare: depthCompareFor(
                state.depthTest,
                this.#host.reversedDepthBuffer,
              ),
              ...stencilStateFor(state.stencil),
            },
          }),
    });
    rememberPipeline(record.pipelines, key, pipeline);
    return pipeline;
  }

  /** Grows the shared strided buffer; drops the groups that pointed at it. */
  #growBuffer(totalBytes: number): void {
    if (totalBytes <= this.#capacityBytes) {
      return;
    }
    const capacity = Math.max(
      totalBytes,
      this.#capacityBytes * 2,
      4 * NODE_STRIDE_ALIGNMENT,
    );
    this.#buffer?.destroy();
    this.#buffer = this.#host.device.createBuffer({
      label: "fourJS:node-uniforms",
      size: capacity,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.#staging = new Float32Array(capacity / 4);
    this.#capacityBytes = capacity;
    for (const record of this.#bySource.values()) {
      record.drawBindGroup = null;
    }
  }

  /** The surface draw group over the shared buffer, rebuilt after regrowth. */
  #drawBindGroup(record: NodeProgramRecord, buffer: GpuBuffer): GpuBindGroup {
    const photo = record.emitted.profileBuffer
      ? wgpuIes!.nodeBuffer(this.#host.device)
      : undefined;
    if (photo !== record.profileBuffer) {
      record.profileBuffer = photo;
      record.drawBindGroup = null;
    }
    record.drawBindGroup ??= this.#host.device.createBindGroup({
      label: "fourJS:node-uniforms",
      layout: this.#blockLayout(
        record.emitted.blockBytes,
        true,
        record.emitted.profileBuffer,
      ),
      entries: [
        ...(photo ? [{ binding: 5, resource: { buffer: photo } }] : []),
        {
          binding: 0,
          resource: { buffer, offset: 0, size: record.emitted.blockBytes },
        },
      ],
    });
    return record.drawBindGroup;
  }

  /** The buffer backing one vertex stream, or `null` where the geometry lacks it. */
  #streamBuffer(
    geometry: {
      readonly positionBuffer: GpuBuffer;
      readonly normalBuffer: GpuBuffer | null;
      readonly uvBuffer: GpuBuffer | null;
      readonly uv1Buffer?: GpuBuffer | null;
      readonly tangentBuffer?: GpuBuffer | null;
      readonly colorBuffer: GpuBuffer | null;
    },
    stream: ShaderAttributeName,
  ): GpuBuffer | null {
    switch (stream) {
      case "position":
        return geometry.positionBuffer;
      case "normal":
        return geometry.normalBuffer;
      case "uv":
        return geometry.uvBuffer;
      case "tangent":
      case "worldTangent":
      case "worldBitangent":
        return geometry.tangentBuffer ?? null;
      case "uv1":
        return geometry.uv1Buffer ?? null;
      default:
        // "color" — the union's last member.
        return geometry.colorBuffer;
    }
  }

  /**
   * The texture bind group for one material's current bindings — cached per
   * material and rebuilt only when a resolved view or sampler changes (a
   * version bump re-creates the cache record, a rebind names a different
   * texture), so a steady-state frame allocates nothing. `null` skips the
   * draw: an unbound name, a disposed texture, or R-4's feedback loop.
   */
  #materialTextureGroup(
    material: WgpuNodeItemMaterial,
    record: NodeProgramRecord,
    activeTarget: WgpuCacheableRenderTarget | null,
  ): GpuBindGroup | null {
    const names = record.emitted.textures;
    for (let index = 0; index < names.length; index += 1) {
      const bound = material.getTexture(names[index]);
      if (bound === null) {
        return null;
      }
      if (
        !this.#resolveTexture(
          bound,
          activeTarget,
          index,
          record.emitted.sampleTypes?.[index],
        )
      ) {
        return null;
      }
    }
    return this.#textureGroup(
      material,
      names.length,
      -1,
      record.emitted.viewDimensions,
      record.emitted.vertexTextures,
      record.emitted.sampleTypes,
    );
  }

  /** Resolves one bound texture into the scratch pair at `index`. */
  #resolveTexture(
    bound: NonNullable<ReturnType<WgpuNodeItemMaterial["getTexture"]>>,
    activeTarget: WgpuCacheableRenderTarget | null,
    index: number,
    sampleType?: string,
  ): boolean {
    const renderTargets = this.#host.renderTargets;
    if (isRenderTargetTexture(bound)) {
      const target = bound.renderTarget;
      if (target === activeTarget) {
        return false;
      }
      const view = renderTargets.sampleView(target);
      if (view === null) {
        return false;
      }
      pairScratch[index * 2] = view;
      pairScratch[index * 2 + 1] = renderTargets.sampleSampler(target);
      return true;
    }
    if (
      bound.format === "rgba32float" &&
      sampleType !== "unfilterable-float" &&
      !this.#host.device.features?.has("float32-filterable")
    ) {
      return false;
    }
    const textureRecord = this.#host.textures.acquireResource(bound);
    if (textureRecord === null) {
      return false;
    }
    pairScratch[index * 2] = textureRecord.view;
    pairScratch[index * 2 + 1] = textureRecord.sampler;
    return true;
  }

  /** The bind-group entries over the current scratch pairs. */
  #textureBindGroupEntries(count: number): GpuBindGroupEntry[] {
    const entries: GpuBindGroupEntry[] = [];
    for (let index = 0; index < count; index += 1) {
      entries.push(
        { binding: index * 2, resource: pairScratch[index * 2] },
        { binding: index * 2 + 1, resource: pairScratch[index * 2 + 1] },
      );
    }
    return entries;
  }

  /** Whether `cached` was built over exactly the current scratch pairs. */
  #texturesUnchanged(cached: NodeTextureGroup, count: number): boolean {
    if (cached.keys.length !== count * 2) {
      return false;
    }
    for (let index = 0; index < count * 2; index += 1) {
      if (cached.keys[index] !== pairScratch[index]) {
        return false;
      }
    }
    return true;
  }

  /** Returns (building on change) `owner`'s group over the scratch pairs. */
  #textureGroup(
    owner: object,
    count: number,
    depthIndex = -1,
    viewDimensions?: readonly string[],
    vertexTextures?: readonly number[],
    sampleTypes?: readonly string[],
  ): GpuBindGroup {
    const layout = this.#textureLayout(
      count,
      depthIndex,
      viewDimensions,
      vertexTextures,
      sampleTypes,
    );
    const cached = this.#textureGroups.get(owner);
    if (
      cached !== undefined &&
      cached.layout === layout &&
      this.#texturesUnchanged(cached, count)
    ) {
      return cached.group;
    }
    const group = this.#host.device.createBindGroup({
      label: "fourJS:node-textures",
      layout,
      entries: this.#textureBindGroupEntries(count),
    });
    this.#textureGroups.set(owner, {
      layout,
      keys: pairScratch.slice(0, count * 2),
      group,
    });
    return group;
  }

  /**
   * The texture bind group for one §70 graph effect: `"source"` is the
   * pass's source target, every other name reads `effect.textures` — and
   * every resolved surface is feedback-checked against the destination
   * (R-4's rule per sampled surface, the GL arm's reading).
   */
  #effectTextureGroup(
    effect: GraphEffect,
    record: NodeProgramRecord,
    source: WgpuCacheableRenderTarget,
    destination: WgpuCacheableRenderTarget | null,
  ): GpuBindGroup | null {
    const renderTargets: WgpuRenderTargetCache = this.#host.renderTargets;
    const names = record.emitted.textures;
    for (let index = 0; index < names.length; index += 1) {
      const name = names[index];
      if (name === "source" || (name === "sourceDepth" && effect.sourceDepth)) {
        const view =
          name === "source"
            ? renderTargets.sampleView(source)
            : source.depthTexture && renderTargets.acquire(source)?.depthView;
        if (!view) return null;
        pairScratch[index * 2] = view;
        pairScratch[index * 2 + 1] = renderTargets.sampleSampler(source);
      } else {
        const input = effect.textures?.[name];
        if (
          !input ||
          (!isRenderTargetTexture(input) && input.dimension !== "2d") ||
          !this.#resolveTexture(
            input,
            destination,
            index,
            record.emitted.sampleTypes?.[index],
          )
        )
          return null;
      }
    }
    return this.#textureGroup(
      effect,
      names.length,
      effect.sourceDepth ? names.indexOf("sourceDepth") : -1,
      undefined,
      undefined,
      record.emitted.sampleTypes,
    );
  }

  /**
   * Packs and uploads one screen program's block — §9 render time in
   * `params.x`, the pass's uniform values (sorted by name, §33; unset names
   * read as zeros, GL's own initial value) — and returns its bind group.
   * Uploaded per call with `queue.writeBuffer`, before the submit that reads
   * it (queue order; the grade block's shape, one program wider).
   */
  #screenBlock(
    record: NodeProgramRecord,
    effect: GraphEffect,
    renderTime: number,
    width: number,
    height: number,
    rect?: EffectDestinationRect,
    pixelRatio = 1,
  ): GpuBindGroup {
    const device = this.#host.device;
    const emitted = record.emitted;
    record.screenBuffer ??= device.createBuffer({
      label: "fourJS:node-effect-uniforms",
      size: emitted.blockBytes,
      usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
    });
    record.screenStaging ??= new Float32Array(emitted.blockBytes / 4);
    const staging = record.screenStaging;
    staging.fill(0);
    staging[0] = renderTime;
    staging[1] = width;
    staging[2] = height;
    if (emitted.usesScreenDPR) {
      staging[3] = pixelRatio;
    }
    if (emitted.usesViewport)
      writeEffectViewport(staging, staging.length - 4, width, height, rect);
    const uniforms = effect.uniforms;
    if (uniforms !== undefined) {
      const uniformLayout = this.#uniformsByGraph.get(effect.graph)!;
      const slots = assignUniformSlots(uniformLayout).slots;
      const reflected = new Map(
        uniformLayout.map((uniform) => [uniform.name, uniform]),
      );
      // Sorted so the packed bytes are a function of the pass, not of a
      // record's key order (§33) — the GL graph-effect arm's rule.
      for (const name of Object.keys(uniforms).sort()) {
        const uniform = reflected.get(name);
        if (uniform === undefined) {
          // §61: unknown names were refused at `addPass`; a hand-built pass's
          // stray value is ignored, never a throw inside the frame.
          continue;
        }
        const value = uniforms[name];
        const lane = 4 + slots[uniform.name] * 4;
        if (typeof value === "number") {
          staging[lane] = value;
        } else {
          writeUniformLanes(staging, lane, uniform.type, value);
        }
      }
    }
    device.queue.writeBuffer(record.screenBuffer, 0, staging);
    record.screenBindGroup ??= device.createBindGroup({
      label: "fourJS:node-effect-uniforms",
      layout: this.#blockLayout(emitted.blockBytes, false),
      entries: [
        {
          binding: 0,
          resource: {
            buffer: record.screenBuffer,
            offset: 0,
            size: emitted.blockBytes,
          },
        },
      ],
    });
    return record.screenBindGroup;
  }
}

/**
 * Writes one uniform value into its `vec4` lanes (the all-`vec4` transport —
 * module header): scalars and vectors fill one lane, zero-padded; `mat3`
 * columns take a lane each, `w` written zero; `mat4` copies whole. Returns
 * the next free float index. Every lane byte is written (§33).
 */
function writeUniformLanes(
  staging: Float32Array,
  base: number,
  type: ShaderValueType,
  value: ArrayLike<number>,
): number {
  if (type === "mat3") {
    for (let column = 0; column < 3; column += 1) {
      staging[base + column * 4] = value[column * 3];
      staging[base + column * 4 + 1] = value[column * 3 + 1];
      staging[base + column * 4 + 2] = value[column * 3 + 2];
      staging[base + column * 4 + 3] = 0;
    }
    return base + 12;
  }
  if (type === "mat4") {
    for (let index = 0; index < 16; index += 1) {
      staging[base + index] = value[index];
    }
    return base + 16;
  }
  const components = SHADER_VALUE_COMPONENTS[type];
  for (let index = 0; index < 4; index += 1) {
    staging[base + index] = index < components ? value[index] : 0;
  }
  return base + 4;
}

/**
 * Opts this process's `WebgpuRenderer`s into §60 node materials and §70
 * `"graph"` effects (RFC 0001; WP-R1.9).
 *
 * ```ts
 * import { registerWebgpuNodeMaterialPipeline } from "@fourjs/render-webgpu";
 * registerWebgpuNodeMaterialPipeline();   // once, at application setup
 * ```
 *
 * Calling it is what links this module — the WGSL emitter and the pipeline
 * store — into the bundle; a build that never calls it carries none of it.
 * WGSL still compiles **lazily, per distinct graph, on each renderer's first
 * frame that needs one** — never here and never at renderer initialize — so
 * registration alone changes no device transcript. Idempotent; calling it
 * twice re-installs the same factory.
 */
export function registerWebgpuNodeMaterialPipeline(): void {
  setWebgpuNodeMaterialPipelineFactory({
    create(host: WgpuNodePipelineHost): WgpuNodeMaterialPipelines {
      return new WgpuNodePipelineStore(host);
    },
  });
}
