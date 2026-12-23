import {
  CacheSweepSchedule,
  WeakOwners,
  materialXNoiseSource,
  materialXNoiseCall,
} from "@fourjs/render";
import {
  isShaderComparison,
  isShaderIntegerType,
  shaderIntegerLiteral,
  shaderVaryingName,
  shaderPackingExpression,
  resolveNodeEnvironment,
  writeEffectViewport,
  type EffectDestinationRect,
} from "@fourjs/render";
import { bindColorFramebuffer } from "./gl-color-framebuffer.js";
import type { RenderTargetRecord } from "./gl-render-target.js";
import {
  effectColorAttachments,
  effectAttachmentFeedback,
  type EffectRenderPass,
} from "@fourjs/render";

import type { Node as SceneRoot } from "@fourjs/scene";
import { integerSampleType } from "@fourjs/render";
import { ALPHA_HASH_GLSL } from "./alpha-hash.js";
import { GlNamedAttributes } from "./gl-named-attributes.js";
import { drawGeometryRange, type GeometryRecord } from "./gl-geometry.js";
import type { NodeRenderItem, ShaderCustomAttribute } from "@fourjs/render";
import { resolveTexture, type TextureDrawTarget } from "./resolve-texture.js";
import type { TextureCache } from "./gl-texture.js";
import type { RenderTargetCache } from "./gl-render-target.js";
import { GL, type GlTexture, useFogProgram } from "./gl-program.js";
/**
 * The node-material pipeline (§60, §62; RFC 0001 — gap R-14): a GLSL ES 3.00
 * emitter over `@fourjs/materials`' shader-graph IR, a program class, and the
 * per-context structural program cache — reached only through
 * {@link registerNodeMaterialPipeline}.
 *
 * ## No user shader source, at any tier
 *
 * Nothing here accepts GLSL text from outside this repository. The emitter's
 * input is the closed-operator graph (`ShaderGraph`, read through the types
 * `@fourjs/render` re-exposes — the frozen §3.1 row is untouched), and its
 * output is a pure, deterministic function of that graph: nodes are visited
 * in **array order** (§33 — the rule is written for simulation, and applying
 * it here is what makes the emitted source, and therefore the program-cache
 * key, a function of the graph rather than of construction history), and the
 * MVP compiler performs **no algebraic optimisation** — dead-node elimination
 * (unreachable from `color`/`positionOffset`) is the only transform, because
 * reassociating float expressions changes pixels and §92's pixel-golden tier
 * would then be gated on a compiler's mood (RFC 0001 §3).
 *
 * ## One program per graph structure, not per material
 *
 * {@link GlNodeProgramCache} keys compiled programs on the emitted source —
 * the structural key: two graphs that emit the same GLSL are the same program
 * — with a `WeakMap` identity fast path per graph object. A thousand
 * `NodeMaterial`s sharing one graph therefore share one program; their
 * uniform values differ per draw (`setMaterial`). This is the same
 * CPU-descriptor/GPU-cache split `GeometryCache`, `TextureCache` and
 * `RenderTargetCache` already use — the fourth instance, as the RFC counted.
 *
 * ## Lazy in both directions (the pipeline-cost law)
 *
 * Nothing here is reachable from `WebglRenderer` — the renderer imports only
 * the registry slot (`node-pipeline-registry.ts`), and this module links into
 * a bundle only when the application calls
 * {@link registerNodeMaterialPipeline}. And registration compiles nothing:
 * programs compile per graph on the renderer's first draw that needs them,
 * inside the frame's `try` — a driver refusal costs that graph's draws (§61,
 * latched per context by the cache), never the frame — so a scene with no
 * node material issues the byte-identical GL sequence it always did
 * (RFC 0001's acceptance gate, asserted by transcript in
 * `tests/integration/node-materials.test.ts`).
 *
 * ## Uniform transport (a deliberate padding rule)
 *
 * This backend's GL budget (`WebglContext`) has `uniformMatrix3fv` for the
 * lit/standard normal-matrix hoist; it still has no `uniform2fv`. A `vec2`
 * uniform is **declared `vec4`** and read `.xy`, and a node-material `mat3`
 * uniform is still **declared `mat4`** and read `mat3(...)` so this pipeline's
 * transcripts stay padded rather than growing a second 3×3 upload path.
 * Uploads pad with zeroes (identity in the mat4's last column). The IR type,
 * the reflection, and `setUniform`'s validation all stay `vec2`/`mat3`; only
 * the GLSL declaration and the upload widen. Deterministic, driver-portable,
 * and invisible to authors.
 */

import { DEV, FourError, devWarnOnce, type Disposable } from "@fourjs/core";
import type { Matrix4 } from "@fourjs/math";
import {
  analyzeShaderGraph,
  graphForTangentStream,
  MAX_PUNCTUAL_LIGHTS,
  resolveShaderSelect,
  SHADER_LIGHT_ARRAY_TYPES,
  SHADER_LIGHT_SLOTS,
  type SceneLights,
  type GraphEffect,
  type ShaderLightMember,
  createShaderSourceMap,
  type ShaderSourceMap,
  type ShaderAttributeName,
  type ShaderDomain,
  type ShaderGraph,
  type ShaderGraphAnalysis,
  type ShaderNode,
  type ShaderUniformReflection,
  type ShaderValueType,
} from "@fourjs/render";

import {
  createLinkedProgram,
  PUNCTUAL_PROFILE_GLSL,
  SHADOW_TEXTURE_UNIT,
  SHADOW_GLSL,
  ShadowUniforms,
  matrixScratch,
  uploadMatrix4,
  requireUniform,
  type GlProgramHandle,
  type GlUniformLocation,
  type WebglContext,
} from "./gl-program.js";
import {
  NODE_SURFACE_TEXTURE_UNIT_BASE,
  setNodeMaterialPipelineFactory,
  type NodeItemMaterial,
  type NodeMaterialProgram,
  type NodeMaterialPrograms,
} from "./node-pipeline-registry.js";

import { GlNodeUniformBlock } from "./gl-node-uniform-block.js";

const effectUniformScratch = new Float32Array(1);

/** What the emitter hands the program class — source plus binding metadata. */
export interface EmittedNodeShader {
  /** Number of WEBGL_clip_cull_distance planes enabled for this draw. */
  readonly hardwareClipCount?: number;
  readonly tangentFrame?: boolean;
  readonly customAttributes?: readonly ShaderCustomAttribute[];
  readonly domain: ShaderDomain;
  /** Whether the surface fragment reads directional shadow visibility. */
  readonly directionalShadow?: true;
  /** The graph selects a directional shadow other than the primary light. */
  readonly selectedSun?: true;
  /** The graph reads a light-object-selected shadow from the active atlas. */
  readonly lightShadow?: true;
  /** The graph samples the active positional angular profile. */
  readonly lightProfile?: true;
  readonly uniformBlock?: boolean;
  readonly vertex: string;
  readonly fragment: string;
  readonly sourceMap: {
    readonly vertex: ShaderSourceMap;
    readonly fragment: ShaderSourceMap;
  };
  /** Whether any reachable node reads §9 render time. */
  readonly usesTime: boolean;
  /** The screen program reads the destination extent. */
  readonly usesScreenSize?: boolean;
  readonly usesScreenDPR?: boolean;
  /** The shader reads the active viewport rectangle. */
  readonly usesViewport?: boolean;
  /** Opaque output with no discard test can compile out opacity entirely. */
  readonly ignoresOpacity?: boolean;
  /** A custom clip output can let the driver eliminate the standard transform uniforms. */
  readonly customClip?: boolean;
  /** Reachable uniforms, reflection order (§33). */
  readonly uniforms: readonly ShaderUniformReflection[];
  /** Reachable sampler names, reflection order (§33). */
  readonly textures: readonly string[];
  /** The §68 light-block members the fragment stage reads, reflection order. */
  readonly lights: readonly ShaderLightMember[];
}

/** How each attribute is declared in the vertex stage (R-19's four slots). */
const ATTRIBUTE_DECLARATIONS: Readonly<Record<ShaderAttributeName, string>> = {
  position: "layout(location = 0) in vec3 position;",
  normal: "layout(location = 1) in vec3 normal;",
  uv: "layout(location = 2) in vec2 uv;",
  tangent: "",
  worldTangent: "layout(location=15) in vec4 tangent;",
  worldBitangent: "",
  uv1: "layout(location = 2) in vec4 packedUv;\n#define uv packedUv.xy\n#define uv1 packedUv.zw",
  color: "layout(location = 3) in vec4 vertexColor;",
};

/** The vertex-stage expression each attribute reads. */
const VERTEX_ATTRIBUTE_REFERENCES: Readonly<
  Record<ShaderAttributeName, string>
