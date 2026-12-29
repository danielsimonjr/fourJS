/**
 * The shader graph (§60) — a backend-independent, JSON-serializable shader IR
 * (RFC 0001, accepted 2026-08-21; gap R-14).
 *
 * ## The unit of extension is a graph, not a source string
 *
 * Nothing in this module — or anywhere in the public surface — accepts GLSL
 * or WGSL text, at any tier. That is the RFC's whole argument, and §96's
 * requirement ("no arbitrary code execution from scene files; safe shader
 * boundaries") made binding by spec revision 1.11: a shader expressed as a
 * string is an opaque pass, and a shader expressed as a graph is a checkable
 * one. Every texture a graph samples is enumerable from the graph
 * ({@link analyzeShaderGraph}), which is what lets `RenderGraph.validate()`
 * run its feedback and ordering checks over a §70 graph effect exactly as it
 * runs them over a built-in one — the property a source string would destroy.
 *
 * ## Closed unions, closed on purpose
 *
 * {@link ShaderNode} is a closed discriminated union for exactly the reason
 * `ScreenEffect` and `RenderTargetFormat` are: an operator this repository has
 * not implemented must be a compile error, never a value a backend receives
 * and quietly drops. Widening the operator set is a versioned, reviewed act —
 * RFC 0001's deferred alternative E (a data-declared custom operator) is the
 * named follow-up, and until it lands the closed set *is* the §96 shader trust
 * boundary: shading is a graph of closed operators, and a scene document can
 * carry a picture but never a program.
 *
 * ## Where this lives, and why
 *
 * `@fourjs/materials` is the home §98 assigns ("material families, paints, node
 * materials"), and its §3.1 row is `core, math` — a pure data IR adds no
 * edge. Backends read the IR through the types and functions `@fourjs/render`
 * re-exports, so `@fourjs/render-webgl`'s frozen `core, math, render` row is
 * untouched (the same legality argument the §62 registry made).
 *
 * ## Determinism (§33)
 *
 * Everything here iterates `ShaderGraph.nodes` in array order — never
 * `Map`/`Set` enumeration order — so validation results, reflection order,
 * and the GLSL a backend emits from the same walk are pure functions of the
 * graph. That is what makes a backend's program cache keyable on the emitted
 * source and lets `tests/determinism/` pin the emission byte-for-byte.
 */

import { ShaderGraphError } from "./shader-diagnostics.js";

/** A node's identity inside one graph — its index in {@link ShaderGraph.nodes}. */
export type ShaderNodeId = number;

/** Signed, compile-time texel displacement. Array layers are never displaced. */
export type ShaderTextureOffset =
  readonly [number, number] | readonly [number, number, number];

/** Portable overrides for perspective-correct float and flat integer defaults. */
export type ShaderInterpolation = "flat" | "centroid";

/** The value shape flowing along an edge (§60 "reflection metadata"). */
export type ShaderFloatType =
  "float" | "vec2" | "vec3" | "vec4" | "mat2" | "mat3" | "mat4";

/** Exact 32-bit integer scalar and vector intermediates. */
export type ShaderIntegerType = "uint" | "int" | `${"i" | "u"}vec${2 | 3 | 4}`;
/** All types carried by a graph edge. */
export type ShaderValueType = ShaderFloatType | ShaderIntegerType;

/** A saved literal retains its input type. Boolean predicates use zero or one on graph edges. */
export type ShaderInputType = ShaderValueType | "bool";

/** Requested numeric precision. GLSL supports precision qualifiers and WGSL uses 32-bit values. */
export type ShaderPrecision = "low" | "medium" | "high";

/** Recognizes the integer graph types that require bit-preserving transport. */
export function isShaderIntegerType(type: string): type is ShaderIntegerType {
  if (type === "int" || type === "uint") return true;
  if (type.length !== 5) return false;
  const c0 = type.charCodeAt(0);
  if (c0 !== 105 && c0 !== 117) return false;
  const c4 = type.charCodeAt(4);
  return (
    type.charCodeAt(1) === 118 &&
    type.charCodeAt(2) === 101 &&
    type.charCodeAt(3) === 99 &&
    c4 >= 50 &&
    c4 <= 52
  );
}

const packedSignatures = {
  packHalf2x16: ["vec2", "uint"],
  packSnorm2x16: ["vec2", "uint"],
  packUnorm2x16: ["vec2", "uint"],
  packUnorm4x8: ["vec4", "uint"],
  packSnorm4x8: ["vec4", "uint"],
  unpackHalf2x16: ["uint", "vec2"],
  unpackSnorm2x16: ["uint", "vec2"],
  unpackUnorm2x16: ["uint", "vec2"],
  unpackSnorm4x8: ["uint", "vec4"],
  unpackUnorm4x8: ["uint", "vec4"],
  pack4xI8: ["ivec4", "uint"],
  pack4xI8Clamp: ["ivec4", "uint"],
  pack4xU8: ["uvec4", "uint"],
  pack4xU8Clamp: ["uvec4", "uint"],
  unpack4xI8: ["uint", "ivec4"],
  unpack4xU8: ["uint", "uvec4"],
  ivec2ToFloat: ["ivec2", "vec2"],
  uvec2ToFloat: ["uvec2", "vec2"],
  ivec3ToFloat: ["ivec3", "vec3"],
  uvec3ToFloat: ["uvec3", "vec3"],
  toInt: ["float", "int"],
  toUint: ["float", "uint"],
  toIvec2: ["vec2", "ivec2"],
  toUvec2: ["vec2", "uvec2"],
  toIvec3: ["vec3", "ivec3"],
  toUvec3: ["vec3", "uvec3"],
  toIvec4: ["vec4", "ivec4"],
  toUvec4: ["vec4", "uvec4"],
  ivec4ToFloat: ["ivec4", "vec4"],
  uvec4ToFloat: ["uvec4", "vec4"],
  intToFloat: ["int", "float"],
  uintToFloat: ["uint", "float"],
} as const;
/** Operations on packed words, typed lanes and explicit numeric conversions. */
export type ShaderPackedOp =
  keyof typeof packedSignatures | "dot4I8Packed" | "dot4U8Packed";

/**
 * Which stage inputs a graph may name (§60 "vertex attributes"), and therefore
 * which emitter validates it. `"surface"` graphs shade a `Renderable`;
 * `"screen"` graphs shade a §70 full-screen pass and have no geometry at all.
 */
export type ShaderDomain = "surface" | "screen";

/**
 * The four attributes a `"surface"` graph may read — exactly R-19's four fixed
 * vertex locations (0 position, 1 normal, 2 uv, 3 colour). §53's remaining
 * standard attributes (tangent, secondary uv, joints/weights, instance
 * transform) are unnameable until the packets that add them land — the same
 * closed-union staging, applied to the attribute set.
 *
 * In the `"screen"` domain only `"uv"` is nameable, and it means the pass's
 * own normalized coordinate — `0..1` across the destination surface. This is
 * a recorded deviation from RFC 0001 §5, which rejected every attribute in
 * the screen domain: without a coordinate the domain cannot express even a
 * copy, a full-screen pass *does* have a uv (the one varying its triangle
 * already interpolates), and "the surface parameterization of the thing being
 * shaded" is what `"uv"` means in both domains. `"position"`, `"normal"` and
 * `"color"` stay rejected there — there is no mesh.
 */
export type ShaderAttributeName =
  | "position"
  | "normal"
  | "uv"
  | "uv1"
  | "color"
  | "tangent"
  | "worldTangent"
  | "worldBitangent";

/** Type and input stepping for an application-defined numeric surface input. */
export interface ShaderCustomAttribute {
  /** A vertex color set accepts RGB or RGBA and defaults to opaque white when absent. */
  readonly vertexColor?: true;
  readonly name: string;
  readonly type: "float" | "vec2" | "vec3" | "vec4";
  readonly rate: "vertex" | "instance";
}

/**
 * The unary operators (§60), closed — see the module header.
 *
 * The angle operation returns atan2(y, x) of a vec2 in radians. Componentwise
 * scalar operations preserve the width of vector operands on both GPU backends.
 */
const unaryOperators = [
  "transpose",
  "inverse",
  "determinant",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "countLeadingZeros",
  "countTrailingZeros",
  "countOneBits",
  "bitNot",
  "atan",
  "sinh",
  "cosh",
  "tanh",
  "asinh",
  "acosh",
  "atanh",
  "abs",
  "sign",
  "floor",
  "ceil",
  "trunc",
  "round",
  "fract",
  "sqrt",
  "exp",
  "exp2",
  "log",
  "log2",
  "radians",
  "degrees",
  "normalize",
  "negate",
  "saturate",
  "length",
  "angle",
  "dFdx",
  "dFdy",
  "fwidth",
] as const;

/** Scalar and vector operations supported by native shader graphs. */
export type ShaderUnaryOp =
  (typeof unaryOperators)[number] | keyof typeof packedSignatures;

/** Scalar comparisons produce numeric predicates for runtime selection. */
export type ShaderComparisonOp = "<" | "<=" | ">" | ">=" | "==" | "!=";

/** Identifies binary operations that compare two scalar values. */
export function isShaderComparison(op: string): op is ShaderComparisonOp {
  return ["<", "<=", ">", ">=", "==", "!="].includes(op);
}

/**
 * The binary operators (§60), closed. `"step"`'s left operand is the edge and
 * its right the value, matching GLSL's `step(edge, x)`.
 */
export type ShaderBinaryOp =
  | ShaderComparisonOp
  | "bitAnd"
  | "bitOr"
  | "bitXor"
  | "shiftLeft"
  | "shiftRight"
  | "dot4I8Packed"
  | "dot4U8Packed"
  | "add"
  | "subtract"
  | "multiply"
  | "divide"
  | "min"
  | "max"
  | "dot"
  | "distance"
  | "cross"
  | "reflect"
  | "step"
  | "pow"
  | "mod"
  | "atan2";

/** Three-input shader builtins supported on both native backends. */
export type ShaderTernaryOp =
  "clamp" | "smoothstep" | "refract" | "faceForward" | "choose";

/**
 * One operator, as a closed discriminated union — closed for exactly the
 * reason the module header gives. Every reference is a {@link ShaderNodeId}
 * that must point at an **earlier** node (`id < index`), which is what makes
 * every well-formed graph acyclic by construction and lets a backend emit it
 * in one forward pass (§33).
 */
