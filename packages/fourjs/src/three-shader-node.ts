import {
  MAX_SHADER_GRAPH_NODES,
  shaderConvertNode,
  shaderRotateNode,
  shaderSplitNode,
  createNormalMaterial,
  createMatcapMaterial,
  type MatcapMaterialOptions,
  createClassicLightingMaterial,
  shaderBasicEnvironment,
  type ClassicLightingOptions,
  type NormalMaterialOptions,
  integerSampleType,
  type MaterialTexture,
  type TextureUvTransform,
  NodeMaterialBuilder,
  NodeMaterial,
  type MaterialOptions,
  type ShaderGraphBuilder,
  type ShaderExpression,
  type ShaderBinaryOp,
} from "@fourjs/materials";
import {
  byId,
  doc,
  id,
  records,
  unique,
  type Doc,
} from "./three-object-data.js";

import type { ThreeTextureResources } from "./three-texture.js";

type TextureBinding = {
  texture: MaterialTexture;
  transform?: TextureUvTransform;
};
type ResolveTexture = (uuid: string) => TextureBinding | undefined;
const samplerCount = /* @__PURE__ */ new WeakMap<ShaderGraphBuilder, number>();
type Value = number | readonly number[];
const uniformCount = /* @__PURE__ */ new WeakMap<ShaderGraphBuilder, number>();
const operators = /* @__PURE__ */ new Map<string, ShaderBinaryOp>([
  ["+", "add"],
  ["-", "subtract"],
  ["*", "multiply"],
  ["/", "divide"],
]);
const unary = [
  "sin",
  "cos",
  "tan",
  "abs",
  "floor",
  "ceil",
  "sqrt",
  "fract",
  "normalize",
  "length",
  "negate",
  "saturate",
] as const;
const binary = [
  "min",
  "max",
  "pow",
  "dot",
  "distance",
  "cross",
  "reflect",
  "step",
  "mod",
] as const;
/** Reads the finite components shared by constant and uniform JSON nodes. */
function typedNodeValue(node: Doc) {
  const type = node.valueType === "color" ? "vec3" : node.valueType;
  if (type !== "float" && type !== "vec2" && type !== "vec3" && type !== "vec4")
    invalid(type);
  if (
    node.nodeType != null &&
    node.nodeType !== node.valueType &&
    node.nodeType !== type
  )
    invalid(node.nodeType);
  const value = node.value;
  if (
    type === "float"
      ? typeof value !== "number" || !Number.isFinite(value)
      : !Array.isArray(value) ||
        value.length !== Number(type.slice(3)) ||
        !value.every((v) => typeof v === "number" && Number.isFinite(v))
  )
    invalid("value");
  return { value: value as Value, type } as const;
}

function invalid(detail: unknown): never {
  throw new RangeError(
    "Unsupported or invalid Three shader node: " + String(detail),
  );
}

/** Native expression and initial runtime uniforms for a serialized Three shader node. */
export interface ThreeShaderExpression {
  expression: ShaderExpression;
  uniforms: Readonly<Record<string, Value>>;
  /** Bound native sampler resources to pass to the material builder. */
  textures: Readonly<Record<string, MaterialTexture>>;
  /** Source uniform UUIDs mapped to names accepted by NodeMaterial.setUniform. */
  uniformNames: ReadonlyMap<string, string>;
}

/** Indexes a scene's shared node definitions once, before individual graph budgets are applied. */
export function indexThreeShaderNodes(
  definitions: readonly unknown[],
): ReadonlyMap<string, Doc> {
  const nodes = new Map<string, Doc>();
  for (const item of definitions) {
    const node = doc(item),
      key = id(node.uuid);
    unique(nodes, key);
    nodes.set(key, node);
  }
  return nodes;
}