> = {
  position: "position",
  normal: "normal",
  uv: "uv",
  tangent: "tangent",
  worldTangent: "worldTangent",
  worldBitangent: "worldBitangent",
  uv1: "uv1",
  color: "vertexColor",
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
  position: "vec3",
  normal: "vec3",
  uv: "vec2",
  tangent: "vec4",
  worldTangent: "vec3",
  worldBitangent: "vec3",
  uv1: "vec2",
  color: "vec4",
};

/** Fixed attribute order — declaration order is location order, always. */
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

/**
 * The full-screen-triangle vertex stage every `"screen"` program shares —
 * `gl-effect.ts`'s idiom with this pipeline's varying name: three corners
 * from `gl_VertexID`, uv running 0..1 across the visible surface, `v = 0` the
 * bottom edge (§7a Y-up; no flip anywhere).
 */
const SCREEN_VERTEX_SHADER_SOURCE = `#version 300 es
out vec2 v_uv;

void main() {
  v_uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** A number as a GLSL float literal — deterministic, exact for every finite value. */
function glslNumber(value: number): string {
  const text = String(value);
  return /[.e]/i.test(text) ? text : `${text}.0`;
}

/** The GLSL type a uniform of `type` is declared as — the padding rule. */
function uniformDeclarationType(type: ShaderValueType): string {
  if (type === "vec2" || type === "mat2") {
    return "vec4";
  }
  if (type === "mat3") {
    return "mat4";
  }
  return type;
}

/** The expression that reads uniform `name` back at its IR type. */
function uniformReadExpression(name: string, type: ShaderValueType): string {
  if (type === "mat2") return `mat2(u_${name}.xy, u_${name}.zw)`;
  if (type === "vec2") {
    return `u_${name}.xy`;
  }
  if (type === "mat3") {
    return `mat3(u_${name})`;
  }
  return `u_${name}`;
}

/** GLSL operator/function per binary op. */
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

/** The GLSL expression computing `node`, referencing locals `n<id>`. */
function nodeExpression(
  node: ShaderNode,
  index: number,
  resultType: ShaderValueType,
  stage: "vertex" | "fragment",
  uniformBlock: boolean,
  types: readonly ShaderValueType[],
  defines: Readonly<Record<string, boolean>> | undefined,
  selectedSun: boolean,
): string {
  switch (node.kind) {
    case "constant":
      if (isShaderIntegerType(node.type))
        return shaderIntegerLiteral(node.type, node.value, false);
      return node.value.length === 1
        ? glslNumber(node.value[0])
        : `${node.type}(${node.value.map(glslNumber).join(", ")})`;
    case "uniform":
      if (uniformBlock && node.type === "float") return `u_${node.name}.x`;
      if (uniformBlock && node.type === "vec3") return `u_${node.name}.xyz`;
      return uniformReadExpression(node.name, node.type);
    case "materialXNoise":
      return materialXNoiseCall(node, types, false);
    case "lightProfile":
      return `nodeLightProfile(int(n${node.slot}), n${node.position})`;
    case "lightShadow":
      return `(useShadow ? nodeLightShadow(n${node.slot}, n${node.position}, n${node.normal}) : 1.0)`;
    case "directionalShadow":
      return `(useShadow ? ${selectedSun ? `selectedSun(${node.lightIndex ?? 0}, ` : "shadowFactor("}n${node.position}, n${node.normal}) : 1.0)`;
    case "matcapUv":
      return `matcapUv(n${String(node.position)}, n${String(node.normal)}, n${String(node.eye)}, ${node.worldNormal ? "true" : "false"})`;
    case "customAttribute":
      return `${stage === "vertex" ? "a" : "v"}_named_${node.name}`;
    case "attribute":
      return stage === "vertex"
        ? VERTEX_ATTRIBUTE_REFERENCES[node.name]
        : VARYING_NAMES[node.name];
    case "textureSize":
      return `vec2(textureSize(s_${node.name}, int(n${String(node.level)})).xy)`;
    case "texture": {
      const d = node.offset;
      const delta = d
        ? d.length === 3
          ? `ivec3(${+d[0]}, ${+d[1]}, ${+d[2]})`
          : `ivec2(${+d[0]}, ${+d[1]})`
        : "";
      const suffix = delta ? "Offset" : "";
      const offset = delta ? ", " + delta : "";
      if (node.gather !== undefined) {
        const shift = delta
          ? ` + vec2(${delta}) / vec2(textureSize(s_${node.name}, 0))`
          : "";
        return `gatherChannel(s_${node.name}, n${String(node.uv)}${shift}, ${node.gather})`;
      }
      if (node.load)
        return `texelFetch${suffix}(s_${node.name}, ${node.dimension === "array" || node.dimension === "3d" ? "ivec3" : "ivec2"}(n${String(node.uv)}), int(n${String(node.level)})${offset})`;
      if (node.integer)
        return `vec4(texelFetch(s_${node.name}, clamp(ivec2(n${node.uv}), ivec2(0), textureSize(s_${node.name},0)-ivec2(1)), 0))`;
      if (node.grad)
        return `textureGrad${suffix}(s_${node.name}, n${node.uv}, n${node.grad[0]}, n${node.grad[1]}${offset})`;
      if (node.level !== undefined)
        return `textureLod${suffix}(s_${node.name}, n${node.uv}, n${node.level}${offset})`;
      // GLSL takes the optional mip bias after the offset.
      return `texture${suffix}(s_${node.name}, n${node.uv}${offset}${node.bias !== undefined ? ", n" + node.bias : ""})`;
    }
    case "modelMatrix":
    case "viewProjection":
      return node.kind === "modelMatrix" ? "model" : "viewProjection";
    case "modelViewProjection":
      return "(viewProjection * model)";
    case "meshIndex":
      if (stage === "fragment") return `v_value${index}`;
      return node.scope === "vertex"
        ? "uint(gl_VertexID)"
        : "uint(gl_InstanceID)";
    case "interpolate":
      return shaderVaryingName(node.source, node.mode);
    case "viewport":
      return "passViewport";
    case "screenSize":
      return "destinationSize.xy";
    case "screenDPR":
      return "screenPixelRatio";
    case "screenCoordinate":
      return "vec2(gl_FragCoord.x, destinationSize.y - gl_FragCoord.y)";
    case "fragmentDepth":
      return "gl_FragCoord.z";
    case "pointUV":
      return "vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)";
    case "fragmentPixel":
      return "gl_FragCoord.xy";
    case "faceDirection":
      return "(gl_FrontFacing ? 1.0 : -1.0)";
    case "time":
      return "time";
    case "arrayElement": {
      const size = node.elements.length;
      const args = node.elements.map((id) => `n${id}`).join(", ");
      const at = `clamp(n${node.index}, 0.0, ${size - 1}.0)`;
      return `${resultType}[${size}](${args})[int(${at})]`;
    }
    case "compose":
      return `${node.type}(${node.parts
        .map((part) => `n${String(part)}`)
        .join(", ")})`;
    case "bitcast": {
      const source = types[node.source];
      const value = `n${node.source}`;
      if (source === node.type) return value;
      if (!isShaderIntegerType(source))
        return (
          (node.type.startsWith("u") ? "floatBitsToUint" : "floatBitsToInt") +
          "(" +
          value +
          ")"
        );
      if (!isShaderIntegerType(node.type))
        return (
          (source.startsWith("u") ? "uintBitsToFloat" : "intBitsToFloat") +
          "(" +
          value +
          ")"
        );
      return `${node.type}(${value})`;
    }
    case "swizzle":
      return `n${String(node.source)}.${node.pattern}`;
    case "unary": {
      const source = `n${String(node.source)}`;
      const packed = shaderPackingExpression(node.op, source, false);
      if (packed !== undefined) return packed;
      if (node.op === "bitNot") return `(~${source})`;
      if (node.op === "negate") {
        return `(-${source})`;
      }
      if (node.op === "saturate") {
        return `clamp(${source}, 0.0, 1.0)`;
      }
      if (node.op === "angle") {
        // GLSL ES 3.00 two-argument `atan(y, x)` is atan2; there is no `angle`.
        return `atan(${source}.y, ${source}.x)`;
      }
      return `${node.op}(${source})`;
    }
    case "binary": {
      if (node.op === "dot4I8Packed" || node.op === "dot4U8Packed")
        return shaderPackingExpression(
          node.op,
          `n${node.left}`,
          false,
          `n${node.right}`,
        )!;
      if (isShaderComparison(node.op))
        return `(n${String(node.left)} ${node.op} n${String(node.right)} ? 1.0 : 0.0)`;
      const operator = BINARY_OPERATORS[node.op];
      let left = `n${String(node.left)}`;
      let right = `n${String(node.right)}`;
      if (operator !== undefined) return `(${left} ${operator} ${right})`;
      const leftType = types[node.left],
        rightType = types[node.right];
      if (leftType !== rightType) {
        if (leftType === "float") left = `${rightType}(${left})`;
        else right = `${leftType}(${right})`;
      }
      const name = node.op === "atan2" ? "atan" : node.op;
      return `${name}(${left}, ${right})`;
    }
    case "ternary": {
      if (node.op === "choose") {
        const [cond, yes, no] = node.inputs.map(String);
        return `(n${cond} != 0.0 ? n${yes} : n${no})`;
      }
      const type = types[node.inputs[node.op === "smoothstep" ? 2 : 0]];
      const args = node.inputs.map((input) => {
        const name = "n" + String(input);
        return (node.op === "clamp" || node.op === "smoothstep") &&
          types[input] !== type
          ? `${type}(${name})`
          : name;
      });
      const op = node.op === "faceForward" ? "faceforward" : node.op;
      return `${op}(${args.join(", ")})`;
    }
    case "mix": {
      const endpoint = (id: number) =>
        types[id] === resultType ? `n${id}` : `${resultType}(n${id})`;
      return `mix(${endpoint(node.a)}, ${endpoint(node.b)}, n${node.t})`;
    }
    case "select":
      // The dead branch was never marked reachable, so it has no local.
      return `n${String(resolveShaderSelect(node, defines))}`;
    case "storage":
      // Unreachable through `emitShaderGraphGlsl`, which refuses storage
      // first; kept so the switch is total over the closed union.
      throw new RangeError(STORAGE_REFUSAL);
    default: {
      const name = LIGHT_UNIFORM_NAMES[node.member];
      if (node.index === undefined) return name;
      const index = `clamp(int(n${String(node.index)}), 0, ${String(SHADER_LIGHT_SLOTS - 1)})`;
      return node.member === "punctualDecay"
        ? `nodeDecay(${index})`
        : `${name}[${index}]`;
    }
  }
}

/** §82's WebGL answer: GLSL ES 3.00 has no storage buffers (capability absent). */
const STORAGE_REFUSAL =
  "§82: storage-buffer nodes need WebGPU; WebGL 2 has no storage buffers, " +
  "so this graph is not emitted on this backend.";

/** The fragment uniform each `"light"` member reads (§68). */
const LIGHT_UNIFORM_NAMES: Readonly<Record<ShaderLightMember, string>> = {
  ambient: "l_ambient",
  directionalDirection: "l_direction",
  directionalColor: "l_color",
  cameraPosition: "l_camera",
  punctualCount: "l_count",
  punctualPosition: "l_positions",
  punctualColor: "l_colors",
  punctualDirection: "l_directions",
  punctualParams: "l_params",
  punctualDecay: "l_falloff",
};

/** GLSL declarations for the light members a graph reads, reflection order. */
function emitLightDeclarations(
  members: readonly ShaderLightMember[],
  profile = false,
): string {
  let out = "";
  for (const member of members) {
    const name = LIGHT_UNIFORM_NAMES[member];
    if (member === "punctualDecay") {
      out += `uniform vec4 ${name}[${String(Math.ceil(MAX_PUNCTUAL_LIGHTS / 4) * (profile ? 2 : 1))}];\nfloat nodeDecay(int i) { if (i >= ${String(MAX_PUNCTUAL_LIGHTS)}) return 2.0; float packedValue = ${name}[i / 4][i % 4]; return packedValue > 0.0 ? packedValue - 1.0 : 2.0; }\n`;
    } else if (member === "punctualCount") {
      out += `uniform float ${name};\n`;
    } else if (Object.hasOwn(SHADER_LIGHT_ARRAY_TYPES, member)) {
      const type =
        SHADER_LIGHT_ARRAY_TYPES[
          member as keyof typeof SHADER_LIGHT_ARRAY_TYPES
        ];
      out += `uniform ${type} ${name}[${String(SHADER_LIGHT_SLOTS)}];\n`;
    } else {
      out += `uniform vec3 ${name};\n`;
    }
  }
  return out;
}

/** One `T nK = expr;` line per reachable node, in array order (§33). */
function emitLocals(
  graph: ShaderGraph,
  analysis: ShaderGraphAnalysis,
  reachable: readonly boolean[],
  stage: "vertex" | "fragment",
  selectedSun = false,
): string {
  let out = "";
  for (let index = 0; index < graph.nodes.length; index += 1) {
    if (!reachable[index]) {
      continue;
    }
    const node = graph.nodes[index];
    if (
      node.kind === "unary" &&
      (node.op === "countLeadingZeros" ||
        node.op === "countTrailingZeros" ||
        node.op === "countOneBits")
    ) {
      const type = analysis.nodeTypes[index];
      const unsigned = type === "int" ? "uint" : type.replace(/^i/, "u");
      const v = "bits" + String(index);
      out += `  ${unsigned} ${v} = ${unsigned}(n${node.source});\n`;
      if (node.op === "countLeadingZeros") {
        // Propagate the highest set bit downwards and count its complement.
        for (const shift of [1, 2, 4, 8, 16])
          out += `  ${v} |= ${v} >> ${shift}u;\n`;
        out += `  ${v} = ~${v};\n`;
      } else if (node.op === "countTrailingZeros") {
        // The mask below the lowest set bit is all ones for a zero input.
        out += `  ${v} = (${v} & (0u - ${v})) - 1u;\n`;
      }
      // Parallel population count, using only GLSL ES 3.00 integer operations.
      out += `  ${v} -= (${v} >> 1u) & 0x55555555u;\n`;
      out += `  ${v} = (${v} & 0x33333333u) + ((${v} >> 2u) & 0x33333333u);\n`;
      out += `  ${type} n${index} = ${type}((((${v} + (${v} >> 4u)) & 0x0f0f0f0fu) * 0x01010101u) >> 24u);\n`;
      continue;
    }
    const expression = nodeExpression(
      node,
      index,
      analysis.nodeTypes[index],
      stage,
      graph.uniformTransport === "std140",
      analysis.nodeTypes,
      graph.defines,
      selectedSun,
    );
    const qualifier =
      node.kind === "constant" && node.precision ? node.precision + "p " : "";
    out += `  ${qualifier}${analysis.nodeTypes[index]} n${String(index)} = ${expression};\n`;
    if (
      stage === "fragment" &&
      graph.domain === "surface" &&
      index === graph.coverage
    )
      out += `  if (n${String(index)} <= 0.0) discard;\n`;
  }
  return out;
}

/** The `uniform` declarations one stage needs, node order, deduplicated. */
function emitUniformDeclarations(
  graph: ShaderGraph,
  reachable: readonly boolean[],
): string {
  if (graph.uniformTransport === "std140") {
    const uniforms = analyzeShaderGraph(graph).reflection.uniforms;
    if (uniforms.length === 0) return "";
    return (
      "layout(std140) uniform FourNodeUniforms {\n" +
      uniforms
        .map(
          ({ name, type, precision }) =>
            `  ${precision ? precision + "p " : ""}${type === "mat3" || type === "mat4" ? "mat4" : "vec4"} u_${name};\n`,
        )
        .join("") +
      "};\n"
    );
  }
  let out = "";
  const seen = new Set<string>();
  for (let index = 0; index < graph.nodes.length; index += 1) {
    const node = graph.nodes[index];
    if (!reachable[index] || node.kind !== "uniform" || seen.has(node.name)) {
      continue;
    }
    seen.add(node.name);
    out += `uniform ${node.precision ? node.precision + "p " : ""}${uniformDeclarationType(node.type)} u_${node.name};\n`;
  }
  return out;
}

/** `uniform float time;` where the stage's subgraph reads it, else nothing. */
function emitTimeDeclaration(
  graph: ShaderGraph,
  reachable: readonly boolean[],
): string {
  for (let index = 0; index < graph.nodes.length; index += 1) {
    if (reachable[index] && graph.nodes[index].kind === "time") {
      return "uniform float time;\n";
    }
  }
  return "";
}

/** The attributes one subgraph reads, in fixed location order. */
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

/**
 * Emits GLSL ES 3.00 for `graph` — both stages plus the binding metadata the
 * program class resolves locations from. Request `writePointSize` for a surface
 * vertex shader that can also draw one-pixel point lists. Set
 * `supportsClipDistances` only when WEBGL_clip_cull_distance is enabled and
 * the plane count fits MAX_CLIP_DISTANCES_WEBGL. Otherwise the fragment
 * stage tests interpolated distances.
 *
 * Pure and deterministic: the same graph emits the same bytes, every time, on
 * every platform (§33 — pinned by `tests/determinism/`'s golden). Validation
 * is `analyzeShaderGraph`'s and throws its `RangeError` for a malformed
 * graph; a graph that validates always emits.
 */
export function emitShaderGraphGlsl(
  graph: ShaderGraph,
  writePointSize = false,
  supportsClipDistances = false,
): EmittedNodeShader {
  const analysis = analyzeShaderGraph(graph);
  if (analysis.reflection.storage.length > 0) {
    throw new RangeError(STORAGE_REFUSAL);
  }
  const usesTime = graph.nodes.some(
    (node, index) =>
      node.kind === "time" &&
      (analysis.colorReachable[index] || analysis.offsetReachable[index]),
  );
  const textures = analysis.reflection.textures.map((record) => record.name);
  const fragmentNoise = materialXNoiseSource(
    graph,
    false,
    analysis.colorReachable,
  );
  const fragmentHeader =
    "#version 300 es\nprecision highp float;\n" +
    (analysis.nodeTypes.some(isShaderIntegerType) || fragmentNoise !== ""
      ? "precision highp int;\n"
      : "") +
    fragmentNoise +
    "\n";

  if (graph.domain === "screen") {
    const usesViewport = graph.nodes.some(
      (node, i) => analysis.colorReachable[i] && node.kind === "viewport",
    );
    const usesScreenSize = graph.nodes.some(
      (node, i) =>
        analysis.colorReachable[i] &&
        (node.kind === "screenSize" || node.kind === "screenCoordinate"),
    );
    const usesScreenDPR = graph.nodes.some(
      (node, i) => analysis.colorReachable[i] && node.kind === "screenDPR",
    );
    const varyingLine =
      attributesUsed(graph, analysis.colorReachable).length > 0
        ? "in vec2 v_uv;\n"
        : "";
    const extra = Object.values(graph.attachments ?? {});
    const declarations = extra.length
      ? [
          "layout(location=0) out vec4 fragColor;",
          ...extra.map(
            (_, i) => `layout(location=${i + 1}) out vec4 fragExtra${i};`,
          ),
        ].join("\n")
      : "out vec4 fragColor;";
    const fragment =
      fragmentHeader +
      varyingLine +
      (usesViewport ? "uniform vec4 passViewport;\n" : "") +
      (usesScreenSize ? "uniform vec4 destinationSize;\n" : "") +
      (usesScreenDPR ? "uniform float screenPixelRatio;\n" : "") +
      emitTimeDeclaration(graph, analysis.colorReachable) +
      emitUniformDeclarations(graph, analysis.colorReachable) +
      textures.map((name) => `uniform sampler2D s_${name};\n`).join("") +
      "\n" +
      declarations +
      "\n\nvoid main() {\n" +
      emitLocals(graph, analysis, analysis.colorReachable, "fragment") +
      (graph.coverage === undefined
        ? ""
        : `  if (n${graph.coverage} <= 0.0) discard;\n`) +
      extra.map((id, i) => `  fragExtra${i} = n${id};\n`).join("") +
      `  fragColor = n${String(graph.color)};\n}\n`;
    return {
      domain: "screen",
      ...(usesScreenSize && { usesScreenSize: true }),
      ...(usesScreenDPR && { usesScreenDPR: true }),
      ...(usesViewport && { usesViewport: true }),
      ...(graph.uniformTransport === "std140" &&
      analysis.reflection.uniforms.length > 0
        ? { uniformBlock: true }
        : {}),
      vertex: SCREEN_VERTEX_SHADER_SOURCE,
      sourceMap: {
        vertex: createShaderSourceMap(SCREEN_VERTEX_SHADER_SOURCE),
        fragment: createShaderSourceMap(fragment, "fragment"),
      },
      fragment,
      usesTime,
      uniforms: analysis.reflection.uniforms,
      textures,
      lights: [],
    };
  }

  // Surface domain. The vertex stage evaluates the (optional) displacement
  // subgraph and forwards a varying for every attribute the colour subgraph
  // reads; the fragment stage evaluates the colour subgraph.
  const clipDistances = graph.clipDistances ?? [];
  const hardwareClip = supportsClipDistances && clipDistances.length > 0;
  const clipGroups = Array.from(
    { length: hardwareClip ? 0 : Math.ceil(clipDistances.length / 4) },
    (_, i) => clipDistances.slice(i * 4, i * 4 + 4),
  );
  const fragmentAttributes = attributesUsed(graph, analysis.colorReachable);
  const rule = graph.alphaDiscard;
  if (rule?.hash && !fragmentAttributes.includes("position"))
    fragmentAttributes.push("position");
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
  let vertex =
    "#version 300 es\n" +
    (hardwareClip ? "#extension GL_ANGLE_clip_cull_distance : require\n" : "") +
    materialXNoiseSource(graph, false, analysis.offsetReachable);
  for (const name of ATTRIBUTE_ORDER) {
    if (declared.has(name) && !(name === "uv" && declared.has("uv1"))) {
      vertex += `${ATTRIBUTE_DECLARATIONS[name]}\n`;
    }
  }
  const custom = analysis.reflection.customAttributes ?? [];
  if (usesTangent && custom.length > 11)
    throw new RangeError(
      "Named attributes exceed the available locations with a tangent frame.",
    );
  const fragmentCustom = custom.filter(({ name }) =>
    graph.nodes.some(
      (node, index) =>
        analysis.colorReachable[index] &&
        node.kind === "customAttribute" &&
        node.name === name,
    ),
  );
  for (const [index, field] of custom.entries()) {
    vertex += `layout(location = ${String(index + 4)}) in ${field.type} a_named_${field.name}; // ${field.rate}\n`;
  }
  for (const field of fragmentCustom)
    vertex += `out ${field.type} v_named_${field.name};\n`;
  vertex += "\nuniform mat4 viewProjection;\nuniform mat4 model;\n";
  const crossingDeclarations = (direction: "in" | "out") => {
    let declarations = "";
    for (const { source: id, mode } of analysis.varyingFields) {
      const type = analysis.nodeTypes[id];
      const qualifier =
        mode === "centroid"
          ? "centroid "
          : mode === "flat" || isShaderIntegerType(type)
            ? "flat "
            : "";
      declarations += `${qualifier}${direction} ${type} ${shaderVaryingName(id, mode)};\n`;
    }
    return declarations;
  };
  vertex += crossingDeclarations("out");
  if (
    graph.nodes.some(
      (n, i) => n.kind === "light" && analysis.offsetReachable[i],
    )
  )
    vertex += emitLightDeclarations(["cameraPosition"]);
  vertex += emitTimeDeclaration(graph, analysis.offsetReachable);
  vertex += emitUniformDeclarations(graph, analysis.offsetReachable);
  for (const name of fragmentAttributes) {
    vertex += `out ${VARYING_TYPES[name]} ${VARYING_NAMES[name]};\n`;
  }
  const samplerTypes = {
    "2d": "sampler2D",
    cube: "highp samplerCube",
    array: "highp sampler2DArray",
    "3d": "highp sampler3D",
  };
  const samplerDeclaration = ({
    name,
    dimension,
    integer,
  }: (typeof analysis.reflection.textures)[number]) =>
    `uniform ${integer ? (integer === "sint" ? "highp isampler2D" : "highp usampler2D") : samplerTypes[dimension ?? "2d"]} s_${name};\n`;
  const vertexTextures = new Set(
    graph.nodes.flatMap((node, index) =>
      (node.kind === "texture" || node.kind === "textureSize") &&
      analysis.offsetReachable[index]
        ? [node.name]
        : [],
    ),
  );
  vertex += analysis.reflection.textures
    .filter((t) => vertexTextures.has(t.name))
    .map(samplerDeclaration)
    .join("");
  if (hardwareClip)
    vertex += `out float gl_ClipDistance[${clipDistances.length}];\n`;
  for (const index of clipGroups.keys()) vertex += `out vec4 v_clip${index};\n`;
  vertex += "\nvoid main() {\n";
  if (tangentFrame)
    vertex +=
      "vec3 worldTangent=normalize(mat3(model)*tangent.xyz); vec3 worldBitangent=normalize(cross(transpose(inverse(mat3(model)))*normal,worldTangent)*tangent.w);\n";

  for (const field of fragmentCustom)
    vertex += `  v_named_${field.name} = a_named_${field.name};\n`;
  if (writePointSize) vertex += "  gl_PointSize = 1.0;\n";
  for (const name of fragmentAttributes) {
    vertex += `  ${VARYING_NAMES[name]} = ${VERTEX_ATTRIBUTE_REFERENCES[name]};\n`;
  }
  const offset = graph.positionOffset;
  if (
    graph.clipPosition !== undefined ||
    offset !== undefined ||
    analysis.varyingSources.length ||
    clipDistances.length
  ) {
    vertex += emitLocals(graph, analysis, analysis.offsetReachable, "vertex");
    for (const { source: id, mode } of analysis.varyingFields)
      vertex += `  ${shaderVaryingName(id, mode)} = n${id};\n`;
  }
  if (hardwareClip)
    for (const [i, id] of clipDistances.entries())
      vertex += `  gl_ClipDistance[${i}] = n${id};\n`;
  for (const [i, group] of clipGroups.entries()) {
    const values = group.map((id) => "n" + id);
    while (values.length < 4) values.push("1.0");
    vertex += `  v_clip${i} = vec4(${values.join(", ")});\n`;
  }
  if (graph.clipPosition !== undefined) {
    vertex += `  gl_Position = n${graph.clipPosition};\n}\n`;
  } else if (offset === undefined) {
    vertex +=
      "  gl_Position = viewProjection * model * vec4(position, 1.0);\n}\n";
  } else {
    vertex += `  gl_Position = viewProjection * model * vec4(position + n${String(
      offset,
    )}, 1.0);\n}\n`;
  }

  let fragment = fragmentHeader;
  for (const i of clipGroups.keys()) fragment += `in vec4 v_clip${i};\n`;
  fragment += crossingDeclarations("in");
  for (const name of fragmentAttributes) {
    fragment += `in ${VARYING_TYPES[name]} ${VARYING_NAMES[name]};\n`;
  }
  for (const field of fragmentCustom)
    fragment += `in ${field.type} v_named_${field.name};\n`;
  // §57's opacity multiplies the graph's alpha — the family rule, uploaded
  // per draw and mirrored at GL's initial 0 by the program class.
  fragment += "uniform float opacity;\n";
  fragment += emitTimeDeclaration(graph, analysis.colorReachable);
  fragment += emitUniformDeclarations(graph, analysis.colorReachable);
  const usesMatcap = graph.nodes.some(
    (node, i) => node.kind === "matcapUv" && analysis.colorReachable[i],
  );
  if (
    usesMatcap ||
    graph.nodes.some(
      (node, i) =>
        (node.kind === "modelViewProjection" ||
          node.kind === "modelMatrix" ||
          node.kind === "viewProjection") &&
        analysis.colorReachable[i],
    )
  ) {
    fragment += "uniform mat4 viewProjection;\nuniform mat4 model;\n";
  }
  if (usesMatcap) {
    fragment += `// The perspective clip-W row is parallel to camera forward. Removing its
// component from the projection's Y row also handles off-axis frusta.
vec2 matcapUv(vec3 position, vec3 normal, vec3 eye, bool inWorldSpace) {
  vec3 right = vec3(viewProjection[0].x, viewProjection[1].x, viewProjection[2].x);
  vec3 up = vec3(viewProjection[0].y, viewProjection[1].y, viewProjection[2].y);
  vec3 w = vec3(viewProjection[0].w, viewProjection[1].w, viewProjection[2].w);
  vec3 view = eye - (model * vec4(position,1.0)).xyz;
  if (dot(w, w) > 0.0) {
    up -= w * (dot(up,w) / dot(w,w));
    right -= w * (dot(right,w) / dot(w,w));
  }
  view = normalize(view);
  vec3 x = cross(up,view);
  if (dot(x,x) < 1e-12) x = right;
  x = normalize(x);
  vec3 y = normalize(cross(view,x));
  vec3 a = model[0].xyz, b = model[1].xyz, c = model[2].xyz;
  vec3 worldNormal = cross(b,c)*normal.x + cross(c,a)*normal.y + cross(a,b)*normal.z;
  if (dot(a,cross(b,c)) < 0.0) worldNormal = -worldNormal;
  if (inWorldSpace) { worldNormal = normal; }
  if (dot(worldNormal, worldNormal) > 0.0) worldNormal = normalize(worldNormal);
  return vec2(0.5) + 0.495 * vec2(dot(x,worldNormal), dot(y,worldNormal));
}
`;
  }
  const selectedSun = graph.nodes.some(
    (n, i) =>
      analysis.colorReachable[i] &&
      n.kind === "directionalShadow" &&
      n.lightIndex,
  );
  const lightShadow = graph.nodes.some(
    (n, i) => analysis.colorReachable[i] && n.kind === "lightShadow",
  );
  if (lightShadow) {
    fragment += emitLightDeclarations(
      analysis.reflection.lights,
      analysis.reflection.lightProfile,
    );
    fragment +=
      "#define FOUR_PACKED_LIGHT\n#define punctualPosition l_positions\n#define punctualParams l_params\n";
  }
  if (selectedSun)
    fragment += "#define FOUR_SELECTED_SUN\nuniform vec4 nodeSunSettings[4];\n";
  if (analysis.reflection.directionalShadow)
    fragment += "#define FOUR_DIRECTIONAL_NODE\n" + SHADOW_GLSL;
  if (selectedSun)
    fragment += `
    float selectedSun(int ordinal, vec3 p, vec3 n) {
      vec4 settings = nodeSunSettings[ordinal];
      if (settings.w == 0.0) return shadowFactor(p,n);
      #ifdef FOUR_EXTRA_SUN_MAPS
      if (settings.w > 0.0 && shadowExtended) {
        int slot = int(settings.w)-1;
        int first = int(shadowPunctualSlot[slot/4][slot%4])-1;
        if (first >= 0) return extraSunVisibility(settings.xyz,first,p,n);
      }
      #endif
      return 1.0;
    }
  `;
  if (lightShadow)
    fragment += `float nodeLightShadow(float slot, vec3 p, vec3 n) {
      if (slot == 0.0) return shadowFactor(p,n);
      if (slot < 1.0 || slot > ${SHADER_LIGHT_SLOTS}.0) return 1.0;
      return punctualShadowFactor(int(slot)-1,p,n);
    }\n`;
  if (rule?.hash) fragment += ALPHA_HASH_GLSL + "\n";
  if (!lightShadow)
    fragment += emitLightDeclarations(
      analysis.reflection.lights,
      analysis.reflection.lightProfile,
    );
  if (analysis.reflection.lightProfile)
    fragment +=
      PUNCTUAL_PROFILE_GLSL.replace("roll=falloff[", "roll=l_falloff[") +
      `
vec3 nodeLightProfile(int slot, vec3 position) {
  int i=clamp(slot,0,${SHADER_LIGHT_SLOTS - 1});
  vec3 offset=l_positions[i]-position; float d=length(offset);
  return punctualProfile(i,l_params[i],l_directions[i],offset,offset/(d==0.0?1.0:d),1.0);
}
`;
  fragment += analysis.reflection.textures.map(samplerDeclaration).join("");
  if (
    graph.nodes.some(
      (node, i) =>
        analysis.colorReachable[i] &&
        node.kind === "texture" &&
        node.gather !== undefined,
    )
  ) {
    fragment += `
vec4 gatherChannel(sampler2D image, vec2 uv, int channel) {
  vec2 size = vec2(textureSize(image, 0));
  vec2 lower = floor(uv * size - 0.5) + 0.5;
  vec4 centers = vec4(lower, lower + 1.0) / size.xyxy;
  return vec4(textureLod(image, centers.xw, 0.0)[channel],
              textureLod(image, centers.zw, 0.0)[channel],
              textureLod(image, centers.zy, 0.0)[channel],
              textureLod(image, centers.xy, 0.0)[channel]);
}
`;
  }
  fragment += "\nout vec4 fragColor;\n\nvoid main() {\n";
  fragment += emitLocals(
    graph,
    analysis,
    analysis.colorReachable,
    "fragment",
    selectedSun,
  );
  for (const i of clipGroups.keys())
    fragment += `  if (any(lessThan(v_clip${i}, vec4(0.0)))) discard;\n`;
  fragment += `  vec4 c = n${String(graph.color)};\n`;
  if (rule) {
    const source = rule.source === undefined ? "c.a" : `n${rule.source}`;
    fragment += `  float alpha = ${source} * opacity;\n`;
    if (rule.cutoff) {
      const cutoff = glslNumber(rule.cutoff);
      fragment += rule.smooth
        ? `  alpha = smoothstep(${cutoff}, ${cutoff} + max(fwidth(alpha), 1e-8), alpha); if (alpha == 0.0) discard;\n`
        : `  if (alpha ${rule.discardEqual ? "<=" : "<"} ${cutoff}) discard;\n`;
    }
    if (rule.hash)
      fragment += "  if (alpha < hashThreshold(v_position)) discard;\n";
    fragment += `  fragColor = vec4(c.rgb, ${rule.opaque ? "1.0" : rule.source !== undefined ? "c.a * opacity" : "alpha"});\n}\n`;
  } else fragment += "  fragColor = vec4(c.rgb, c.a * opacity);\n}\n";

  return {
    domain: "surface",
    ...(hardwareClip && { hardwareClipCount: clipDistances.length }),
    ...(graph.clipPosition !== undefined && { customClip: true }),
    ...(rule?.opaque && !rule.cutoff && !rule.hash && { ignoresOpacity: true }),
    ...(analysis.reflection.directionalShadow && {
      directionalShadow: true as const,
    }),
    ...(selectedSun && { selectedSun: true as const }),
    ...(lightShadow && { lightShadow: true as const }),
    ...(analysis.reflection.lightProfile && { lightProfile: true as const }),
    ...(usesTangent && { tangentFrame: true }),
    ...(custom.length ? { customAttributes: custom } : {}),
    ...(graph.uniformTransport === "std140" &&
    analysis.reflection.uniforms.length > 0
      ? { uniformBlock: true }
      : {}),
    sourceMap: {
      vertex: createShaderSourceMap(vertex),
      fragment: createShaderSourceMap(fragment, "fragment"),
    },
    vertex,
    fragment,
    usesTime,
    uniforms: analysis.reflection.uniforms,
    textures,
    lights: analysis.reflection.lights,
  };
}