export type ShaderNode =
  | {
      readonly kind: "constant";
      readonly type: ShaderInputType;
      readonly precision?: ShaderPrecision;
      readonly value: readonly number[];
    }
  | {
      readonly kind: "uniform";
      readonly type: ShaderFloatType;
      readonly precision?: ShaderPrecision;
      readonly name: string;
    }
  | {
      readonly kind: "textureSize";
      readonly name: string;
      readonly dimension?: ShaderTextureReflection["dimension"];
      readonly level: ShaderNodeId;
    }
  | { readonly kind: "attribute"; readonly name: ShaderAttributeName }
  | ({ readonly kind: "customAttribute" } & ShaderCustomAttribute)
  | {
      readonly kind: "texture";
      readonly integer?: "sint" | "uint";
      /** Read one unfiltered texel at integer coordinates and an explicit mip level. */
      readonly load?: true;
      /** Channel to gather from the four neighboring base-level texels. */
      readonly gather?: 0 | 1 | 2 | 3;
      readonly offset?: ShaderTextureOffset;
      readonly dimension?: ShaderTextureReflection["dimension"];
      readonly name: string;
      readonly uv: ShaderNodeId;
      readonly level?: ShaderNodeId;
      readonly bias?: ShaderNodeId;
      readonly grad?: readonly [ShaderNodeId, ShaderNodeId];
    }
  | {
      readonly kind: "materialXNoise";
      readonly field: "perlin" | "cell" | "fractal" | "worley";
      readonly channels: 1 | 2 | 3 | 4;
      readonly position: ShaderNodeId;
      readonly parameters: readonly ShaderNodeId[];
    }
  /** Projects an object-space position and normal onto a view-oriented capture sphere. */
  | {
      readonly kind: "matcapUv";
      /** Skip the model normal transform for a world-space shading normal. */
      readonly worldNormal?: true;
      readonly position: ShaderNodeId;
      readonly normal: ShaderNodeId;
      readonly eye: ShaderNodeId;
    }
  | {
      readonly kind: "lightProfile";
      readonly slot: ShaderNodeId;
      readonly position: ShaderNodeId;
    }
  | {
      readonly kind: "lightShadow";
      readonly slot: ShaderNodeId;
      readonly position: ShaderNodeId;
      readonly normal: ShaderNodeId;
    }
  | {
      readonly kind: "directionalShadow";
      /** Visible directional ordinal in traversal order. Omitted selects the primary light. */
      readonly lightIndex?: number;
      readonly position: ShaderNodeId;
      readonly normal: ShaderNodeId;
    }
  | { readonly kind: "modelViewProjection" | "modelMatrix" | "viewProjection" }
  | {
      readonly kind:
        | "faceDirection"
        | "time"
        | "fragmentPixel"
        | "pointUV"
        | "viewport"
        | "screenCoordinate"
        | "screenSize"
        | "screenDPR"
        | "fragmentDepth";
    }
  | {
      readonly kind: "bitcast";
      readonly type: ShaderValueType;
      readonly source: ShaderNodeId;
    }
  | {
      readonly kind: "arrayElement";
      readonly elements: readonly ShaderNodeId[];
      readonly index: ShaderNodeId;
    }
  | { readonly kind: "meshIndex"; readonly scope: "vertex" | "instance" }
  | {
      readonly kind: "interpolate";
      readonly source: ShaderNodeId;
      readonly mode?: ShaderInterpolation;
    }
  | {
      readonly kind: "compose";
      readonly type: ShaderValueType;
      readonly parts: readonly ShaderNodeId[];
    }
  | {
      readonly kind: "swizzle";
      readonly source: ShaderNodeId;
      readonly pattern: string;
    }
  | {
      readonly kind: "unary";
      readonly op: ShaderUnaryOp;
      readonly source: ShaderNodeId;
    }
  | {
      readonly kind: "binary";
      readonly op: ShaderBinaryOp;
      readonly left: ShaderNodeId;
      readonly right: ShaderNodeId;
    }
  | {
      readonly kind: "ternary";
      readonly op: ShaderTernaryOp;
      readonly inputs: readonly [ShaderNodeId, ShaderNodeId, ShaderNodeId];
    }
  | {
      readonly kind: "mix";
      readonly a: ShaderNodeId;
      readonly b: ShaderNodeId;
      readonly t: ShaderNodeId;
    }
  | {
      /**
       * A read-only storage buffer element (§82; RFC 0001 addendum, accepted
       * 2026-11-04): `name` binds a `ShaderStorageBuffer` of `count` elements
       * of `type`; `index` is a float node, floored and clamped into
       * `[0, count - 1]` at the read. Vertex and fragment stages of the surface domain.
       */
      readonly kind: "storage";
      readonly name: string;
      readonly type: ShaderStorageElementType;
      readonly count: number;
      /** Sum the first floor(index) elements, bounded by count. Omit for a single element read. */
      readonly reduction?: "sum";
      /** Find the first element equal to this node within the prefix of length index. */
      readonly find?: ShaderNodeId;
      readonly index: ShaderNodeId;
    }
  | {
      /**
       * Compile-time conditional: resolves to `then` when the graph's named
       * boolean define is true and to `otherwise` otherwise. The dead branch
       * is never emitted and reserves no resources.
       */
      readonly kind: "select";
      readonly define: string;
      readonly then: ShaderNodeId;
      readonly otherwise: ShaderNodeId;
    }
  | {
      /**
       * A member of the renderer's light block (§68), bound automatically —
       * the graph declares no uniform. Array members need `index`, a float
       * node clamped into `[0, SHADER_LIGHT_SLOTS - 1]`. Fragment stage,
       * surface domain only.
       */
      readonly kind: "light";
      readonly member: ShaderLightMember;
      readonly index?: ShaderNodeId;
    };

/** Numeric scalar and vector elements a storage node may read. */
export type ShaderStorageElementType =
  "float" | "vec2" | "vec3" | "vec4" | ShaderIntegerType;

/** Recognizes scalar and vector types in serialized storage declarations. */
export function isShaderStorageElementType(
  type: unknown,
): type is ShaderStorageElementType {
  return (
    typeof type === "string" &&
    Object.hasOwn(SHADER_VALUE_COMPONENTS, type) &&
    !type.startsWith("mat")
  );
}

/** Storage-array stride in 32-bit words, including the WGSL alignment of a vec3 element. */
export function shaderStorageStride(type: ShaderStorageElementType): number {
  const components = SHADER_VALUE_COMPONENTS[type];
  return components === 3 ? 4 : components;
}

/** Scalar members of the light family and their types. */
export type ShaderLightScalarMember =
  | "ambient"
  | "directionalDirection"
  | "directionalColor"
  | "cameraPosition"
  | "punctualCount";

/** Array members of the light family (indexed by a float node). */
export type ShaderLightArrayMember =
  | "punctualPosition"
  | "punctualColor"
  | "punctualDirection"
  | "punctualParams"
  | "punctualDecay";

/** Every member the `"lights"` input family exposes. */
export type ShaderLightMember =
  ShaderLightScalarMember | ShaderLightArrayMember;

/**
 * A validated graph: nodes in insertion order (§33), plus its two outputs.
 *
 * `time` nodes read §9 **render** time, never simulation time: a graph is a
 * rendering artefact, and §42/§43's "render interpolation never feeds back
 * into physics state" means nothing downstream of a shader may become
 * simulation input. Backends receive the current render time from the
 * application (see `WebglRenderer.renderTime`).
 */
export interface ShaderGraph {
  /** Fragment alpha discard rules. Coverage uses the graph alpha multiplied by material opacity. */
  readonly alphaDiscard?: {
    /** Optional float coverage node. Uses material opacity for the test and preserves the original output alpha. */
    readonly source?: ShaderNodeId;
    readonly cutoff?: number;
    /** Include equality in the hard cutoff test, as in r187 NodeMaterial. */
    readonly discardEqual?: boolean;
    readonly hash?: boolean;
    readonly smooth?: boolean;
    readonly opaque?: boolean;
  };
  /** Opt-in padded std140 on WebGL; WebGPU already transports uniforms in a block. */
  readonly uniformTransport?: "individual" | "std140";
  readonly domain: ShaderDomain;
  readonly nodes: readonly ShaderNode[];
  /**
   * Named boolean compile-time defines that `"select"` nodes read. A select
   * whose define is absent here resolves to `false`. Backends emit only the
   * live branch, so two define sets yielding identical source share one
   * compiled program. See {@link specializeShaderGraph}.
   */
  readonly defines?: Readonly<Record<string, boolean>>;
  /** `vec4`, required. The fragment result, in the domain's colour space (§60a). */
  readonly color: ShaderNodeId;
  /** Extra screen-pass color outputs in declaration order. Location zero is always the primary color. */
  readonly attachments?: Readonly<Record<string, ShaderNodeId>>;
  /** Optional fragment coverage. Fragments with a nonpositive value leave the destination unchanged. */
  readonly coverage?: ShaderNodeId;
  /**
   * `vec3` object-space displacement added to `position`, or `undefined`.
   * `"screen"` graphs must omit it — a full-screen pass has no vertices to
   * move. A displacement is **not** a transform: §42's authority model is
   * untouched, nothing tells the physics world, and by decision (RFC 0001 Q4)
   * no §85 warning is raised when a displacing material sits on a collider.
   */
  readonly positionOffset?: ShaderNodeId;
  /** Optional homogeneous clip-space vertex output. Mutually exclusive with positionOffset. */
  readonly clipPosition?: ShaderNodeId;
  /** Signed vertex distances to up to eight user clipping planes. The visible portion of the primitive has nonnegative distances. */
  readonly clipDistances?: readonly ShaderNodeId[];
}

/** One uniform a compiled shader exposes (§60 "reflection metadata"). */
export interface ShaderUniformReflection {
  readonly precision?: ShaderPrecision;
  readonly name: string;
  readonly type: ShaderFloatType;
}

/** One sampler a compiled shader exposes (§60 "textures and samplers"). */
export interface ShaderTextureReflection {
  readonly integer?: "sint" | "uint";
  readonly dimension?: "2d" | "cube" | "array" | "3d";
  readonly name: string;
}

/**
 * What a compiled graph binds (§60 "reflection metadata") — derived from the
 * graph alone, before any backend exists, in first-appearance node order
 * (§33). Only nodes **reachable** from the graph's outputs appear: a dead
 * uniform is never declared by an emitter, so reflecting it would promise a
 * binding no program has.
 */
export interface ShaderReflection {
  readonly uniforms: readonly ShaderUniformReflection[];
  readonly textures: readonly ShaderTextureReflection[];
  readonly attributes: readonly ShaderAttributeName[];
  /** Named numeric inputs reachable from surface outputs, ordered by first declaration. */
  readonly customAttributes?: readonly ShaderCustomAttribute[];
  /** Storage buffers the live graph reads, first-appearance order (§82). */
  readonly storage: readonly ShaderStorageReflection[];
  /** Light-block members the live graph reads, first-appearance order (§68). */
  readonly lights: readonly ShaderLightMember[];
  /** Whether the fragment output samples the active directional shadow. */
  readonly directionalShadow?: true;
  /** The fragment stage samples the angular distribution of a positional light. */
  readonly lightProfile?: true;
}

/** One storage buffer a compiled shader reads (§82). */
export interface ShaderStorageReflection {
  /** Raster stages that read this binding in the specialized graph. */
  readonly stage: "vertex" | "fragment" | "both";
  readonly name: string;
  readonly type: ShaderStorageElementType;
  /** The compile-time element bound reads are clamped to. */
  readonly count: number;
}