function readGraph(
  builder: ShaderGraphBuilder,
  definitions: readonly unknown[] | ReadonlyMap<string, Doc>,
  resolveTexture?: ResolveTexture,
) {
  const nodes =
    "get" in definitions ? definitions : indexThreeShaderNodes(definitions);
  const cache = new Map<string, ShaderExpression>(),
    visiting = new Set<string>();
  const uniforms: Record<string, Value> = {},
    uniformNames = new Map<string, string>();

  const textures: Record<string, MaterialTexture> = {},
    samplerNames = new Map<string, string>();

  function sample(
    value: unknown,
    input: Doc = {},
    updateMatrix = true,
  ): ShaderExpression {
    const uuid = id(value);
    for (const name of Object.keys(input))
      if (
        ![
          "groupNode",
          "referenceNode",
          "uvNode",
          "levelNode",
          "biasNode",
          "gradNode",
          "gatherNode",
          "offsetNode",
        ].includes(name)
      )
        invalid("texture " + name);
    if (
      [
        input.levelNode,
        input.biasNode,
        input.gradNode,
        input.gatherNode,
      ].filter((value) => value !== undefined).length > 1
    )
      invalid("conflicting texture mip selectors");
    if (input.referenceNode !== undefined) {
      const base = byId(nodes, input.referenceNode);
      if (base.type !== "TextureNode" || base.value !== uuid)
        invalid("texture reference");
    }
    const binding =
      resolveTexture?.(uuid) ?? invalid("unresolved texture " + uuid);
    const { texture, transform } = binding;
    if (
      texture.disposed ||
      (texture.dimension ?? "2d") !== "2d" ||
      integerSampleType(texture.format)
    )
      invalid("texture storage");
    let uv =
      input.uvNode === undefined
        ? transform?.texCoord === 1
          ? builder.attribute("uv1")
          : builder.uv()
        : resolve(input.uvNode);
    if (updateMatrix && transform?.matrix)
      uv = builder
        .constant(Array.from(transform.matrix.elements))
        .multiply(builder.vec3(uv, 1))
        .swizzle("xy");
    let name = samplerNames.get(uuid);
    if (!name) {
      const index = samplerCount.get(builder) ?? 0;
      name = "threeTexture" + index;
      samplerCount.set(builder, index + 1);
      samplerNames.set(uuid, name);
      textures[name] = texture;
    }
    let offset: readonly [number, number] | undefined;
    if (input.offsetNode !== undefined) {
      const delta = byId(nodes, input.offsetNode);
      const v = delta.value;
      if (
        delta.type !== "ConstNode" ||
        delta.nodeType !== "ivec2" ||
        delta.valueType !== "vec2" ||
        !Array.isArray(v) ||
        v.length !== 2 ||
        ![v[0], v[1]].every((x) => Number.isInteger(x) && x >= -8 && x <= 7)
      )
        invalid("texture offset");
      offset = [v[0], v[1]];
    }
    if (input.gatherNode !== undefined) {
      const selector = byId(nodes, input.gatherNode);
      const channel = selector.value;
      if (
        selector.type !== "ConstNode" ||
        selector.valueType !== "float" ||
        (selector.nodeType != null &&
          selector.nodeType !== "int" &&
          selector.nodeType !== "uint" &&
          selector.nodeType !== "float") ||
        (channel !== 0 && channel !== 1 && channel !== 2 && channel !== 3)
      )
        invalid("gather channel");
      const gather = builder.gatherTexture(name, uv, channel);
      return offset ? gather.offset(offset) : gather;
    }
    const base = builder.sampler(name, uv);
    const result = offset ? base.offset(offset) : base;
    if (input.levelNode !== undefined)
      return result.level(resolve(input.levelNode));
    if (input.biasNode !== undefined)
      return result.bias(resolve(input.biasNode));
    if (input.gradNode !== undefined) {
      const gradients = records(input.gradNode);
      if (gradients.length !== 2) invalid("texture gradient pair");
      return result.grad(resolve(gradients[0]), resolve(gradients[1]));
    }
    return result;
  }

  function resolve(reference: unknown): ShaderExpression {
    const key = id(reference),
      cached = cache.get(key);
    if (cached) return cached;
    if (cache.size + visiting.size >= MAX_SHADER_GRAPH_NODES)
      invalid("node count");
    if (visiting.has(key) || visiting.size >= 128)
      invalid("cyclic or over-deep graph at " + key);
    const node = byId(nodes, key);
    visiting.add(key);
    const input = doc(node.inputNodes ?? {});
    const arg = (field: string) => resolve(input[field]);
    let result: ShaderExpression;
    switch (node.type) {
      case "ConstNode":
      case "UniformNode": {
        const { value, type } = typedNodeValue(node);
        if (node.type === "ConstNode") result = builder.constant(value);
        else {
          const index = uniformCount.get(builder) ?? 0;
          const name = "threeUniform" + index;
          uniformCount.set(builder, index + 1);
          uniformNames.set(key, name);
          uniforms[name] = value;
          result = builder.uniform(name, type);
        }
        break;
      }
      case "OperatorNode": {
        const op = operators.get(String(node.op)) ?? invalid(node.op);
        result = builder.binary(op, arg("aNode"), arg("bNode"));
        break;
      }
      case "MathNode": {
        const one = unary.find((op) => op === node.method),
          two = binary.find((op) => op === node.method);
        if (one) result = builder.unary(one, arg("aNode"));
        else if (two) result = builder.binary(two, arg("aNode"), arg("bNode"));
        else if (node.method === "mix")
          result = builder.mix(arg("aNode"), arg("bNode"), arg("cNode"));
        else if (node.method === "clamp" || node.method === "smoothstep")
          result = builder.ternary(
            node.method,
            arg("aNode"),
            arg("bNode"),
            arg("cNode"),
          );
        else invalid(node.method);
        break;
      }
      case "SplitNode": {
        const components = id(node.components);
        if (!/^[xyzw]{1,4}$/.test(components)) invalid("components");
        result = shaderSplitNode(builder, arg("node"), components);
        break;
      }
      case "ConvertNode": {
        const target = id(node.convertTo);
        if (
          !/^(?:float|vec[234]|color)(?:\|(?:float|vec[234]|color))*$/.test(
            target,
          )
        )
          invalid("conversion");
        result = shaderConvertNode(builder, arg("node"), target);
        break;
      }
      case "RotateNode": {
        const order = (
          ["XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"] as const
        ).find((item) => item === node.order);
        if (!order) invalid("rotation order");
        result = shaderRotateNode(
          builder,
          arg("positionNode"),
          arg("rotationNode"),
          order,
        );
        break;
      }
      case "JoinNode": {
        const elements = records(input.nodes);
        if (!elements.length || elements.length > 4) invalid("join arity");
        const parts = elements.map(resolve);
        const count = parts.reduce((n, part) => {
          const type = builder.typeOf(part);
          return n + (type === "float" ? 1 : Number(type.slice(3)));
        }, 0);
        if (count !== 2 && count !== 3 && count !== 4) invalid("join size");
        result =
          count === 2
            ? builder.vec2(...parts)
            : count === 3
              ? builder.vec3(...parts)
              : builder.vec4(...parts);
        break;
      }
      case "TextureNode":
        if (node.sampler !== true) invalid("unfiltered texture");
        result = sample(node.value, input, node.updateMatrix === true);
        break;
      case "VertexColorNode":
        if (typeof node.index !== "number") invalid("vertex color index");
        result = builder.vertexColor(node.index);
        break;
      case "AttributeNode":
        if (
          node._attributeName !== "uv" &&
          node._attributeName !== "uv1" &&
          node._attributeName !== "position" &&
          node._attributeName !== "normal"
        )
          invalid(node._attributeName);
        result = builder.attribute(node._attributeName);
        break;
      default:
        invalid(node.type);
    }
    cache.set(key, result);
    visiting.delete(key);
    return result;
  }
  return { resolve, sample, uniforms, uniformNames, textures };
}