/** Scratch for scalar/vector/matrix uniform uploads — `matrixScratch`'s rule. */
const vec3Scratch = new Float32Array(3);
const vec4Scratch = new Float32Array(4);

/** One uniform's resolved binding. */
interface LightBinding {
  readonly member: ShaderLightMember;
  readonly location: GlUniformLocation;
}

interface UniformBinding {
  readonly name: string;
  readonly type: ShaderValueType;
  readonly location: GlUniformLocation;
}

/**
 * One compiled node program (§60) — see `node-pipeline-registry.ts` for the
 * contract each member serves. Constructed by {@link GlNodeProgramCache}
 * only; owns its GL program and nothing else.
 */
export class GlNodeProgram implements NodeMaterialProgram, Disposable {
  viewStamp = -1;

  readonly textures: readonly string[];

  readonly unitBase: number;

  /** Whether the graph reads the §68 light block (the renderer then calls {@link setLights}). */
  readonly usesLights: boolean;
  readonly #shadow?: ShadowUniforms;
  readonly #selectedSun?: GlUniformLocation;
  readonly #sunSettings?: Float32Array;
  #shadowStamp = -2;

  readonly #lightBindings: LightBinding[];
  readonly #packedShadow: boolean;
  #profileSampler?: GlUniformLocation;
  readonly #profileOptics: boolean;