/**
 * Everything {@link analyzeShaderGraph} learns in one validated walk — the
 * reflection, each node's value type, and which nodes each output reaches
 * (index-aligned with {@link ShaderGraph.nodes}). Backends use the masks for
 * dead-node elimination — the **only** transform RFC 0001 permits an MVP
 * compiler (reassociating float expressions changes pixels, and §92's
 * pixel-golden tier would then be gated on a compiler's mood).
 */
export interface ShaderGraphAnalysis {
  readonly reflection: ShaderReflection;
  readonly nodeTypes: readonly ShaderValueType[];
  readonly colorReachable: readonly boolean[];
  /** Inputs evaluated in the vertex shader for displacement or interpolated values. */
  readonly offsetReachable: readonly boolean[];
  /** Vertex results interpolated into the fragment stage, in graph order. */
  readonly varyingSources: readonly number[];
  /** Distinct stage crossings. One vertex result can feed multiple sampling modes. */
  readonly varyingFields: readonly {
    readonly source: ShaderNodeId;
    readonly mode: ShaderInterpolation | undefined;
  }[];
}

/**
 * The most nodes a graph may carry — a §96 input bound (a graph is JSON a
 * scene document may some day carry) and a §85 sanity limit, far above any
 * authored shader's size.
 */
export const MAX_SHADER_GRAPH_NODES = 1024;

/**
 * The most distinct samplers a graph may bind. Eight, well inside WebGL 2's
 * guaranteed sixteen fragment texture units, leaving the backend's fixed
 * units (the albedo map's 0, the §69 shadow map's 1) untouched.
 */
export const MAX_SHADER_GRAPH_TEXTURES = 8;

/** The most distinct storage buffers a graph may read (§82). */
export const MAX_SHADER_GRAPH_STORAGE = 4;

/** The most elements one storage node may declare. */
export const MAX_SHADER_STORAGE_COUNT = 65536;

/** The most named defines a graph may carry. */
export const MAX_SHADER_GRAPH_DEFINES = 32;

/** Positional slots for point, spot and rectangle lights. Pinned to the renderer’s MAX_PUNCTUAL_LIGHTS by its light packing test. */
export const SHADER_POSITIONAL_LIGHT_SLOTS = 8;

/**
 * Slots in the light block's punctual arrays — equal to the renderer's
 * `MAX_LIGHT_SLOTS` (`@fourjs/render`; pinned by a render-webgpu test, since
 * materials cannot import render).
 */
export const SHADER_LIGHT_SLOTS = 11;

/** Value types of the scalar light members. */
export const SHADER_LIGHT_SCALAR_TYPES: Readonly<
  Record<ShaderLightScalarMember, ShaderValueType>
> = Object.freeze({
  ambient: "vec3",
  directionalDirection: "vec3",
  directionalColor: "vec3",
  cameraPosition: "vec3",
  punctualCount: "float",
});

/** Value types of the array light members. */
export const SHADER_LIGHT_ARRAY_TYPES: Readonly<
  Record<ShaderLightArrayMember, ShaderValueType>
> = Object.freeze({
  punctualDecay: "float",
  punctualPosition: "vec3",
  punctualColor: "vec3",
  punctualDirection: "vec3",
  punctualParams: "vec4",
});

/** Components per {@link ShaderValueType} — the arity table everything shares. */
export const SHADER_VALUE_COMPONENTS: Readonly<
  Record<ShaderValueType, number>
> = Object.freeze({
  uint: 1,
  int: 1,
  ivec2: 2,
  uvec2: 2,
  ivec3: 3,
  uvec3: 3,
  ivec4: 4,
  uvec4: 4,
  float: 1,
  vec2: 2,
  vec3: 3,
  vec4: 4,
  mat2: 4,
  mat3: 9,
  mat4: 16,
});

/** The attribute types of {@link ShaderAttributeName} — R-19's four streams. */
export const SHADER_ATTRIBUTE_TYPES: Readonly<
  Record<ShaderAttributeName, ShaderValueType>
> = Object.freeze({
  position: "vec3",
  normal: "vec3",
  uv: "vec2",
  uv1: "vec2",
  tangent: "vec4",
  worldTangent: "vec3",
  worldBitangent: "vec3",
  color: "vec4",
});

/**
 * Names a uniform or a sampler may carry: an identifier that survives the
 * emitter's `u_`/`s_` prefixing on every backend. Leading underscores and
 * double underscores are refused because GLSL reserves identifiers containing
 * `__`, and the prefix would manufacture one.
 */
const IDENTIFIER_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

/** A swizzle pattern: one to four components of `xyzw`. */
const SWIZZLE_PATTERN = /^[xyzw]{1,4}$/;

/** The component index each swizzle letter selects. */
const SWIZZLE_INDEX: Readonly<Record<string, number>> =
  /* @__PURE__ */ Object.freeze({
    x: 0,
    y: 1,
    z: 2,
    w: 3,
  });

/** Is `type` a float or a vector (the componentwise family)? */
function isScalarOrVector(type: ShaderValueType): boolean {
  return type === "float" || isVector(type);
}

/** Is `type` a vector? */
function isVector(type: ShaderValueType): boolean {
  return type === "vec2" || type === "vec3" || type === "vec4";
}

/** The result type of a swizzle, by pattern length (1-based at index 0). */
const SWIZZLE_RESULT_TYPES: readonly ShaderValueType[] = [
  "float",
  "vec2",
  "vec3",
  "vec4",
];

/** §85's refusal, uniformly cited. */
function refuse(index: number | null, detail: string): never {
  const where =
    index === null ? "ShaderGraph" : `ShaderGraph node ${String(index)}`;
  throw new ShaderGraphError(
    `${where}: ${detail} (§60, §85; RFC 0001).`,
    index,
  );
}

/** Checks one node reference: an integer pointing at an earlier node. */
function requireReference(id: ShaderNodeId, index: number, what: string): void {
  if (!Number.isInteger(id) || id < 0 || id >= index) {
    refuse(
      index,
      `${what} must reference an earlier node (an integer in [0, ${String(
        index,
      )})); got ${String(id)}`,
    );
  }
}

/**
 * Calls `visit` with every node id `node` references, in declaration order
 * (§33). The second argument names the field, and the third gives the index
 * within an array field. Exported because the emitter's reachability walk and this module's
 * validation must agree on what "references" means, and one function cannot
 * drift from itself.
 */
export function forEachShaderNodeReference(
  node: ShaderNode,
  visit: (id: ShaderNodeId, field: string, element?: number) => void,
): void {
  switch (node.kind) {
    case "lightProfile":
      visit(node.slot, "slot");
      visit(node.position, "position");
      return;
    case "lightShadow":
      visit(node.slot, "slot");
      visit(node.position, "position");
      visit(node.normal, "normal");
      return;
    case "directionalShadow":
      visit(node.position, "position");
      visit(node.normal, "normal");
      return;
    case "materialXNoise":
      visit(node.position, "position");
      for (let i = 0; i < node.parameters.length; i += 1)
        visit(node.parameters[i], "parameters", i);
      return;
    case "matcapUv":
      visit(node.position, "position");
      visit(node.normal, "normal");
      visit(node.eye, "eye");
      return;
    case "textureSize":
      visit(node.level, "level");
      return;
    case "texture":
      visit(node.uv, "uv");
      if (node.level !== undefined) visit(node.level, "level");
      if (node.bias !== undefined) visit(node.bias, "bias");
      if (node.grad)
        for (let i = 0; i < node.grad.length; i += 1)
          visit(node.grad[i], "grad", i);
      return;
    case "arrayElement":
      visit(node.index, "index");
      for (let i = 0; i < node.elements.length; i += 1)
        visit(node.elements[i], "elements", i);
      return;
    case "compose":
      for (let i = 0; i < node.parts.length; i += 1)
        visit(node.parts[i], "parts", i);
      return;
    case "interpolate":
    case "bitcast":
    case "swizzle":
      visit(node.source, "source");
      return;
    case "unary":
      visit(node.source, "source");
      return;
    case "binary":
      visit(node.left, "left");
      visit(node.right, "right");
      return;
    case "ternary":
      for (let i = 0; i < node.inputs.length; i += 1)
        visit(node.inputs[i], "inputs", i);
      return;
    case "mix":
      visit(node.a, "a");
      visit(node.b, "b");
      visit(node.t, "t");
      return;
    case "storage":
      visit(node.index, "index");
      if (node.find !== undefined) visit(node.find, "find");
      return;
    case "select":
      // Structural walk: both branches. Liveness is define-aware elsewhere.
      visit(node.then, "then");
      visit(node.otherwise, "otherwise");
      return;
    case "light":
      if (node.index !== undefined) {
        visit(node.index, "index");
      }
      return;
    case "constant":
    case "uniform":
    case "attribute":
    case "customAttribute":
    case "meshIndex":
    case "faceDirection":
    case "time":
    case "fragmentPixel":
    case "pointUV":
    case "viewport":
    case "screenCoordinate":
    case "screenSize":
    case "screenDPR":
    case "fragmentDepth":
    case "modelViewProjection":
    case "modelMatrix":
    case "viewProjection":
      return;
    default:
      throw new RangeError(
        "Unknown shader node: " + JSON.stringify(node satisfies never),
      );
  }
}