/** Imports the root and reachable records from a Three Node.toJSON() document into a native shader graph. */
export function parseThreeShaderNode(
  input: unknown,
  builder: ShaderGraphBuilder,
  resources?: ThreeTextureResources,
): ThreeShaderExpression {
  const root = doc(input);
  if (records(root.nodes).length >= MAX_SHADER_GRAPH_NODES)
    invalid("node count");
  const { resolve, uniforms, uniformNames, textures } = readGraph(
    builder,
    [...records(root.nodes), root],
    (uuid) => {
      const texture = resources?.resolveTexture(uuid);
      if (!texture) return undefined;
      const binding = resources?.bindings.get(uuid);
      if (
        binding &&
        (binding.mapping !== 300 ||
          (binding.channel !== 0 && binding.channel !== 1))
      )
        invalid("texture mapping/channel");
      return {
        texture,
        transform: binding
          ? { texCoord: binding.channel as 0 | 1, matrix: binding.matrix }
          : undefined,
      };
    },
  );
  return { expression: resolve(root.uuid), uniforms, uniformNames, textures };
}

/** Expands a diffuse input with the same component rules as TSL vec4(). */
function asColor(builder: NodeMaterialBuilder, color: ShaderExpression) {
  const type = builder.typeOf(color);
  if (type === "float") return builder.vec4(color, color, color, color);
  if (type === "vec2") return builder.vec4(color, 0, 1);
  if (type === "vec3") return builder.vec4(color, 1);
  if (type === "vec4") return color;
  return invalid("color type");
}