  readonly #tangentFrame: boolean;
  readonly #hardwareClipCount: number;
  #named?: GlNamedAttributes;
  readonly #gl: WebglContext;

  readonly #program: GlProgramHandle;

  readonly #viewProjectionLocation: GlUniformLocation | null;

  readonly #modelLocation: GlUniformLocation | null;

  readonly #opacityLocation: GlUniformLocation | null;

  readonly #viewportLocation: GlUniformLocation | null;
  readonly #screenSizeLocation: GlUniformLocation | null;
  readonly #screenDprLocation: GlUniformLocation | null;
  readonly #timeLocation: GlUniformLocation | null;

  readonly #uniforms: readonly UniformBinding[];
  readonly #block: GlNodeUniformBlock | null;
  readonly #uniformRecords: readonly ShaderUniformReflection[];

  readonly #uniformsByName: ReadonlyMap<string, UniformBinding>;

  readonly #samplerLocations: readonly GlUniformLocation[];

  /** CPU mirrors at GL's initial values — the family's byte-identity move. */
  #opacity = 0;

  #time = 0;

  #samplersUploaded = false;

  #disposed = false;

  private constructor(gl: WebglContext, emitted: EmittedNodeShader) {
    let program: GlProgramHandle;
    try {
      program = createLinkedProgram(
        gl,
        "node-material",
        emitted.vertex,
        emitted.fragment,
      );
    } catch (error: unknown) {
      if (error instanceof FourError) {
        throw new FourError(error.code, error.message, {
          cause: error,
          context: { ...error.context, sourceMap: emitted.sourceMap },
        });
      }
      throw error;
    }
    try {
      this.#gl = gl;
      this.#packedShadow = !!emitted.lightShadow;
      this.#profileOptics = !!emitted.lightProfile;
      if (emitted.lightProfile)
        this.#profileSampler =
          gl.getUniformLocation(program, "shadowMap") ?? undefined;
      this.#tangentFrame = !!emitted.tangentFrame;
      this.#hardwareClipCount = emitted.hardwareClipCount ?? 0;
      if (emitted.directionalShadow) {
        if (emitted.selectedSun) {
          this.#selectedSun = requireUniform(
            gl,
            program,
            "nodeSunSettings[0]",
            "node-material",
          );
          this.#sunSettings = new Float32Array(16);
        }
        this.#shadow = ShadowUniforms.resolve(
          gl,
          program,
          this.#selectedSun || emitted.lightShadow
            ? "selected-sun-node"
            : "node-material",
        );
      }
      if (emitted.customAttributes)
        this.#named = new GlNamedAttributes(
          gl,
          emitted.customAttributes,
          this.#tangentFrame,
        );
      this.#uniformRecords = emitted.uniforms;
      this.#program = program;
      const surface = emitted.domain === "surface";
      this.unitBase = surface ? NODE_SURFACE_TEXTURE_UNIT_BASE : 0;
      this.#viewProjectionLocation = surface
        ? emitted.customClip
          ? gl.getUniformLocation(program, "viewProjection")
          : requireUniform(gl, program, "viewProjection", "node-material")
        : null;
      this.#modelLocation = surface
        ? emitted.customClip
          ? gl.getUniformLocation(program, "model")
          : requireUniform(gl, program, "model", "node-material")
        : null;
      this.#opacityLocation =
        surface && !emitted.ignoresOpacity
          ? requireUniform(gl, program, "opacity", "node-material")
          : null;
      this.#viewportLocation = emitted.usesViewport
        ? gl.getUniformLocation(program, "passViewport")
        : null;
      this.#screenSizeLocation = emitted.usesScreenSize
        ? gl.getUniformLocation(program, "destinationSize")
        : null;
      this.#screenDprLocation = emitted.usesScreenDPR
        ? gl.getUniformLocation(program, "screenPixelRatio")
        : null;
      this.#timeLocation = emitted.usesTime
        ? requireUniform(gl, program, "time", "node-material")
        : null;
      this.#uniforms = (
        emitted.uniformBlock === true ? [] : emitted.uniforms
      ).map((record) => ({
        name: record.name,
        type: record.type,
        location: requireUniform(
          gl,
          program,
          `u_${record.name}`,
          "node-material",
        ),
      }));
      this.#uniformsByName = new Map(
        this.#uniforms.map((binding) => [binding.name, binding] as const),
      );
      this.textures = emitted.textures;
      this.#samplerLocations = emitted.textures.map((name) =>
        requireUniform(gl, program, `s_${name}`, "node-material"),
      );
      this.#lightBindings = [];
      for (const member of emitted.lights) {
        const name = LIGHT_UNIFORM_NAMES[member];
        const location =
          emitted.lightShadow &&
          (member === "punctualParams" || member === "punctualPosition")
            ? gl.getUniformLocation(program, name)
            : requireUniform(gl, program, name, "node-material");
        if (location !== null) this.#lightBindings.push({ member, location });
      }
      this.usesLights = this.#lightBindings.length > 0;
      this.#block =
        emitted.uniformBlock === true
          ? new GlNodeUniformBlock(gl, program, emitted.uniforms)
          : null;
    } catch (error: unknown) {
      gl.deleteProgram(program);
      throw error;
    }
  }

  readonly #textureHandles: GlTexture[] = [];
  readonly #textureTargets: number[] = [];

  prepareTextures(
    material: NodeItemMaterial,
    textures: TextureCache,
    targets: RenderTargetCache,
    activeTarget: TextureDrawTarget | null,
    root?: SceneRoot,
  ): boolean {
    if (root) resolveNodeEnvironment(material, root);
    for (const [unit, name] of this.textures.entries()) {
      const bound = material.getTexture(name);
      if (
        bound &&
        ((bound.dimension ?? "2d") !== "2d" || integerSampleType(bound.format))
      ) {
        const record = textures.acquireResource(bound);
        if (!record) return false;
        this.#textureTargets[unit] = record.target;
        this.#textureHandles[unit] = record.texture;
      } else {
        const handle = resolveTexture(textures, targets, activeTarget, bound);
        if (!handle) return false;
        this.#textureTargets[unit] = GL.TEXTURE_2D;
        this.#textureHandles[unit] = handle;
      }
    }
    return true;
  }

  bindTextures(): void {
    for (let i = 0; i < this.textures.length; i++) {
      this.#gl.activeTexture(GL.TEXTURE0 + this.unitBase + i);
      this.#gl.bindTexture(this.#textureTargets[i], this.#textureHandles[i]);
    }
  }

  releaseLayeredTextures(): void {
    for (let i = 0; i < this.textures.length; i++) {
      if (this.#textureTargets[i] === GL.TEXTURE_2D) continue;
      this.#gl.activeTexture(GL.TEXTURE0 + this.unitBase + i);
      this.#gl.bindTexture(this.#textureTargets[i], null);
      this.#gl.activeTexture(GL.TEXTURE0);
    }
  }

  /** Compiles and links `emitted` — `UnlitProgram.create`'s contract (§89). */
  static create(gl: WebglContext, emitted: EmittedNodeShader): GlNodeProgram {
    return new GlNodeProgram(gl, emitted);
  }

  /** Whether {@link GlNodeProgram.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  use(): void {
    useFogProgram(this.#gl, this.#program);
    this.#block?.bind();
    if (!this.#samplersUploaded) {
      // Once per program lifetime, and only with the program current
      // (`uniform1i` writes into the bound program — the `setSampler` rule).
      for (let index = 0; index < this.#samplerLocations.length; index += 1) {
        this.#gl.uniform1i(
          this.#samplerLocations[index],
          this.unitBase + index,
        );
      }
      this.#samplersUploaded = true;
    }
  }

  setViewProjection(matrix: Matrix4): void {
    if (this.#viewProjectionLocation === null) {
      return;
    }
    uploadMatrix4(this.#gl, this.#viewProjectionLocation, matrix);
  }

  setModel(matrix: Matrix4): void {
    if (this.#modelLocation === null) {
      return;
    }
    uploadMatrix4(this.#gl, this.#modelLocation, matrix);
  }

  setLights(
    lights: SceneLights,
    eyeX: number,
    eyeY: number,
    eyeZ: number,
  ): void {
    const gl = this.#gl;
    if (this.#profileSampler) {
      gl.uniform1i(this.#profileSampler, SHADOW_TEXTURE_UNIT);
      this.#profileSampler = undefined;
    }
    for (const { member, location } of this.#lightBindings) {
      switch (member) {
        case "ambient":
          vec3Scratch.set(lights.ambientColor);
          gl.uniform3fv(location, vec3Scratch);
          break;
        case "directionalDirection":
          vec3Scratch[0] = lights.direction.x;
          vec3Scratch[1] = lights.direction.y;
          vec3Scratch[2] = lights.direction.z;
          gl.uniform3fv(location, vec3Scratch);
          break;
        case "directionalColor":
          vec3Scratch.set(lights.directionalColor);
          gl.uniform3fv(location, vec3Scratch);
          break;
        case "cameraPosition":
          vec3Scratch[0] = eyeX;
          vec3Scratch[1] = eyeY;
          vec3Scratch[2] = eyeZ;
          gl.uniform3fv(location, vec3Scratch);
          break;
        case "punctualCount":
          gl.uniform1f(location, lights.punctualCount);
          break;
        case "punctualPosition":
          gl.uniform3fv(location, lights.punctualPositions);
          break;
        case "punctualColor":
          gl.uniform3fv(location, lights.punctualColors);
          break;
        case "punctualDirection":
          gl.uniform3fv(location, lights.punctualDirections);
          break;
        case "punctualDecay":
          gl.uniform4fv(
            location,
            this.#profileOptics
              ? lights.punctualOptics
              : lights.punctualFalloff,
          );
          break;
        default:
          // "punctualParams" — the union's last member.
          gl.uniform4fv(location, lights.punctualParams);
      }
    }
  }

  setTime(seconds: number): void {
    if (this.#timeLocation === null || seconds === this.#time) {
      return;
    }
    this.#gl.uniform1f(this.#timeLocation, seconds);
    this.#time = seconds;
  }

  setMaterial(material: NodeItemMaterial, lights?: SceneLights): void {
    if (this.#shadow) {
      const receiving =
        !!lights &&
        (this.#selectedSun || this.#packedShadow
          ? lights.hasShadow
          : lights.shadowCascadeCount > 0);
      if (receiving && this.#shadowStamp !== this.viewStamp) {
        if (this.#selectedSun && this.#sunSettings) {
          this.#sunSettings.fill(-1);
          this.#sunSettings[3] = 0;
          let offset = 4;
          for (let i = 0; i < lights.punctualCount; i++) {
            if (lights.punctualParams[i * 4 + 3] !== 2) continue;
            for (let j = 0; j < 3; j++)
              this.#sunSettings[offset + j] = lights.punctualParams[i * 4 + j];
            this.#sunSettings[offset + 3] = i + 1;
            offset += 4;
          }
          this.#gl.uniform4fv(this.#selectedSun, this.#sunSettings);
        }
        this.#shadow.uploadView(lights);
        this.#shadowStamp = this.viewStamp;
      }
      this.#shadow.setReceiving(receiving);
    }
    // Defensive, like every §57 read in the backend: a structural double that
    // predates the field reports `undefined`, which must mean the default.
    const opacity = material.opacity ?? 1;
    if (this.#opacityLocation !== null && opacity !== this.#opacity) {
      this.#gl.uniform1f(this.#opacityLocation, opacity);
      this.#opacity = opacity;
    }
    if (this.#block !== null) {
      for (const uniform of this.#uniformRecords) {
        this.#block.set(uniform.name, material.getUniform(uniform.name));
      }
      this.#block.upload();
    } else {
      for (const binding of this.#uniforms)
        this.#upload(binding, material.getUniform(binding.name));
    }
  }

  /** Uploads all scalar and vector inputs of a screen pass. */
  setScreenUniforms(
    uniforms: GraphEffect["uniforms"],
    width = 0,
    height = 0,
    rect?: EffectDestinationRect,
    pixelRatio = 1,
  ): void {
    if (this.#viewportLocation !== null) {
      writeEffectViewport(vec4Scratch, 0, width, height, rect);
      this.#gl.uniform4fv(this.#viewportLocation, vec4Scratch);
    }
    if (this.#screenSizeLocation !== null) {
      vec4Scratch[0] = width;
      vec4Scratch[1] = height;
      this.#gl.uniform4fv(this.#screenSizeLocation, vec4Scratch);
    }
    if (this.#screenDprLocation !== null) {
      this.#gl.uniform1f(this.#screenDprLocation, pixelRatio);
    }
    if (uniforms !== undefined) {
      // Sorted so the upload order is a function of the pass, not of a
      // record's key order (§33). Setup-scale work: an effect pass draws
      // once, not once per item.
      for (const name of Object.keys(uniforms).sort()) {
        const value = uniforms[name];
        if (typeof value === "number") {
          effectUniformScratch[0] = value;
          this.setUniform(name, effectUniformScratch);
        } else {
          this.setUniform(name, value);
        }
      }
    }
  }
  setUniform(name: string, value: ArrayLike<number>): void {
    if (this.#block !== null) {
      if (this.#block.set(name, value)) this.#block.upload();
      return;
    }
    const binding = this.#uniformsByName.get(name);
    if (binding === undefined) {
      // §61: inside a frame nothing throws; `validateEffectRenderPass`
      // already refused unknown names at setup.
      return;
    }
    this.#upload(binding, value);
  }

  /** Uploads one value through the padding rule (module header). */
  #upload(binding: UniformBinding, value: ArrayLike<number>): void {
    const gl = this.#gl;
    switch (binding.type) {
      case "float":
        gl.uniform1f(binding.location, value[0]);
        return;
      case "vec2":
        // Declared vec4, read `.xy` — the padding rule.
        vec4Scratch[0] = value[0];
        vec4Scratch[1] = value[1];
        vec4Scratch[2] = 0;
        vec4Scratch[3] = 0;
        gl.uniform4fv(binding.location, vec4Scratch);
        return;
      case "vec3":
        vec3Scratch[0] = value[0];
        vec3Scratch[1] = value[1];
        vec3Scratch[2] = value[2];
        gl.uniform3fv(binding.location, vec3Scratch);
        return;
      case "mat2":
      case "vec4":
        vec4Scratch[0] = value[0];
        vec4Scratch[1] = value[1];
        vec4Scratch[2] = value[2];
        vec4Scratch[3] = value[3];
        gl.uniform4fv(binding.location, vec4Scratch);
        return;
      case "mat3": {
        // Declared mat4, read `mat3(...)` — columns padded, w column identity.
        for (let column = 0; column < 3; column += 1) {
          matrixScratch[column * 4] = value[column * 3];
          matrixScratch[column * 4 + 1] = value[column * 3 + 1];
          matrixScratch[column * 4 + 2] = value[column * 3 + 2];
          matrixScratch[column * 4 + 3] = 0;
        }
        matrixScratch[12] = 0;
        matrixScratch[13] = 0;
        matrixScratch[14] = 0;
        matrixScratch[15] = 1;
        gl.uniformMatrix4fv(binding.location, false, matrixScratch);
        return;
      }
      default: {
        // "mat4" — the type union's last member.
        for (let index = 0; index < 16; index += 1) {
          matrixScratch[index] = value[index];
        }
        gl.uniformMatrix4fv(binding.location, false, matrixScratch);
      }
    }
  }

  /** Submits the active geometry interval and returns its rendered instance count. */
  drawSurface(record: GeometryRecord, item: NodeRenderItem): number {
    if (!this.#hardwareClipCount) return this.#draw(record, item);
    // Plane enables are global GL state. Restore them even if a named
    // attribute draw fails, so the next program can omit gl_ClipDistance.
    const first = 0x3000; // CLIP_DISTANCE0_WEBGL
    for (let i = 0; i < this.#hardwareClipCount; i++)
      this.#gl.enable(first + i);
    try {
      return this.#draw(record, item);
    } finally {
      for (let i = 0; i < this.#hardwareClipCount; i++)
        this.#gl.disable(first + i);
    }
  }

  #draw(record: GeometryRecord, item: NodeRenderItem): number {
    if (
      this.#named ||
      Number.isFinite(item.geometry.drawRange?.instanceCount)
    ) {
      this.#named ??= new GlNamedAttributes(this.#gl, [], this.#tangentFrame);
      return this.#named.draw(record, item);
    }
    this.#gl.bindVertexArray(
      this.#tangentFrame
        ? (record.tangentVertexArray ?? record.vertexArray)
        : record.vertexArray,
    );
    drawGeometryRange(this.#gl, record, item);
    return 1;
  }

  /** Deletes the GL program (§83). Idempotent; live context only. */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#named?.dispose();
    this.#block?.dispose();
    this.#gl.deleteProgram(this.#program);
  }
}

/**
 * How many programs with no surviving graph the cache keeps before it looks
 * for them. Content that keeps arriving with distinct graphs would otherwise
 * grow the context's program count for the life of the renderer.
 */
export const GL_NODE_PROGRAM_SLACK = 64;

/**
 * One context's node-program cache — the structural split the module header
 * describes. Created per renderer by the registered factory; forgotten on
 * context loss (the renderer drops its reference), disposed with the
 * renderer.
 */
export class GlNodeProgramCache implements NodeMaterialPrograms {
  /** Attach the complete named framebuffer and schedule resolves of the secondary multisample targets. */
  bindAttachments(
    pass: EffectRenderPass,
    primary: RenderTargetRecord | null,
    cache: RenderTargetCache,
  ) {
    const extras = effectColorAttachments(pass);
    if (!primary || !extras || effectAttachmentFeedback(pass, extras)) return;
    const records = [primary];
    for (const target of extras) {
      const record = cache.acquire(target);
      if (!record) return;
      records.push(record);
    }
    const fb = bindColorFramebuffer(this.#gl, records);
    return {
      resolve: () => {
        for (const record of records.slice(1)) record.multisample?.resolve();
      },
      dispose: () => this.#gl.deleteFramebuffer(fb),
    };
  }

  readonly #gl: WebglContext;

  /**
   * The identity fast path plus the per-graph failure latch: `null` means
   * "this graph failed on this context — do not ask the driver again every
   * frame" (the skinning latch, per graph).
   */
  readonly #byGraph = new WeakMap<ShaderGraph, GlNodeProgram | null>();

  /** The structural cache: emitted source → the one compiled program. */
  readonly #bySource = new Map<string, GlNodeProgram>();

  /** Which graphs still point at each program, held weakly. */
  readonly #owners = new Map<GlNodeProgram, WeakOwners>();

  readonly #sweep = new CacheSweepSchedule(GL_NODE_PROGRAM_SLACK);

  /** Distinguishes the one-time warnings of distinct failed graphs. */
  #failureSerial = 0;
  #clipLimit: number | undefined;

  #disposed = false;

  constructor(gl: WebglContext) {
    this.#gl = gl;
  }

  get programCount(): number {
    return this.#bySource.size;
  }

  acquire(graph: ShaderGraph, hasTangents = false): GlNodeProgram | null {
    graph = graphForTangentStream(graph, hasTangents);
    const cached = this.#byGraph.get(graph);
    if (cached !== undefined) {
      return cached;
    }
    let emitted: EmittedNodeShader;
    try {
      // The same program serves every mesh topology that uses this graph.
      const count = graph.clipDistances?.length ?? 0;
      if (count && this.#clipLimit === undefined) {
        const extension = this.#gl.getExtension?.("WEBGL_clip_cull_distance");
        const limit = extension ? this.#gl.getParameter(0x0d32) : 0; // MAX_CLIP_DISTANCES_WEBGL
        this.#clipLimit = typeof limit === "number" ? limit : 0;
      }
      emitted = emitShaderGraphGlsl(
        graph,
        true,
        count > 0 && count <= (this.#clipLimit ?? 0),
      );
    } catch (error: unknown) {
      // A malformed graph reached the frame without passing through
      // `NodeMaterial`'s constructor (a hand-built item, a structural
      // double). §61: skipped, latched, warned once — never a throw.
      this.#latchFailure(graph, error);
      return null;
    }
    const key = `${emitted.vertex}\u0000${emitted.fragment}\u0000${JSON.stringify(emitted.customAttributes ?? [])}`;
    const existing = this.#bySource.get(key);
    if (existing !== undefined) {
      this.#byGraph.set(graph, existing);
      this.#owners.get(existing)?.add(graph);
      return existing;
    }
    let program: GlNodeProgram;
    try {
      program = GlNodeProgram.create(this.#gl, emitted);
    } catch (error: unknown) {
      // The driver refused the compile — §89's SHADER_COMPILATION_FAILED,
      // with the emitted source and the driver log in its context.
      this.#latchFailure(graph, error);
      return null;
    }
    this.#bySource.set(key, program);
    this.#byGraph.set(graph, program);
    const owners = new WeakOwners();
    owners.add(graph);
    this.#owners.set(program, owners);
    if (this.#sweep.due(this.#bySource.size)) {
      this.#releaseUnowned();
    }
    return program;
  }

  /**
   * Deletes the programs no surviving graph points at. Only a collected graph
   * loses its program, so nothing a live material draws with is touched; a
   * later graph emitting the same source compiles it again.
   */
  #releaseUnowned(): void {
    for (const [key, program] of this.#bySource) {
      if (this.#owners.get(program)?.live === false) {
        this.#bySource.delete(key);
        this.#owners.delete(program);
        program.dispose();
      }
    }
    this.#sweep.swept(this.#bySource.size);
  }

  #latchFailure(graph: ShaderGraph, error: unknown): void {
    this.#byGraph.set(graph, null);
    if (DEV) {
      this.#failureSerial += 1;
      devWarnOnce(
        `webgl-node-material-failed:${String(this.#failureSerial)}`,
        "§60: a node-material graph failed to compile on this context; its " +
          `draws are skipped (§61, §89). ${String(error)}`,
      );
    }
  }

  /** Deletes every compiled program (§83). Idempotent; live context only. */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    for (const program of this.#bySource.values()) {
      program.dispose();
    }
    this.#bySource.clear();
    this.#owners.clear();
  }
}

/**
 * Opts this process's `WebglRenderer`s into §60 node materials and §70 graph
 * effects (RFC 0001).
 *
 * ```ts
 * import { registerNodeMaterialPipeline } from "@fourjs/render-webgl";
 * registerNodeMaterialPipeline();      // once, at application setup
 * ```
 *
 * Calling it is what links this module — the GLSL emitter and the program
 * cache — into the bundle; a build that never calls it carries none of it
 * (grep-proven in the packet's A/B). Programs still compile **lazily, per
 * distinct graph, on each renderer's first draw that needs one** — never here
 * and never at renderer initialize — so registration alone changes no GL
 * transcript. Idempotent; calling it twice re-installs the same factory.
 */
export function registerNodeMaterialPipeline(): void {
  setNodeMaterialPipelineFactory({
    create(gl: WebglContext): NodeMaterialPrograms {
      return new GlNodeProgramCache(gl);
    },
  });
}