/** Type-checks a binary node; returns the result type or refuses. */
function binaryResultType(
  index: number,
  op: ShaderBinaryOp,
  left: ShaderValueType,
  right: ShaderValueType,
): ShaderValueType {
  if (
    op === "bitAnd" ||
    op === "bitOr" ||
    op === "bitXor" ||
    op === "shiftLeft" ||
    op === "shiftRight"
  ) {
    if (!isShaderIntegerType(left) || !isShaderIntegerType(right))
      refuse(index, op + " requires integer operands");
    const shift = op === "shiftLeft" || op === "shiftRight";
    if (shift ? !right.startsWith("u") : left[0] !== right[0])
      refuse(index, op + " requires compatible signedness");
    if (
      SHADER_VALUE_COMPONENTS[right] !== 1 &&
      SHADER_VALUE_COMPONENTS[right] !== SHADER_VALUE_COMPONENTS[left]
    )
      refuse(index, op + " needs a scalar or matching-width right operand");
    return left;
  }
  if (
    isShaderIntegerType(left) &&
    left === right &&
    (op === "add" || op === "subtract" || op === "multiply")
  )
    return left;
  if (op === "dot4I8Packed" || op === "dot4U8Packed") {
    if (left !== "uint" || right !== "uint")
      refuse(index, op + " requires two packed uint words");
    return op === "dot4I8Packed" ? "int" : "uint";
  }
  if (isShaderComparison(op)) {
    if (left === "float" && right === "float") return "float";
    refuse(index, `scalar comparison ${op} requires two floats`);
  }
  if (
    ![
      "add",
      "subtract",
      "multiply",
      "divide",
      "min",
      "max",
      "pow",
      "mod",
      "atan2",
      "dot",
      "distance",
      "cross",
      "reflect",
      "step",
    ].includes(op)
  ) {
    refuse(index, `unknown binary operator ${JSON.stringify(op)}`);
  }
  if (op === "cross") {
    if (left === "vec3" && right === "vec3") return "vec3";
    refuse(index, "cross needs two vec3 operands");
  }
  if (op === "distance") {
    if (left === right && isScalarOrVector(left)) return "float";
    refuse(index, "distance needs two scalars or vectors of matching size");
  }
  if (op === "dot" || op === "reflect") {
    if (isVector(left) && left === right) return op === "dot" ? "float" : left;
    refuse(
      index,
      `${op} needs two vectors of one size; got ${left} and ${right}`,
    );
  }
  if (op === "step") {
    if (isScalarOrVector(right) && (left === right || left === "float")) {
      return right;
    }
    refuse(
      index,
      `step needs a float or matching edge over a float/vector value; got ` +
        `step(${left}, ${right})`,
    );
  }
  if (left === "mat2" || right === "mat2") {
    if (
      left === right &&
      (op === "add" || op === "subtract" || op === "multiply")
    )
      return "mat2";
    if (op === "multiply") {
      const other = left === "mat2" ? right : left;
      if (other === "vec2") return "vec2";
      if (other === "float") return "mat2";
    }
  }
  if (op === "multiply") {
    if (
      (left === "mat3" && right === "mat3") ||
      (left === "mat4" && right === "mat4")
    ) {
      return left;
    }
    if (left === "mat3" && right === "vec3") {
      return "vec3";
    }
    if (left === "mat4" && right === "vec4") {
      return "vec4";
    }
  }
  if (isScalarOrVector(left) && isScalarOrVector(right)) {
    if (left === right) {
      return left;
    }
    if (left === "float") {
      return right;
    }
    if (right === "float") {
      return left;
    }
  }
  refuse(index, `${op} cannot combine ${left} with ${right}`);
}

/** Type-checks a unary node; returns the result type or refuses. */
function unaryResultType(
  index: number,
  op: ShaderUnaryOp,
  source: ShaderValueType,
): ShaderValueType {
  if (
    op === "bitNot" ||
    op === "countLeadingZeros" ||
    op === "countTrailingZeros" ||
    op === "countOneBits"
  ) {
    if (!isShaderIntegerType(source))
      refuse(index, op + " requires an integer");
    return source;
  }
  if (Object.hasOwn(packedSignatures, op)) {
    const [input, result] =
      packedSignatures[op as keyof typeof packedSignatures];
    if (source !== input) refuse(index, op + " requires " + input);
    return result;
  }
  if (!(unaryOperators as readonly string[]).includes(op)) {
    refuse(index, `unknown unary operator ${JSON.stringify(op)}`);
  }
  if (op === "determinant" || op === "transpose" || op === "inverse") {
    if (!source.startsWith("mat")) refuse(index, op + " requires a matrix");
    return op === "determinant" ? "float" : source;
  }
  if (op === "normalize") {
    if (isVector(source)) {
      return source;
    }
    refuse(index, `normalize needs a vector; got ${source}`);
  }
  if (op === "length") {
    if (isVector(source)) {
      return "float";
    }
    refuse(index, `length needs a vector; got ${source}`);
  }
  if (op === "angle") {
    if (source === "vec2") {
      return "float";
    }
    refuse(index, `angle needs a vec2; got ${source}`);
  }
  if (isScalarOrVector(source)) {
    return source;
  }
  refuse(index, `${op} needs a float or vector; got ${source}`);
}

const frozenGraphs = /* @__PURE__ */ new WeakSet<ShaderGraph>();
const frozenAnalysisCache = /* @__PURE__ */ new WeakMap<
  ShaderGraph,
  ShaderGraphAnalysis
>();

/**
 * Validates `graph` against §60's IR rules and §85, and returns everything a
 * consumer needs to bind or emit it — see {@link ShaderGraphAnalysis}.
 *
 * Throws a `RangeError` on the first violation: out-of-range or forward
 * references, a type rule broken, an attribute the domain does not have, a
 * screen graph with a `positionOffset`, a texture reachable from
 * `positionOffset` (the MVP emits displacement in the vertex stage, where
 * implicit-derivative sampling does not exist), a non-`vec4` `color`, or the
 * two resource caps ({@link MAX_SHADER_GRAPH_NODES},
 * {@link MAX_SHADER_GRAPH_TEXTURES}).
 *
 * Pure, deterministic, allocation-light; `NodeMaterial` runs it at
 * construction (§85's setup-time stance — a backend never validates inside a
 * frame, §61), and `validateEffectRenderPass` runs it for a §70 graph effect.
 */
export function analyzeShaderGraph(graph: ShaderGraph): ShaderGraphAnalysis {
  if (frozenGraphs.has(graph)) {
    const cached = frozenAnalysisCache.get(graph);
    if (cached !== undefined) {
      return cached;
    }
    const analysis = analyzeGraph(graph, true);
    frozenAnalysisCache.set(graph, analysis);
    return analysis;
  }
  return analyzeGraph(graph, true);
}

/**
 * Validates and deeply freezes `graph` in one pass, caching its analysis for
 * subsequent `analyzeShaderGraph` / `NodeMaterial` calls on the same graph.
 * @internal
 */
export function analyzeAndFreezeShaderGraph(graph: ShaderGraph): {
  readonly graph: ShaderGraph;
  readonly analysis: ShaderGraphAnalysis;
} {
  if (frozenGraphs.has(graph)) {
    let analysis = frozenAnalysisCache.get(graph);
    if (analysis === undefined) {
      analysis = analyzeGraph(graph, true);
      frozenAnalysisCache.set(graph, analysis);
    }
    return { graph, analysis };
  }
  const analysis = analyzeGraph(graph, true);
  const frozen = freezeShaderGraph(graph);
  frozenAnalysisCache.set(frozen, analysis);
  return { graph: frozen, analysis };
}

/**
 * Incremental per-node type cache for append-only `ShaderGraphBuilder` graphs.
 * Turns repeated `builder.typeOf()` calls from O(N^2) into O(N) total while
 * falling back to full `analyzeShaderNodeType` whenever stage/reachability
 * checks could reject a node.
 * @internal
 */
export class ShaderNodeTypeCache {
  readonly domain: ShaderDomain;
  readonly #types: ShaderValueType[] = [];
  readonly #uniformTypes = new Map<
    string,
    Extract<ShaderNode, { kind: "uniform" }>
  >();
  readonly #storageDeclarations = new Map<
    string,
    Extract<ShaderNode, { kind: "storage" }>
  >();
  readonly #textureBindings = new Map<string, string>();
  readonly #customAttributes = new Map<string, ShaderCustomAttribute>();
  readonly #storageNames = new Set<string>();
  #complex = false;

  constructor(domain: ShaderDomain) {
    this.domain = domain;
  }

  typeOf(nodes: readonly ShaderNode[], nodeId: ShaderNodeId): ShaderValueType {
    if (
      this.#complex ||
      nodes.length === 0 ||
      nodes.length > MAX_SHADER_GRAPH_NODES ||
      nodeId < 0 ||
      nodeId >= nodes.length
    ) {
      return analyzeShaderNodeType(nodes, this.domain, nodeId);
    }
    const start = this.#types.length;
    if (start < nodes.length) {
      validateShaderNodeRange(
        nodes,
        this,
        start,
        this.#types,
        this.#uniformTypes,
        this.#storageDeclarations,
      );
      for (let i = start; i < nodes.length; i += 1) {
        const node = nodes[i];
        if (node.kind === "meshIndex" || node.kind === "interpolate") {
          this.#complex = true;
          break;
        }
        if (node.kind === "texture" || node.kind === "textureSize") {
          const dimension = node.dimension ?? "2d";
          const integer = node.kind === "texture" ? node.integer : undefined;
          const binding = integer ?? dimension;
          const prev = this.#textureBindings.get(node.name);
          if (prev !== undefined) {
            if (prev !== binding) {
              this.#complex = true;
              break;
            }
          } else {
            this.#textureBindings.set(node.name, binding);
            if (this.#textureBindings.size > MAX_SHADER_GRAPH_TEXTURES) {
              this.#complex = true;
              break;
            }
          }
        } else if (node.kind === "customAttribute") {
          const prev = this.#customAttributes.get(node.name);
          if (prev !== undefined) {
            if (
              prev.type !== node.type ||
              prev.rate !== node.rate ||
              prev.vertexColor !== node.vertexColor
            ) {
              this.#complex = true;
              break;
            }
          } else {
            this.#customAttributes.set(node.name, {
              name: node.name,
              type: node.type,
              rate: node.rate,
              ...(node.vertexColor && { vertexColor: true }),
            });
          }
        } else if (node.kind === "storage") {
          this.#storageNames.add(node.name);
          if (this.#storageNames.size > MAX_SHADER_GRAPH_STORAGE) {
            this.#complex = true;
            break;
          }
        }
      }
      if (this.#complex) {
        return analyzeShaderNodeType(nodes, this.domain, nodeId);
      }
    }
    return this.#types[nodeId];
  }
}

/** Direct uses of each graph node in the emitted vertex and fragment stages, indexed by node ID. */
export function shaderNodeUseCounts(graph: ShaderGraph): {
  readonly vertex: readonly number[];
  readonly fragment: readonly number[];
} {
  const counts: { vertex: number[]; fragment: number[] } = {
    vertex: [],
    fragment: [],
  };
  analyzeGraph(graph, true, counts);
  return counts;
}

/**
 * Returns the value type of node `nodeId` in `nodes`. The check uses the normal
 * graph rules but needs no `vec4` output, so an authoring tool can type a part
 * of a graph. Throws when the graph is not valid.
 * @internal
 */
export function analyzeShaderNodeType(
  nodes: readonly ShaderNode[],
  domain: ShaderDomain,
  nodeId: ShaderNodeId,
): ShaderValueType {
  return analyzeGraph({ nodes, domain, color: nodeId }, false).nodeTypes[
    nodeId
  ];
}