/** Determines whether the material pipeline actually consumes authored fragment opacity. */
function usesOpacity(options: MatcapMaterialOptions | ClassicLightingOptions) {
  return (
    options.transparent ||
    options.alphaCutoff ||
    options.alphaHash ||
    options.alphaToCoverage ||
    (options.blendMode &&
      options.blendMode !== "normal" &&
      options.blendMode !== "source-over")
  );
}

const opacityUniform = "threeMaterialOpacity";

/** The backends apply material opacity to alpha after evaluating the graph.
 * Mirror that live value for the RGB product at the same per-draw read. */
class PremultipliedBasicMaterial extends NodeMaterial {
  override getUniform(name: string): Float32Array {
    if (name === opacityUniform) this.setUniform(name, this.opacity);
    return super.getUniform(name);
  }
}

/** Builds the unlit surface represented by MeshBasicNodeMaterial color and opacity inputs. */
export function buildThreeNodeMaterial(
  inputs: Doc,
  nodes: readonly unknown[] | ReadonlyMap<string, Doc>,
  fallback: Value,
  state: MaterialOptions,
  resolveTexture: ResolveTexture,
  maps: {
    map: unknown;
    alphaMap: unknown;
    lightMap: unknown;
    lightMapIntensity: number;
    aoMap: unknown;
    aoMapIntensity: number;
    specularMap: unknown;
  } & Pick<
    ClassicLightingOptions,
    | "environmentMap"
    | "environmentMode"
    | "environmentCombine"
    | "environmentRotation"
    | "reflectivity"
    | "refractionRatio"
  >,
  premultiplied: boolean,
  surface: {
    opaque: boolean;
    vertexColors: boolean;
    alpha: number;
    alphaHash: boolean;
    nodeBasic: boolean;
  },
): { material: NodeMaterial; nodeUniforms: ReadonlyMap<string, string> } {
  const { opaque, vertexColors, alpha, alphaHash, nodeBasic } = surface;
  for (const key of Object.keys(inputs))
    if (key !== "colorNode" && key !== "opacityNode" && key !== "positionNode")
      invalid(key);
  const builder = new NodeMaterialBuilder(),
    graph = readGraph(builder, nodes, resolveTexture);
  if (inputs.positionNode !== undefined) {
    const position = graph.resolve(inputs.positionNode);
    if (builder.typeOf(position) !== "vec3") invalid("positionNode type");
    builder.output.positionOffset = position.subtract(
      builder.attribute("position"),
    );
  }
  let color = asColor(
    builder,
    inputs.colorNode === undefined
      ? builder.constant(fallback)
      : graph.resolve(inputs.colorNode),
  );
  if (inputs.colorNode === undefined && maps.map != null)
    color = color.multiply(graph.sample(maps.map));
  if (vertexColors) color = color.multiply(builder.attribute("color"));
  if (maps.lightMap != null) {
    // BasicLightingModel multiplies diffuse RGB by baked irradiance once,
    // independently of coverage. The map uses its own UV channel and matrix.
    const baked = graph
      .sample(maps.lightMap)
      .swizzle("xyz")
      .multiply(maps.lightMapIntensity / Math.PI);
    color = builder.vec4(
      color.swizzle("xyz").multiply(baked),
      color.swizzle("w"),
    );
  }
  if (maps.aoMap != null) {
    const visibility = graph
      .sample(maps.aoMap)
      .swizzle("x")
      .subtract(1)
      .multiply(maps.aoMapIntensity)
      .add(1);
    color = builder.vec4(
      color.swizzle("xyz").multiply(visibility),
      color.swizzle("w"),
    );
  }
  if (maps.environmentMap) {
    const rgb = shaderBasicEnvironment(
      builder,
      color.swizzle("xyz"),
      { ...maps, side: state.side, environmentMap: maps.environmentMap },
      maps.specularMap == null
        ? undefined
        : graph.sample(maps.specularMap).swizzle("x"),
    );
    graph.textures.environmentMap = maps.environmentMap;
    graph.uniforms.reflectivity = maps.reflectivity ?? 1;
    if (maps.environmentMode === "refraction")
      graph.uniforms.refractionRatio = maps.refractionRatio ?? 0.98;
    color = builder.vec4(rgb, color.swizzle("w"));
  }
  let opacity = state.opacity ?? 1;
  if (alpha || alphaHash)
    builder.alphaDiscard = {
      cutoff: alpha,
      hash: alphaHash,
      smooth: state.alphaToCoverage,
      opaque,
      discardEqual: nodeBasic,
    };
  if (opaque && !alpha && !alphaHash) {
    color = builder.vec4(color.swizzle("xyz"), 1);
    opacity = 1;
  } else if (inputs.opacityNode !== undefined) {
    const alpha = graph.resolve(inputs.opacityNode);
    if (builder.typeOf(alpha) !== "float") invalid("opacity type");
    color = builder.vec4(
      color.swizzle("xyz"),
      color.swizzle("w").multiply(alpha),
    );
    opacity = 1;
  } else if (maps.alphaMap != null) {
    const green = graph.sample(maps.alphaMap).swizzle("y");
    color = builder.vec4(
      color.swizzle("xyz"),
      color.swizzle("w").multiply(green),
    );
  }
  if (premultiplied) {
    const alpha = color.swizzle("w");
    const coverage = alpha.multiply(builder.uniform(opacityUniform, "float"));
    color = builder.vec4(color.swizzle("xyz").multiply(coverage), alpha);
  }
  builder.output.color = color;
  const options = {
    ...state,
    opacity,
    uniforms: graph.uniforms,
    textures: graph.textures,
  };
  return {
    material: premultiplied
      ? new PremultipliedBasicMaterial(builder.graph(), options)
      : builder.build(options),
    nodeUniforms: graph.uniformNames,
  };
}

