import { modelError } from "./model-package.js";

/** Numeric node categories that use ordered named ports. */
export type MaterialXNumericOperator =
  | "atan2"
  | "safepower"
  | "contrast"
  | "smoothstep"
  | "ifgreater"
  | "ifgreatereq"
  | "ifequal";

const definitions = {
  atan2: [
    ["iny", 0],
    ["inx", 1],
  ],
  safepower: [
    ["in1", 0],
    ["in2", 1],
  ],
  contrast: [
    ["in", 0],
    ["amount", 1],
    ["pivot", 0.5],
  ],
  smoothstep: [
    ["in", 0],
    ["low", 0],
    ["high", 1],
  ],
  ifgreater: [
    ["value1", 1],
    ["value2", 0],
    ["in1", 0],
    ["in2", 0],
  ],
  ifgreatereq: [
    ["value1", 1],
    ["value2", 0],
    ["in1", 0],
    ["in2", 0],
  ],
  ifequal: [
    ["value1", 0],
    ["value2", 0],
    ["in1", 0],
    ["in2", 0],
  ],
} as const satisfies Record<
  MaterialXNumericOperator,
  readonly (readonly [string, number])[]
>;

/** Supplies the named float inputs and default values for numeric and selection nodes. */
export function materialXNumericPorts(kind: string) {
  return Object.hasOwn(definitions, kind)
    ? definitions[kind as MaterialXNumericOperator]
    : undefined;
}

/** Evaluates authored numeric ports, validating scalar comparisons and compatible result widths. */
export function materialXNumeric(
  node: {
    kind: string;
    attrs: Readonly<Record<string, string>>;
    inputs: ReadonlyMap<string, { type?: string }>;
  },
  read: (key: string, fallback: readonly number[]) => readonly number[],
) {
  const { kind, attrs, inputs } = node;
  const { type } = attrs;
  const ports = materialXNumericPorts(kind);
  if (!ports) return;
  const condition = kind.startsWith("if");
  const logical = condition && type === "boolean";
  const width =
    type === "float" || type === "integer" || logical
      ? 1
      : Number(/^(?:color|vector)([234])$/.exec(type ?? "")?.[1]);
  if (!width)
    return modelError(
      "materialx",
      "Unsupported MaterialX numeric output type.",
    );
  // Boolean equality overloads initialize their two boolean operands to false.
  // The numeric-operand overloads initialize their first operand to one.
  const booleanEquality =
    logical &&
    kind === "ifequal" &&
    (attrs.nodedef
      ? attrs.nodedef === "ND_ifequal_booleanB"
      : inputs.get("value1")?.type === "boolean" ||
        inputs.get("value2")?.type === "boolean");
  const args = ports.map(([name, fallback], i) => {
    const value =
      logical && (name === "in1" || (name === "value1" && !booleanEquality))
        ? 1
        : fallback;
    const w = condition && i < 2 ? 1 : width;
    const v = read(name, Array<number>(w).fill(value));
    if (
      (condition && i < 2 && v.length !== 1) ||
      (v.length !== 1 && v.length !== width)
    )
      return modelError(
        "materialx",
        "Incompatible MaterialX numeric components.",
      );
    return v;
  });
  return Array.from({ length: width }, (_, i) => {
    const [a, b, c, d] = args.map((v) => v[v.length === 1 ? 0 : i]);
    switch (kind) {
      case "atan2":
        return Math.atan2(a, b);
      case "contrast":
        return (args[0][0] - c) * b + c;
      case "safepower":
        return Math.sign(args[0][0]) * Math.abs(args[0][0]) ** b;
      case "smoothstep": {
        if (c <= b) return Number(a >= c);
        const t = Math.min(1, Math.max(0, (a - b) / Math.max(c - b, 1e-6)));
        return t * t * (3 - 2 * t);
      }
      default: {
        const selected =
          kind === "ifequal" ? a === b : kind === "ifgreater" ? a > b : a >= b;
        return selected ? c : d;
      }
    }
  });
}