function analyzeGraph(
  graph: ShaderGraph,
  requireColor: boolean,
  counts?: { vertex: number[]; fragment: number[] },
): ShaderGraphAnalysis {
  const nodes = graph.nodes;
  if (
    graph.uniformTransport !== undefined &&
    graph.uniformTransport !== "individual" &&
    graph.uniformTransport !== "std140"
  ) {
    refuse(null, "unknown uniform transport");
  }
  if (graph.domain !== "surface" && graph.domain !== "screen") {
    refuse(null, `unknown domain ${JSON.stringify(graph.domain)}`);
  }
  // The alias is `unknown` so `Array.isArray` cannot narrow `nodes` itself to
  // `any[]` (its guard type erases a `readonly` element type).
  if (graph.alphaDiscard) {
    const { cutoff, hash, smooth, opaque, discardEqual } = graph.alphaDiscard;
    if (
      graph.domain !== "surface" ||
      (cutoff !== undefined && (!Number.isFinite(cutoff) || cutoff < 0)) ||
      (discardEqual !== undefined && typeof discardEqual !== "boolean") ||
      (hash !== undefined && typeof hash !== "boolean") ||
      (smooth !== undefined && typeof smooth !== "boolean") ||
      (opaque !== undefined && typeof opaque !== "boolean")
    )
      refuse(null, "invalid surface alpha discard rule");
    if (!(cutoff || hash || opaque))
      refuse(
        null,
        "an alpha discard rule requires a positive cutoff, hashing or opaque output",
      );
  }
  const rawNodes: unknown = nodes;
  if (!Array.isArray(rawNodes) || rawNodes.length === 0) {
    refuse(null, "a graph needs at least one node");
  }
  if (nodes.length > MAX_SHADER_GRAPH_NODES) {
    refuse(
      null,
      `${String(nodes.length)} nodes exceed the limit of ` +
        String(MAX_SHADER_GRAPH_NODES),
    );
  }

  validateDefines(graph.defines);
  const defines = graph.defines;
  const types: ShaderValueType[] = [];
  const uniformTypes = new Map<
    string,
    Extract<ShaderNode, { kind: "uniform" }>
  >();
  const storageDeclarations = new Map<
    string,
    Extract<ShaderNode, { kind: "storage" }>
  >();

  validateShaderNodeRange(
    nodes,
    graph,
    0,
    types,
    uniformTypes,
    storageDeclarations,
  );
  return finishAnalyzeGraph(graph, requireColor, counts, defines, types);
}

