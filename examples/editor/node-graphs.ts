import {
  analyzeShaderGraph,
  freezeShaderGraph,
  type ShaderGraph,
  type ShaderNode,
} from "fourJS/materials";

const uniforms = {
  tint: "vec4",
  rough: "float",
  metal: "float",
  glow: "vec3",
  exposure: "float",
  sky: "vec3",
  ground: "vec3",
} as const;
const tint = { kind: "uniform", name: "tint", type: "vec4" } as const;
const normal = { kind: "attribute", name: "normal" } as const;
const position = { kind: "attribute", name: "position" } as const;
const scalar = (value: number): ShaderNode => ({
  kind: "constant",
  type: "float",
  value: [value],
});

/** Portable examples, using the same graph representation that is saved with the material. */
export const graphPresets = {
  Tint: { domain: "surface", color: 0, nodes: [tint] },
  Normals: {
    domain: "surface",
    color: 5,
    nodes: [
      normal,
      scalar(0.5),
      { kind: "binary", op: "multiply", left: 0, right: 1 },
      { kind: "binary", op: "add", left: 2, right: 1 },
      scalar(1),
      { kind: "compose", type: "vec4", parts: [3, 4] },
    ],
  },
  Bands: {
    domain: "surface",
    color: 9,
    nodes: [
      position,
      { kind: "swizzle", source: 0, pattern: "y" },
      scalar(16),
      { kind: "binary", op: "multiply", left: 1, right: 2 },
      { kind: "unary", op: "sin", source: 3 },
      scalar(0),
      { kind: "binary", op: "step", left: 5, right: 4 },
      tint,
      { kind: "constant", type: "vec4", value: [0.14, 0.11, 0.21, 1] },
      { kind: "mix", a: 7, b: 8, t: 6 },
    ],
  },
  Inflate: {
    domain: "surface",
    color: 0,
    positionOffset: 3,
    nodes: [
      tint,
      normal,
      scalar(0.08),
      { kind: "binary", op: "multiply", left: 1, right: 2 },
    ],
  },
} satisfies Record<string, ShaderGraph>;

const validGraphs = new WeakSet<ShaderGraph>();
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
function object(input: unknown): Record<string, unknown> {
  check(
    input && typeof input === "object" && !Array.isArray(input),
    "Expected a JSON object.",
  );
  return input as Record<string, unknown>;
}
function keys(input: Record<string, unknown>, allowed: string[]) {
  for (const k of Object.keys(input))
    check(allowed.includes(k), "Unsupported field " + k + ".");
}
function choice<const T extends string>(
  input: unknown,
  choices: readonly T[],
): T {
  const v = choices.find((k) => k === input);
  check(v !== undefined, "Expected " + choices.join(", ") + ".");
  return v;
}
function reference(value: unknown, limit: number) {
  check(
    typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 0 &&
      value < limit,
    "Use the index of an earlier node.",
  );
  return value;
}
// Rebuild each supported node from a finite vocabulary. User-provided source,
// arbitrary uniforms, snippets, external bindings and extra fields are rejected.
function parseNode(value: unknown, index: number): ShaderNode {
  const data = object(value);
  const fields = (...names: string[]) => keys(data, ["kind", ...names]);
  const ref = (key: string) => reference(data[key], index);
  const kind = data.kind;
  switch (kind) {
    case "constant": {
      fields("type", "value");
      const type = choice(data.type, ["float", "vec2", "vec3", "vec4"]);
      const size = type === "float" ? 1 : Number(type[3]);
      check(
        Array.isArray(data.value) &&
          data.value.length === size &&
          data.value.every(
            (x) => typeof x === "number" && Math.abs(x) <= 10000,
          ),
        "Supply " + size + " finite numbers between −10,000 and 10,000.",
      );
      return { kind, type, value: data.value as number[] };
    }
    case "attribute":
      fields("name");
      return { kind, name: choice(data.name, ["position", "normal"]) };
    case "uniform": {
      fields("name", "type");
      const name = choice(
        data.name,
        Object.keys(uniforms) as (keyof typeof uniforms)[],
      );
      check(
        data.type === uniforms[name],
        name + " needs type " + uniforms[name] + ".",
      );
      return { kind, name, type: uniforms[name] };
    }
    case "unary":
      fields("op", "source");
      return {
        kind,
        source: ref("source"),
        op: choice(data.op, [
          "abs",
          "sign",
          "negate",
          "length",
          "normalize",
          "sin",
          "cos",
          "floor",
          "ceil",
          "fract",
          "sqrt",
          "saturate",
        ]),
      };
    case "binary":
      fields("op", "left", "right");
      return {
        kind,
        left: ref("left"),
        right: ref("right"),
        op: choice(data.op, [
          "add",
          "subtract",
          "multiply",
          "divide",
          "min",
          "max",
          "dot",
          "cross",
          "reflect",
          "step",
          "pow",
          "mod",
          "distance",
        ]),
      };
    case "mix":
      fields("a", "b", "t");
      return { kind, a: ref("a"), b: ref("b"), t: ref("t") };
    case "compose":
      fields("type", "parts");
      check(
        Array.isArray(data.parts) &&
          data.parts.length >= 1 &&
          data.parts.length <= 4,
        "Compose needs one to four parts.",
      );
      return {
        kind,
        type: choice(data.type, ["vec2", "vec3", "vec4"]),
        parts: data.parts.map((n) => reference(n, index)),
      };
    case "swizzle":
      fields("source", "pattern");
      check(
        typeof data.pattern === "string" && /^[xyzw]{1,4}$/.test(data.pattern),
        "Use one to four components from xyzw.",
      );
      return { kind, source: ref("source"), pattern: data.pattern };
    case "faceDirection":
    case "modelMatrix":
    case "screenCoordinate":
      fields();
      return { kind };
    case "interpolate":
      fields("source");
      return { kind, source: ref("source") };
    default:
      throw Error("Unsupported node kind.");
  }
}

/** Validate portable node JSON and run the native type and stage checker before use. */
export function readNodeGraph(value: unknown): ShaderGraph {
  if (
    value &&
    typeof value === "object" &&
    validGraphs.has(value as ShaderGraph)
  )
    return value as ShaderGraph;
  const input = object(value);
  keys(input, ["domain", "color", "positionOffset", "nodes"]);
  check(input.domain === "surface", "Use the surface domain.");
  check(
    Array.isArray(input.nodes) &&
      input.nodes.length > 0 &&
      input.nodes.length <= 128,
    "Use between 1 and 128 nodes.",
  );
  const nodes = input.nodes.map((value, index) => {
    try {
      return parseNode(value, index);
    } catch (error) {
      throw Error(
        "Node " +
          index +
          " — " +
          (error instanceof Error ? error.message : "Invalid graph."),
      );
    }
  });
  const graph: ShaderGraph = {
    domain: "surface",
    nodes,
    color: reference(input.color, nodes.length),
    ...(input.positionOffset === undefined
      ? {}
      : { positionOffset: reference(input.positionOffset, nodes.length) }),
  };
  analyzeShaderGraph(graph);
  const frozen = freezeShaderGraph(graph);
  validGraphs.add(frozen);
  return frozen;
}

/** Fallback surface for a freshly created graph material. */
export const initialGraph = readNodeGraph(graphPresets.Tint);