/** Builds supported r187 normal and opacity node inputs with shared runtime uniforms. */
export function buildThreeNormalNodeMaterial(
  inputs: Doc,
  nodes: readonly unknown[] | ReadonlyMap<string, Doc>,
  options: NormalMaterialOptions,
  resolveTexture: ResolveTexture,
) {
  for (const key of Object.keys(inputs))
    if (key !== "normalNode" && key !== "opacityNode") invalid(key);
  let nodeUniforms: ReadonlyMap<string, string> = new Map();
  const material = createNormalMaterial(
    { ...options, packedColorSpace: "srgb", preserveOpacity: true },
    (builder) => {
      const graph = readGraph(builder, nodes, resolveTexture);
      const normal =
        inputs.normalNode === undefined
          ? undefined
          : graph.resolve(inputs.normalNode);
      const opacity =
        inputs.opacityNode === undefined
          ? undefined
          : graph.resolve(inputs.opacityNode);
      nodeUniforms = graph.uniformNames;
      return {
        normal,
        opacity,
        uniforms: graph.uniforms,
        textures: graph.textures,
      };
    },
  );
  return { material, nodeUniforms };
}

/** Imports dynamic matcap tint and coverage inputs while retaining native capture shading. */
export function buildThreeMatcapNodeMaterial(
  inputs: Doc,
  nodes: readonly unknown[] | ReadonlyMap<string, Doc>,
  options: MatcapMaterialOptions,
  resolveTexture: ResolveTexture,
) {
  for (const key of Object.keys(inputs))
    if (
      key !== "colorNode" &&
      key !== "opacityNode" &&
      key !== "positionNode" &&
      key !== "normalNode"
    )
      invalid(key);
  let nodeUniforms: ReadonlyMap<string, string> = new Map();
  const material = createMatcapMaterial(options, (builder) => {
    const graph = readGraph(builder, nodes, resolveTexture);
    const color =
      inputs.colorNode === undefined
        ? undefined
        : graph.resolve(inputs.colorNode);
    const opacity =
      inputs.opacityNode === undefined || !usesOpacity(options)
        ? undefined
        : graph.resolve(inputs.opacityNode);
    function vec3Input(key: string) {
      if (inputs[key] === undefined) return;
      const value = graph.resolve(inputs[key]);
      switch (builder.typeOf(value)) {
        case "float":
          return builder.vec3(value, value, value);
        case "vec2":
          return builder.vec3(value, 0);
        case "vec4":
          return value.swizzle("xyz");
        case "vec3":
          return value;
        default:
          return invalid(key + " type");
      }
    }
    const position = vec3Input("positionNode"),
      normal = vec3Input("normalNode");
    nodeUniforms = graph.uniformNames;
    return {
      position,
      normal,
      color: color && asColor(builder, color),
      opacity:
        opacity && builder.typeOf(opacity) !== "float"
          ? opacity.swizzle("x")
          : opacity,
      uniforms: graph.uniforms,
      textures: graph.textures,
    };
  });
  return { material, nodeUniforms };
}