function validateShaderNodeRange(
  nodes: readonly ShaderNode[],
  graph: { readonly domain: ShaderDomain },
  startIndex: number,
  types: ShaderValueType[],
  uniformTypes: Map<string, Extract<ShaderNode, { kind: "uniform" }>>,
  storageDeclarations: Map<string, Extract<ShaderNode, { kind: "storage" }>>,
): void {
  for (let index = startIndex; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (
      (node.kind === "constant" || node.kind === "uniform") &&
      node.precision !== undefined &&
      node.precision !== "low" &&
      node.precision !== "medium" &&
      node.precision !== "high"
    )
      refuse(index, "unknown shader input precision");
    switch (node.kind) {
      case "constant": {
        if (node.type === "bool") {
          if (
            node.value.length !== 1 ||
            (node.value[0] !== 0 && node.value[0] !== 1)
          )
            refuse(index, "a boolean input needs a single zero or one");
          types.push("float");
          break;
        }
        const components = SHADER_VALUE_COMPONENTS[node.type];
        if (typeof components !== "number") {
          refuse(index, `unknown type ${JSON.stringify(node.type)}`);
        }
        if (node.value.length !== components) {
          refuse(
            index,
            `a ${node.type} constant needs ${String(components)} components; ` +
              `got ${String(node.value.length)}`,
          );
        }
        for (const component of node.value) {
          if (isShaderIntegerType(node.type)) {
            const signed = node.type.startsWith("i");
            if (
              !Number.isInteger(component) ||
              component < (signed ? -2147483648 : 0) ||
              component > (signed ? 2147483647 : 4294967295)
            )
              refuse(index, "integer constant outside its 32-bit range");
          }
          if (!Number.isFinite(component)) {
            refuse(
              index,
              `constant components must be finite; got ${String(component)}`,
            );
          }
        }
        types.push(node.type);
        break;
      }
      case "uniform": {
        if (isShaderIntegerType(node.type))
          refuse(index, "integer uniforms require explicit word transport");
        if (typeof SHADER_VALUE_COMPONENTS[node.type] !== "number") {
          refuse(index, `unknown type ${JSON.stringify(node.type)}`);
        }
        if (
          !IDENTIFIER_PATTERN.test(node.name) ||
          node.name.includes("__") ||
          node.name.length > 64
        ) {
          refuse(
            index,
            `uniform name ${JSON.stringify(node.name)} must be an identifier ` +
              "(letter first, no double underscore, at most 64 characters)",
          );
        }
        const declared = uniformTypes.get(node.name);
        if (declared !== undefined && declared.type !== node.type) {
          refuse(
            index,
            `uniform ${JSON.stringify(node.name)} is declared ${declared.type} ` +
              `and ${node.type}; one name has one type`,
          );
        }
        if (declared && declared.precision !== node.precision)
          refuse(index, "one uniform name has one precision");
        uniformTypes.set(node.name, node);
        types.push(node.type);
        break;
      }
      case "lightProfile":
        requireReference(node.slot, index, "lightProfile slot");
        requireReference(node.position, index, "lightProfile position");
        if (
          graph.domain !== "surface" ||
          types[node.slot] !== "float" ||
          types[node.position] !== "vec3"
        )
          refuse(
            index,
            "lightProfile needs a surface graph, scalar light slot and world-space vec3 position",
          );
        types.push("vec3");
        break;
      case "lightShadow":
      case "directionalShadow": {
        if (node.kind === "lightShadow") {
          requireReference(node.slot, index, "lightShadow slot");
          if (types[node.slot] !== "float")
            refuse(index, "lightShadow slot must be a float");
        }
        const lightIndex =
          node.kind === "directionalShadow" ? (node.lightIndex ?? 0) : 0;
        if (!Number.isInteger(lightIndex) || lightIndex < 0 || lightIndex > 3)
          refuse(
            index,
            "directionalShadow lightIndex must be an integer from 0 to 3",
          );
        if (graph.domain !== "surface")
          refuse(index, "directionalShadow requires a surface graph");
        for (const input of [node.position, node.normal]) {
          requireReference(input, index, "directionalShadow input");
          if (types[input] !== "vec3")
            refuse(index, "directionalShadow inputs must be world-space vec3");
        }
        types.push("float");
        break;
      }
      case "materialXNoise": {
        requireReference(node.position, index, "noise coordinates");
        if (types[node.position] !== "vec2" && types[node.position] !== "vec3")
          refuse(index, "noise coordinates must be vec2 or vec3");
        const { field, channels } = node;
        if (
          !["perlin", "cell", "fractal", "worley"].includes(field) ||
          ![1, 2, 3, 4].includes(channels) ||
          (field === "cell" && channels !== 1 && channels !== 3) ||
          (field === "perlin" && channels === 2) ||
          (field === "worley" && channels === 4)
        )
          refuse(index, "invalid noise field or channel count");
        if (
          field === "fractal" &&
          channels > 1 &&
          types[node.position] === "vec2"
        )
          refuse(index, "vector fractal fields require volume coordinates");
        const parameters: readonly ShaderNodeId[] = node.parameters;
        if (
          !Array.isArray(node.parameters) ||
          node.parameters.length !==
            (field === "worley" || field === "fractal" ? 3 : 0)
        )
          refuse(index, "invalid noise parameters");
        for (const id of parameters) {
          requireReference(id, index, "noise parameter");
          if (types[id] !== "float")
            refuse(index, "noise parameters must be scalar");
        }
        types.push(channels === 1 ? "float" : `vec${channels}`);
        break;
      }
      case "matcapUv": {
        if (node.worldNormal !== undefined && node.worldNormal !== true)
          refuse(index, "invalid matcapUv normal space");
        if (graph.domain !== "surface")
          refuse(index, "matcapUv requires a surface graph");
        for (const input of [node.position, node.normal, node.eye]) {
          requireReference(input, index, "matcapUv input");
          if (types[input] !== "vec3")
            refuse(index, "matcapUv inputs must be vec3");
        }
        types.push("vec2");
        break;
      }
      case "customAttribute": {
        if (graph.domain !== "surface")
          refuse(index, "Custom attributes require a surface graph.");
        if (
          !IDENTIFIER_PATTERN.test(node.name) ||
          node.name.includes("__") ||
          node.name.length > 64 ||
          Object.hasOwn(SHADER_ATTRIBUTE_TYPES, node.name)
        )
          refuse(index, "Invalid custom attribute name.");
        if (
          !["float", "vec2", "vec3", "vec4"].includes(node.type) ||
          (node.rate !== "vertex" && node.rate !== "instance")
        )
          refuse(index, "Invalid custom attribute type or input rate.");
        if (
          node.vertexColor !== undefined &&
          (node.vertexColor !== true ||
            node.type !== "vec4" ||
            node.rate !== "vertex" ||
            !/^color(?:0|[1-9][0-9]*)$/.test(node.name))
        )
          refuse(index, "Invalid vertex color stream.");
        types.push(node.type);
        break;
      }
      case "attribute": {
        const attributeType = SHADER_ATTRIBUTE_TYPES[node.name];
        if (typeof attributeType !== "string") {
          refuse(index, `unknown attribute ${JSON.stringify(node.name)}`);
        }
        if (graph.domain === "screen" && node.name !== "uv") {
          refuse(
            index,
            `a "screen" graph has no mesh, so attribute ` +
              `${JSON.stringify(node.name)} does not exist there (only "uv" — ` +
              "the pass's own normalized coordinate — may be read)",
          );
        }
        types.push(attributeType);
        break;
      }
      case "textureSize":
      case "texture": {
        if (
          !IDENTIFIER_PATTERN.test(node.name) ||
          node.name.includes("__") ||
          node.name.length > 64
        ) {
          refuse(
            index,
            `texture name ${JSON.stringify(node.name)} must be an identifier ` +
              "(letter first, no double underscore, at most 64 characters)",
          );
        }
        const dimension = node.dimension ?? "2d";
        if (
          !["2d", "array", "cube", "3d"].includes(dimension) ||
          (graph.domain === "screen" && dimension !== "2d")
        )
          refuse(index, "unsupported texture dimension for this shader domain");
        if (node.kind === "textureSize") {
          requireReference(node.level, index, "texture size mip");
          if (types[node.level] !== "float")
            refuse(index, "texture size mip must be float");
          types.push("vec2");
          break;
        }
        if (node.offset !== undefined) {
          const offset = node.offset;
          if (
            graph.domain !== "surface" ||
            dimension === "cube" ||
            node.integer !== undefined ||
            !Array.isArray(offset) ||
            offset.length !== (dimension === "3d" ? 3 : 2)
          )
            refuse(
              index,
              "Texture offset requires a surface color sample and one offset per spatial axis.",
            );
          for (let axis = 0; axis < offset.length; axis++) {
            const value: unknown = offset[axis];
            if (
              typeof value !== "number" ||
              !Number.isInteger(value) ||
              value < -8 ||
              value > 7
            )
              refuse(
                index,
                "Texture offset must contain constant integers from -8 to 7.",
              );
          }
        }
        if (
          node.gather !== undefined &&
          (!Number.isInteger(node.gather) ||
            node.gather < 0 ||
            node.gather > 3 ||
            graph.domain !== "surface" ||
            dimension !== "2d" ||
            node.integer !== undefined ||
            node.load !== undefined ||
            node.level !== undefined ||
            node.bias !== undefined ||
            node.grad !== undefined)
        )
          refuse(
            index,
            "texture gather requires a 2D surface sampler and a constant channel from 0 to 3",
          );
        if (
          node.load !== undefined &&
          (node.load !== true ||
            graph.domain !== "surface" ||
            node.dimension === "cube" ||
            node.integer !== undefined ||
            node.level === undefined ||
            node.grad !== undefined ||
            node.bias !== undefined)
        )
          refuse(
            index,
            "texel loads require a 2D, array or volume surface texture with an explicit mip level",
          );
        if (
          node.integer !== undefined &&
          (!(node.integer === "sint" || node.integer === "uint") ||
            graph.domain !== "surface" ||
            (node.dimension ?? "2d") !== "2d" ||
            node.level !== undefined ||
            node.bias !== undefined ||
            node.grad !== undefined)
        )
          refuse(index, "Integer texel loads require a surface 2D base level.");
        requireReference(node.uv, index, "texture uv");
        if (node.level !== undefined && node.bias !== undefined)
          refuse(index, "texture level and bias are mutually exclusive");
        const lod = node.level ?? node.bias;
        if (lod !== undefined) {
          requireReference(lod, index, "texture level or bias");
          if (types[lod] !== "float")
            refuse(index, "texture level or bias must be float");
        }
        if (node.grad !== undefined) {
          if (
            lod !== undefined ||
            !Array.isArray(node.grad) ||
            node.grad.length !== 2
          )
            refuse(
              index,
              "texture grad requires exactly two gradients and cannot be combined with a level or bias",
            );
          const gradientType =
            dimension === "2d" || dimension === "array" ? "vec2" : "vec3";
          for (const id of node.grad as readonly ShaderNodeId[]) {
            requireReference(id, index, "texture gradient");
            if (types[id] !== gradientType)
              refuse(index, "texture gradient must be " + gradientType);
          }
        }
        const expected = dimension === "2d" ? "vec2" : "vec3";
        if (types[node.uv] !== expected) {
          refuse(
            index,
            `texture uv must be ${expected}; got ${types[node.uv]}`,
          );
        }
        types.push("vec4");
        break;
      }
      case "modelMatrix":
      case "viewProjection":
      case "modelViewProjection":
        if (graph.domain !== "surface")
          refuse(index, node.kind + " requires a surface graph");
        types.push("mat4");
        break;
      case "meshIndex":
        if (
          graph.domain !== "surface" ||
          (node.scope !== "vertex" && node.scope !== "instance")
        )
          refuse(
            index,
            "meshIndex requires a surface graph and a vertex or instance scope",
          );
        types.push("uint");
        break;
      case "interpolate":
        requireReference(node.source, index, "interpolation input");
        if (
          graph.domain !== "surface" ||
          (!isScalarOrVector(types[node.source]) &&
            !isShaderIntegerType(types[node.source]))
        )
          refuse(index, "interpolation requires a surface scalar or vector");
        if (
          node.mode !== undefined &&
          node.mode !== "flat" &&
          node.mode !== "centroid"
        )
          refuse(index, "unsupported interpolation mode");
        if (node.mode === "centroid" && isShaderIntegerType(types[node.source]))
          refuse(
            index,
            "centroid interpolation requires a floating-point value",
          );
        types.push(types[node.source]);
        break;
      case "viewport":
        if (graph.domain !== "screen")
          refuse(index, "viewport requires a screen graph");
        types.push("vec4");
        break;
      case "screenCoordinate":
      case "screenSize":
        if (graph.domain !== "screen")
          refuse(index, node.kind + " requires a screen graph");
        types.push("vec2");
        break;
      case "screenDPR":
        if (graph.domain !== "screen")
          refuse(index, "screenDPR requires a screen graph");
        types.push("float");
        break;
      case "fragmentDepth":
        if (graph.domain !== "surface")
          refuse(index, "fragmentDepth requires a surface graph");
        types.push("float");
        break;
      case "pointUV":
      case "fragmentPixel":
        if (graph.domain !== "surface")
          refuse(index, node.kind + " requires a surface graph");
        types.push("vec2");
        break;
      case "faceDirection":
        if (graph.domain !== "surface")
          refuse(index, "faceDirection requires a surface graph");
        types.push("float");
        break;
      case "time": {
        types.push("float");
        break;
      }
      case "arrayElement": {
        requireReference(node.index, index, "array index");
        if (
          types[node.index] !== "float" ||
          node.elements.length === 0 ||
          node.elements.length > MAX_SHADER_GRAPH_NODES
        )
          refuse(
            index,
            "array access needs a scalar index and a nonempty bounded table",
          );
        for (const element of node.elements) {
          requireReference(element, index, "array element");
          if (types[element] !== types[node.elements[0]])
            refuse(index, "array elements require matching types");
        }
        types.push(types[node.elements[0]]);
        break;
      }
      case "compose": {
        if (
          !isVector(node.type) &&
          node.type !== "mat2" &&
          node.type !== "mat3" &&
          node.type !== "mat4"
        ) {
          refuse(
            index,
            `compose builds vectors or square matrices; got ${JSON.stringify(node.type)}`,
          );
        }
        const components = SHADER_VALUE_COMPONENTS[node.type];
        let total = 0;
        for (const part of node.parts) {
          requireReference(part, index, "compose part");
          const partType = types[part];
          if (
            node.type === "mat2" &&
            !(node.parts.length === 4 && partType === "float") &&
            !(node.parts.length === 2 && partType === "vec2")
          )
            refuse(
              index,
              "mat2 requires four scalar elements or two vec2 columns",
            );
          if (
            (node.type === "mat3" && partType !== "vec3") ||
            (node.type === "mat4" && partType !== "vec4")
          )
            refuse(index, `${node.type} needs matching vector columns`);
          if (!isScalarOrVector(partType)) {
            refuse(
              index,
              `compose parts must be floats or vectors; got ${partType}`,
            );
          }
          total += SHADER_VALUE_COMPONENTS[partType];
        }
        // An empty part list needs no clause of its own: zero components can
        // never equal a vector's size.
        if (total !== components) {
          refuse(
            index,
            `a ${node.type} composes exactly ${String(components)} components; ` +
              `got ${String(total)}`,
          );
        }
        types.push(node.type);
        break;
      }
      case "bitcast": {
        requireReference(node.source, index, "bitcast source");
        const source = types[node.source];
        if (
          !Object.hasOwn(SHADER_VALUE_COMPONENTS, node.type) ||
          source.startsWith("mat") ||
          node.type.startsWith("mat") ||
          SHADER_VALUE_COMPONENTS[source] !== SHADER_VALUE_COMPONENTS[node.type]
        )
          refuse(
            index,
            "bitcast requires scalar or vector types of equal width",
          );
        types.push(node.type);
        break;
      }
      case "swizzle": {
        requireReference(node.source, index, "swizzle source");
        const sourceType = types[node.source];
        if (
          !isVector(sourceType) &&
          !(
            isShaderIntegerType(sourceType) &&
            SHADER_VALUE_COMPONENTS[sourceType] > 1
          )
        ) {
          refuse(index, `swizzle needs a vector source; got ${sourceType}`);
        }
        if (!SWIZZLE_PATTERN.test(node.pattern)) {
          refuse(
            index,
            `swizzle pattern ${JSON.stringify(node.pattern)} must be 1–4 ` +
              "components of xyzw",
          );
        }
        const size = SHADER_VALUE_COMPONENTS[sourceType];
        for (const letter of node.pattern) {
          if (SWIZZLE_INDEX[letter] >= size) {
            refuse(
              index,
              `swizzle component "${letter}" is outside a ${sourceType}`,
            );
          }
        }
        // Total over the pattern regex: 1–4 components.
        const width = node.pattern.length as 1 | 2 | 3 | 4;
        if (isShaderIntegerType(sourceType)) {
          const signed = sourceType.startsWith("i");
          types.push(
            width === 1
              ? signed
                ? "int"
                : "uint"
              : `${signed ? "i" : "u"}vec${width}`,
          );
        } else {
          types.push(SWIZZLE_RESULT_TYPES[width - 1]);
        }
        break;
      }
      case "unary": {
        requireReference(node.source, index, "unary source");
        types.push(unaryResultType(index, node.op, types[node.source]));
        break;
      }
      case "binary": {
        requireReference(node.left, index, "binary left");
        requireReference(node.right, index, "binary right");
        types.push(
          binaryResultType(index, node.op, types[node.left], types[node.right]),
        );
        break;
      }
      case "ternary": {
        if (node.inputs.length !== 3)
          refuse(index, "ternary needs three inputs");
        for (const input of node.inputs)
          requireReference(input, index, "ternary input");
        const [a, b, c] = node.inputs.map((input) => types[input]);
        switch (node.op) {
          case "choose":
            if (
              a !== "float" ||
              b !== c ||
              (!isScalarOrVector(b) && !isShaderIntegerType(b))
            )
              refuse(
                index,
                "choose requires a scalar condition and matching scalar or vector alternatives",
              );
            types.push(b);
            break;
          case "clamp":
          case "smoothstep": {
            const value = node.op === "clamp" ? a : c;
            if (
              !isScalarOrVector(value) ||
              ![a, b, c].every((t) => t === value || t === "float")
            )
              refuse(index, node.op + " needs scalar or matching-width bounds");
            types.push(value);
            break;
          }
          case "refract":
          case "faceForward":
            if (
              !isVector(a) ||
              a !== b ||
              c !== (node.op === "refract" ? "float" : a)
            )
              refuse(
                index,
                node.op + " has incompatible vector or ratio dimensions",
              );
            types.push(a);
            break;
          default:
            refuse(index, "unknown ternary operator");
        }
        break;
      }
      case "mix": {
        requireReference(node.a, index, "mix a");
        requireReference(node.b, index, "mix b");
        requireReference(node.t, index, "mix t");
        const aType = types[node.a];
        const bType = types[node.b];
        const tType = types[node.t];
        const width = [aType, bType, tType].find(isVector) ?? "float";
        if (![aType, bType].every((type) => type === "float" || type === width))
          refuse(
            index,
            `mix blends floats or matching vectors; got ${aType} and ${bType}`,
          );
        if (tType !== "float" && tType !== width)
          refuse(index, `mix t must be float or ${width}; got ${tType}`);
        types.push(width);
        break;
      }
      case "storage": {
        if (node.reduction !== undefined && node.reduction !== "sum")
          refuse(index, "unknown storage reduction");
        if (
          !IDENTIFIER_PATTERN.test(node.name) ||
          node.name.includes("__") ||
          node.name.length > 64
        ) {
          refuse(
            index,
            `storage name ${JSON.stringify(node.name)} must be an identifier ` +
              "(letter first, no double underscore, at most 64 characters)",
          );
        }
        if (!isShaderStorageElementType(node.type)) {
          refuse(
            index,
            `storage element type must be a numeric scalar or vector; got ${JSON.stringify(node.type)}`,
          );
        }
        if (
          !Number.isInteger(node.count) ||
          node.count < 1 ||
          node.count > MAX_SHADER_STORAGE_COUNT
        ) {
          refuse(
            index,
            `storage count must be an integer in [1, ${String(MAX_SHADER_STORAGE_COUNT)}]; got ${String(node.count)}`,
          );
        }
        if (graph.domain === "screen") {
          refuse(
            index,
            'storage buffers need the "surface" domain at this tier',
          );
        }
        requireReference(node.index, index, "storage index");
        if (types[node.index] !== "float") {
          refuse(
            index,
            `storage index must be float; got ${types[node.index]}`,
          );
        }
        if (node.find !== undefined) {
          requireReference(node.find, index, "storage search value");
          if (node.reduction !== undefined || types[node.find] !== node.type)
            refuse(index, "storage search requires one matching element value");
        }
        const declared = storageDeclarations.get(node.name);
        if (
          declared !== undefined &&
          (declared.type !== node.type || declared.count !== node.count)
        ) {
          refuse(
            index,
            `storage ${JSON.stringify(node.name)} is declared twice with ` +
              "different element types or counts; one name has one shape",
          );
        }
        storageDeclarations.set(node.name, node);
        types.push(node.find === undefined ? node.type : "float");
        break;
      }
      case "select": {
        if (!IDENTIFIER_PATTERN.test(node.define) || node.define.length > 64) {
          refuse(
            index,
            `define name ${JSON.stringify(node.define)} must be an identifier`,
          );
        }
        requireReference(node.then, index, "select then");
        requireReference(node.otherwise, index, "select otherwise");
        if (types[node.then] !== types[node.otherwise]) {
          refuse(
            index,
            `select branches must share a type; got ${types[node.then]} and ` +
              types[node.otherwise],
          );
        }
        types.push(types[node.then]);
        break;
      }
      case "light": {
        if (graph.domain === "screen") {
          refuse(index, 'the "lights" family needs the "surface" domain');
        }
        const scalar = Object.hasOwn(SHADER_LIGHT_SCALAR_TYPES, node.member);
        const array = Object.hasOwn(SHADER_LIGHT_ARRAY_TYPES, node.member);
        if (!scalar && !array) {
          refuse(index, `unknown light member ${JSON.stringify(node.member)}`);
        }
        if (scalar) {
          if (node.index !== undefined) {
            refuse(index, `light member ${node.member} takes no index`);
          }
          types.push(
            SHADER_LIGHT_SCALAR_TYPES[node.member as ShaderLightScalarMember],
          );
        } else {
          if (node.index === undefined) {
            refuse(index, `light member ${node.member} needs an index`);
          }
          requireReference(node.index, index, "light index");
          if (types[node.index] !== "float") {
            refuse(
              index,
              `light index must be float; got ${types[node.index]}`,
            );
          }
          types.push(
            SHADER_LIGHT_ARRAY_TYPES[node.member as ShaderLightArrayMember],
          );
        }
        break;
      }
      default:
        refuse(
          index,
          `unknown node kind ${JSON.stringify((node as { kind: unknown }).kind)}`,
        );
    }
  }
}

function finishAnalyzeGraph(
  graph: ShaderGraph,
  requireColor: boolean,
  counts: { vertex: number[]; fragment: number[] } | undefined,
  defines: Readonly<Record<string, boolean>> | undefined,
  types: ShaderValueType[],
): ShaderGraphAnalysis {
  const nodes = graph.nodes;

  // The outputs.
  const color = graph.color;
  if (!Number.isInteger(color) || color < 0 || color >= nodes.length) {
    refuse(null, `color must name a node; got ${String(color)}`);
  }
  if (requireColor && types[color] !== "vec4") {
    refuse(null, `color must be vec4; got ${types[color]}`);
  }
  const vertexSlot =
    graph.clipPosition === undefined ? "positionOffset" : "clipPosition";
  const offset = graph[vertexSlot];
  if (offset !== undefined) {
    if (graph.positionOffset !== undefined && graph.clipPosition !== undefined)
      refuse(null, "choose one of positionOffset or clipPosition");
    if (graph.domain === "screen")
      refuse(
        null,
        `a "screen" graph has no vertices to move; omit ${vertexSlot}`,
      );
    if (!Number.isInteger(offset) || offset < 0 || offset >= nodes.length)
      refuse(null, `${vertexSlot} must name a node; got ${String(offset)}`);
    const expected = vertexSlot === "positionOffset" ? "vec3" : "vec4";
    if (types[offset] !== expected)
      refuse(null, `${vertexSlot} must be ${expected}; got ${types[offset]}`);
  }

  // Reachability, one back-to-front pass per output: every reference points at
  // an earlier node, so marking from high indices to low is complete in one
  // sweep (§33: array order, never collection enumeration).
  const colorRoots = [color];
  if (graph.attachments) {
    const fields = Object.entries(graph.attachments);
    if (graph.domain !== "screen" || fields.length < 1 || fields.length > 3)
      refuse(
        null,
        "A screen graph can declare one to three extra color attachments.",
      );
    for (const [name, id] of fields) {
      if (
        !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) ||
        name === "output" ||
        !Number.isInteger(id) ||
        types[id] !== "vec4"
      )
        refuse(null, "Invalid name or vec4 value for a color attachment.");
      colorRoots.push(id);
    }
  }
  const source = graph.alphaDiscard?.source;
  if (source !== undefined) {
    if (
      !(graph.alphaDiscard?.cutoff || graph.alphaDiscard?.hash) ||
      !Number.isInteger(source) ||
      types[source] !== "float"
    )
      refuse(
        null,
        "alpha discard source requires a float node and an active cutoff or hash",
      );
    colorRoots.push(source);
  }
  if (graph.coverage !== undefined) {
    const mask = graph.coverage;
    if (!Number.isInteger(mask) || types[mask] !== "float")
      refuse(null, "coverage must name a float node");
    colorRoots.push(mask);
  }
  const distances: unknown =
    graph.clipDistances === undefined ? [] : graph.clipDistances;
  if (
    !Array.isArray(distances) ||
    distances.length > 8 ||
    (distances.length && graph.domain !== "surface")
  )
    refuse(
      null,
      "clipDistances require a surface graph and at most eight planes",
    );
  const varyings = new Map<
    ShaderNodeId,
    Set<ShaderInterpolation | undefined>
  >();
  const colorReachable = markReachable(
    nodes,
    colorRoots,
    defines,
    varyings,
    counts?.fragment,
  );
  const varyingSources = [...varyings.keys()].sort((a, b) => a - b);
  const varyingFields = varyingSources.flatMap((source) =>
    [...varyings.get(source)!].map((mode) => ({ source, mode })),
  );
  const vertexRoots = [...varyingSources];
  for (const id of distances) {
    if (
      typeof id !== "number" ||
      !Number.isInteger(id) ||
      types[id] !== "float"
    )
      refuse(null, "clipDistances must name float nodes");
    vertexRoots.push(id);
  }
  if (offset !== undefined) vertexRoots.push(offset);
  const offsetReachable = markReachable(
    nodes,
    vertexRoots,
    defines,
    undefined,
    counts?.vertex,
  );

  const vertexOutputs = distances.length
    ? `vertex outputs including clipDistances`
    : vertexSlot;
  // Vertex sampling requires an explicit level because derivatives are fragment-only.
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (
      offsetReachable[index] &&
      node.kind === "unary" &&
      (node.op === "dFdx" || node.op === "dFdy" || node.op === "fwidth")
    ) {
      refuse(
        index,
        `${node.op} is fragment-stage only and cannot feed ${vertexOutputs}`,
      );
    }
    if (
      offsetReachable[index] &&
      node.kind === "texture" &&
      node.level === undefined &&
      !node.integer
    ) {
      refuse(
        index,
        `implicit, biased and gradient texture nodes cannot feed ${vertexOutputs} (the vertex stage requires an explicit mip level)`,
      );
    }
    if (
      offsetReachable[index] &&
      ((node.kind === "light" && node.member !== "cameraPosition") ||
        node.kind === "interpolate" ||
        node.kind === "fragmentDepth" ||
        node.kind === "fragmentPixel" ||
        node.kind === "pointUV" ||
        nodes[index].kind === "faceDirection" ||
        nodes[index].kind === "matcapUv" ||
        node.kind === "lightProfile" ||
        node.kind === "lightShadow" ||
        node.kind === "directionalShadow")
    ) {
      refuse(
        index,
        `${nodes[index].kind} nodes are fragment-stage only and cannot feed ` +
          vertexOutputs,
      );
    }
  }

  // Reflection, over reachable nodes only, in first-appearance order (§33).
  const uniforms: ShaderUniformReflection[] = [];
  const textures: ShaderTextureReflection[] = [];
  const attributes: ShaderAttributeName[] = [];
  const seenUniforms = new Set<string>();
  const seenTextures = new Map<string, string>();
  const seenAttributes = new Set<ShaderAttributeName>();
  const customAttributes = new Map<string, ShaderCustomAttribute>();
  const storage = new Map<string, ShaderStorageReflection>();
  const lights: ShaderLightMember[] = [];
  let directionalShadow = false;
  let lightProfile = false;
  const seenLights = new Set<ShaderLightMember>();
  for (let index = 0; index < nodes.length; index += 1) {
    if (!colorReachable[index] && !offsetReachable[index]) {
      continue;
    }
    const node = nodes[index];
    if (node.kind === "uniform" && !seenUniforms.has(node.name)) {
      seenUniforms.add(node.name);
      uniforms.push({
        name: node.name,
        type: node.type,
        ...(node.precision && { precision: node.precision }),
      });
    } else if (node.kind === "texture" || node.kind === "textureSize") {
      const dimension = node.dimension ?? "2d";
      const integer = node.kind === "texture" ? node.integer : undefined;
      const binding = integer ?? dimension;
      if (seenTextures.has(node.name)) {
        if (seenTextures.get(node.name) !== binding)
          refuse(index, "conflicting dimensions for texture " + node.name);
      } else {
        seenTextures.set(node.name, binding);
        textures.push(
          dimension === "2d"
            ? {
                name: node.name,
                ...(integer && { integer }),
              }
            : { name: node.name, dimension },
        );
      }
    } else if (node.kind === "customAttribute") {
      const existing = customAttributes.get(node.name);
      if (
        existing &&
        (existing.type !== node.type ||
          existing.rate !== node.rate ||
          existing.vertexColor !== node.vertexColor)
      )
        refuse(
          index,
          "Conflicting custom attribute declarations for " + node.name,
        );
      if (!existing)
        customAttributes.set(node.name, {
          name: node.name,
          type: node.type,
          rate: node.rate,
          ...(node.vertexColor && { vertexColor: true }),
        });
    } else if (node.kind === "attribute" && !seenAttributes.has(node.name)) {
      seenAttributes.add(node.name);
      attributes.push(node.name);
    } else if (node.kind === "storage") {
      const previous = storage.get(node.name);
      const vertex =
        offsetReachable[index] || (previous && previous.stage !== "fragment");
      const fragment =
        colorReachable[index] || (previous && previous.stage !== "vertex");
      const stage =
        vertex && fragment ? "both" : vertex ? "vertex" : "fragment";
      if (previous?.stage !== stage)
        storage.set(node.name, {
          name: node.name,
          type: node.type,
          count: node.count,
          stage,
        });
    } else if (
      node.kind === "directionalShadow" ||
      node.kind === "lightShadow" ||
      node.kind === "lightProfile"
    ) {
      if (node.kind === "lightProfile") lightProfile = true;
      else directionalShadow = true;
      if (node.kind !== "directionalShadow") {
        const inputs =
          node.kind === "lightProfile"
            ? ([
                "punctualPosition",
                "punctualDirection",
                "punctualParams",
                "punctualDecay",
              ] as const)
            : (["punctualPosition", "punctualParams"] as const);
        for (const member of inputs) {
          if (!seenLights.has(member)) {
            seenLights.add(member);
            lights.push(member);
          }
        }
      }
    } else if (node.kind === "light" && !seenLights.has(node.member)) {
      seenLights.add(node.member);
      lights.push(node.member);
    }
  }
  if (storage.size > MAX_SHADER_GRAPH_STORAGE) {
    refuse(
      null,
      `${String(storage.size)} storage buffers exceed the limit of ` +
        String(MAX_SHADER_GRAPH_STORAGE),
    );
  }
  if (textures.length > MAX_SHADER_GRAPH_TEXTURES) {
    refuse(
      null,
      `${String(textures.length)} textures exceed the limit of ` +
        String(MAX_SHADER_GRAPH_TEXTURES),
    );
  }

  return {
    reflection: {
      uniforms,
      textures,
      attributes,
      storage: [...storage.values()],
      lights,
      ...(lightProfile && { lightProfile: true as const }),
      ...(directionalShadow && { directionalShadow: true as const }),
      ...(customAttributes.size
        ? { customAttributes: [...customAttributes.values()] }
        : {}),
    },
    nodeTypes: types,
    colorReachable,
    offsetReachable,
    varyingSources,
    varyingFields,
  };
}