/** Binds the supported Lambert and Phong producer graph inputs, sharing UUID uniforms across slots. */
export function buildThreeClassicNodeMaterial(
  inputs: Doc,
  nodes: readonly unknown[] | ReadonlyMap<string, Doc>,
  options: ClassicLightingOptions,
  resolveTexture: ResolveTexture,
) {
  for (const key of Object.keys(inputs))
    if (
      ![
        "colorNode",
        "opacityNode",
        "emissiveNode",
        "normalNode",
        "positionNode",
        ...(options.model === "phong" ? ["specularNode", "shininessNode"] : []),
      ].includes(key)
    )
      invalid(key);
  let nodeUniforms: ReadonlyMap<string, string> = new Map();
  const material = createClassicLightingMaterial(options, (builder) => {
    const graph = readGraph(builder, nodes, resolveTexture);
    function read(key: string, type: "vec3" | "vec4" | "float") {
      if (inputs[key] === undefined) return;
      const n = graph.resolve(inputs[key]),
        t = builder.typeOf(n);
      if (t === type) return n;
      if (options.model === "toon") {
        if (type === "vec4") return asColor(builder, n);
        if (type === "float") return n.swizzle("x");
        if (type === "vec3" && t === "vec2") return builder.vec3(n, 0);
      }
      if (type === "vec4" && t === "vec3") return builder.vec4(n, 1);
      if (type === "vec3" && t === "vec4") return n.swizzle("xyz");
      if (type !== "float" && t === "float")
        return type === "vec4"
          ? builder.vec4(n, n, n, n)
          : builder.vec3(n, n, n);
      return invalid(key + " type");
    }
    const color = read("colorNode", "vec4"),
      opacity = usesOpacity(options) ? read("opacityNode", "float") : undefined,
      normal = read("normalNode", "vec3"),
      position = read("positionNode", "vec3"),
      emissive = read("emissiveNode", "vec3"),
      specular = read("specularNode", "vec3"),
      shininess = read("shininessNode", "float");
    nodeUniforms = graph.uniformNames;
    return {
      color,
      normal,
      position,
      opacity,
      emissive,
      specular,
      shininess,
      uniforms: graph.uniforms,
      textures: graph.textures,
    };
  });
  return { material, nodeUniforms };
}

/** Resolves constant surface inputs, allowing only the scalar controls of the selected material. */
export function parseThreeSurfaceConstants(
  inputs: Doc,
  definitions: readonly unknown[] | ReadonlyMap<string, Doc>,
  emissiveAllowed = false,
  scalarFields: readonly string[] = [],
): {
  scalars: ReadonlyMap<string, number>;
  emissive?: [number, number, number];
  color?: [number, number, number, number];
  opacity?: number;
} {
  for (const key of Object.keys(inputs))
    if (
      key !== "colorNode" &&
      key !== "opacityNode" &&
      !(emissiveAllowed && key === "emissiveNode") &&
      !scalarFields.some((field) => key === field + "Node")
    )
      invalid(key);
  const nodes =
    "get" in definitions ? definitions : indexThreeShaderNodes(definitions);
  function value(key: string) {
    if (inputs[key] === undefined) return;
    const record = byId(nodes, id(inputs[key]));
    if (record.type !== "ConstNode") invalid(key + " requires a constant");
    const { value: v } = typedNodeValue(record);
    return typeof v === "number" ? [v] : v;
  }
  const scalars = new Map<string, number>();
  for (const field of scalarFields) {
    const key = field + "Node";
    const v = value(key);
    if (v === undefined) continue;
    if (v.length !== 1) invalid(key + " requires a scalar");
    scalars.set(field, v[0]);
  }
  const rgb = value("colorNode"),
    alpha = value("opacityNode"),
    emission = value("emissiveNode");
  return {
    scalars,
    ...(rgb && {
      color:
        rgb.length === 1
          ? [rgb[0], rgb[0], rgb[0], rgb[0]]
          : [rgb[0], rgb[1], rgb[2] ?? 0, rgb[3] ?? 1],
    }),
    ...(emission && {
      emissive:
        emission.length === 1
          ? [emission[0], emission[0], emission[0]]
          : [emission[0], emission[1], emission[2] ?? 0],
    }),
    ...(alpha && { opacity: alpha[0] }),
  };
}