/** The branch a `"select"` node resolves to under `defines` (absent = false). */
export function resolveShaderSelect(
  node: Extract<ShaderNode, { kind: "select" }>,
  defines: Readonly<Record<string, boolean>> | undefined,
): ShaderNodeId {
  return defines !== undefined &&
    Object.hasOwn(defines, node.define) &&
    defines[node.define]
    ? node.then
    : node.otherwise;
}

/** Marks reachable inputs in a shader stage. Fragment interpolation roots belong to the vertex stage. */
function markReachable(
  nodes: readonly ShaderNode[],
  roots: readonly ShaderNodeId[],
  defines: Readonly<Record<string, boolean>> | undefined,
  varyings?: Map<ShaderNodeId, Set<ShaderInterpolation | undefined>>,
  counts?: number[],
): boolean[] {
  const reachable = new Array<boolean>(nodes.length).fill(false);
  if (counts) {
    counts.length = nodes.length;
    counts.fill(0);
  }
  function mark(id: ShaderNodeId): void {
    reachable[id] = true;
    if (counts) counts[id]++;
  }
  let maxRoot = -1;
  for (let i = 0; i < roots.length; i += 1) {
    const id = roots[i];
    if (id > maxRoot) maxRoot = id;
    mark(id);
  }
  for (let index = maxRoot; index >= 0; index -= 1) {
    if (!reachable[index]) {
      continue;
    }
    const node = nodes[index];
    if (
      varyings &&
      (node.kind === "meshIndex" || node.kind === "interpolate")
    ) {
      const source = node.kind === "meshIndex" ? index : node.source;
      let modes = varyings.get(source);
      if (!modes) {
        modes = new Set();
        varyings.set(source, modes);
      }
      modes.add(node.kind === "meshIndex" ? undefined : node.mode);
      continue;
    }
    if (node.kind === "select") {
      mark(resolveShaderSelect(node, defines));
      continue;
    }
    forEachShaderNodeReference(node, mark);
  }
  return reachable;
}

function validateDefines(
  defines: Readonly<Record<string, boolean>> | undefined,
): void {
  if (defines === undefined) {
    return;
  }
  const raw: unknown = defines;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    refuse(null, "defines must be an object of named booleans");
  }
  const names = Object.keys(defines);
  if (names.length > MAX_SHADER_GRAPH_DEFINES) {
    refuse(
      null,
      `${String(names.length)} defines exceed the limit of ` +
        String(MAX_SHADER_GRAPH_DEFINES),
    );
  }
  for (const name of names) {
    if (!IDENTIFIER_PATTERN.test(name) || name.length > 64) {
      refuse(null, `define name ${JSON.stringify(name)} must be an identifier`);
    }
    if (typeof defines[name] !== "boolean") {
      refuse(null, `define ${JSON.stringify(name)} must be a boolean`);
    }
  }
}

/**
 * The canonical, sorted define-set key (`"A=1,B=0"`) that joins the structural
 * cache key: the same set always yields the same string, whatever the
 * insertion order. Absent defines yield `""`.
 */
export function shaderDefineKey(
  defines: Readonly<Record<string, boolean>> | undefined,
): string {
  if (defines === undefined) {
    return "";
  }
  const names = Object.keys(defines);
  const count = names.length;
  if (count === 0) {
    return "";
  }
  if (count === 1) {
    const name = names[0];
    return `${name}=${defines[name] ? "1" : "0"}`;
  }
  names.sort();
  let key = `${names[0]}=${defines[names[0]] ? "1" : "0"}`;
  for (let i = 1; i < count; i += 1) {
    const name = names[i];
    key += `,${name}=${defines[name] ? "1" : "0"}`;
  }
  return key;
}

interface SpecializationEntry {
  readonly used: ReadonlySet<string>;
  readonly cache: Map<string, ShaderGraph>;
}

const specializations = /* @__PURE__ */ new WeakMap<
  ShaderGraph,
  SpecializationEntry
>();

/**
 * Resolves a graph's compile-time defines: returns a frozen graph with
 * `overrides` merged over the graph's own defines (names must be read by a
 * `"select"` node — a typo is refused). Memoised per source graph on the
 * sorted define key, so equal define sets return the identical object and a
 * backend's identity fast path hits; sets whose emitted source is equal then
 * share one program through the backend's source cache.
 */
export function specializeShaderGraph(
  graph: ShaderGraph,
  overrides: Readonly<Record<string, boolean>>,
): ShaderGraph {
  let entry = specializations.get(graph);
  if (entry === undefined) {
    analyzeAndFreezeShaderGraph(graph);
    const used = new Set<string>();
    for (let i = 0; i < graph.nodes.length; i += 1) {
      const node = graph.nodes[i];
      if (node.kind === "select") {
        used.add(node.define);
      }
    }
    entry = { used, cache: new Map() };
    specializations.set(graph, entry);
  }
  const overrideNames = Object.keys(overrides);
  if (overrideNames.length > 1) {
    overrideNames.sort();
  }
  const merged: Record<string, boolean> =
    graph.defines === undefined ? {} : { ...graph.defines };
  for (let i = 0; i < overrideNames.length; i += 1) {
    const name = overrideNames[i];
    if (!entry.used.has(name)) {
      refuse(null, `define ${JSON.stringify(name)} is read by no select node`);
    }
    const val = overrides[name];
    if (typeof val !== "boolean") {
      refuse(null, `define ${JSON.stringify(name)} must be a boolean`);
    }
    merged[name] = val;
  }
  const mergedNames = Object.keys(merged);
  if (mergedNames.length > MAX_SHADER_GRAPH_DEFINES) {
    validateDefines(merged);
  }
  if (mergedNames.length > 1) {
    mergedNames.sort();
  }
  let key = "";
  for (let i = 0; i < mergedNames.length; i += 1) {
    const name = mergedNames[i];
    const part = `${name}=${merged[name] ? "1" : "0"}`;
    key = i === 0 ? part : `${key},${part}`;
  }
  let result = entry.cache.get(key);
  if (result === undefined) {
    validateDefines(merged);
    const sorted: Record<string, boolean> = {};
    for (let i = 0; i < mergedNames.length; i += 1) {
      const name = mergedNames[i];
      sorted[name] = merged[name];
    }
    // `graph` and every node inside `graph.nodes` are already deeply frozen.
    const next: ShaderGraph = { ...graph, defines: Object.freeze(sorted) };
    Object.freeze(next);
    frozenGraphs.add(next);
    entry.cache.set(key, next);
    result = next;
  }
  return result;
}

/**
 * Freezes `graph` in place — the object, its node array, every node, and
 * every node's component array — and returns it. RFC 0001: *the graph is
 * immutable*; a `NodeMaterial` freezes what it is handed, so the program a
 * backend caches on the graph can never drift from the graph that keyed it,
 * and `Material.version` keeps meaning what it means (render state is read
 * per draw, never cached — a mutable graph would make the *program* cacheable
 * on a counter that deliberately does not move).
 */
export function freezeShaderGraph(graph: ShaderGraph): ShaderGraph {
  if (frozenGraphs.has(graph)) {
    return graph;
  }
  for (const node of graph.nodes) {
    if (node.kind === "constant") {
      Object.freeze(node.value);
    } else if (node.kind === "materialXNoise") {
      Object.freeze(node.parameters);
    } else if (node.kind === "arrayElement") {
      Object.freeze(node.elements);
    } else if (node.kind === "compose") {
      Object.freeze(node.parts);
    } else if (node.kind === "ternary") {
      Object.freeze(node.inputs);
    } else if (node.kind === "texture") {
      if (node.grad) Object.freeze(node.grad);
      if (node.offset) Object.freeze(node.offset);
    }
    Object.freeze(node);
  }
  Object.freeze(graph.nodes);
  if (graph.attachments) Object.freeze(graph.attachments);
  if (graph.alphaDiscard) Object.freeze(graph.alphaDiscard);
  if (graph.clipDistances) Object.freeze(graph.clipDistances);
  if (graph.defines !== undefined) {
    Object.freeze(graph.defines);
  }
  Object.freeze(graph);
  frozenGraphs.add(graph);
  return graph;
}

const tangentGraphs = /* @__PURE__ */ new WeakMap<ShaderGraph, ShaderGraph>();
/** Fragment output location by name, with the primary color at zero. Unknown names return -1. */
export function shaderColorAttachmentIndex(
  graph: ShaderGraph,
  name: string,
): number {
  if (name === "output") return 0;
  const fields = Object.keys(graph.attachments ?? {});
  const index = fields.indexOf(name);
  return index < 0 ? -1 : index + 1;
}

/** Selects an authored tangent frame for surface graphs that request geometry-dependent normal mapping. */
export function graphForTangentStream(
  graph: ShaderGraph,
  hasTangents: boolean,
): ShaderGraph {
  if (!hasTangents || graph.defines?.geometryTangents !== false) return graph;
  let variant = tangentGraphs.get(graph);
  if (!variant) {
    variant = specializeShaderGraph(graph, { geometryTangents: true });
    tangentGraphs.set(graph, variant);
  }
  return variant;
}
