import {
  materialXNumericPorts,
  type MaterialXNumericOperator,
} from "./materialx-numeric.js";
import { modelError } from "./model-package.js";

/** A MaterialX image resolved against the containing document, with its authored color space and UV set. */
export interface MaterialXImage {
  readonly url: string;
  readonly colorSpace?: string;
  readonly texCoord: 0 | 1;
  /** Reads the embedded image from a .mtlx.zip package; absent for external image URLs. */
  readonly readBytes?: () => Promise<Uint8Array>;
}

const ports = {
  add: ["in1", "in2"],
  subtract: ["in1", "in2"],
  multiply: ["in1", "in2"],
  divide: ["in1", "in2"],
  modulo: ["in1", "in2"],
  invert: ["in", "amount"],
  min: ["in1", "in2"],
  max: ["in1", "in2"],
  power: ["in1", "in2"],
  normalize: ["in"],
  rotate2d: ["in", "amount"],
  rotate3d: ["in", "amount", "axis"],
  rgbtohsv: ["in"],
  hsvtorgb: ["in"],
  magnitude: ["in"],
  dotproduct: ["in1", "in2"],
  distance: ["in1", "in2"],
  crossproduct: ["in1", "in2"],
  mix: ["bg", "fg", "mix"],
} as const;

/** A constant or per-fragment MaterialX value with its validated component count. */
export type MaterialXExpression = { readonly components: number } & (
  | { readonly kind: "constant"; readonly value: readonly number[] }
  | {
      readonly kind: "coordinate";
      readonly operator:
        | "ramplr"
        | "ramptb"
        | "splitlr"
        | "splittb"
        | "ramp4"
        | "place2d"
        | "heighttonormal";
      readonly inputs: readonly MaterialXExpression[];
    }
  | { readonly kind: "time" | "frame" }
  | { readonly kind: "uv"; readonly index: 0 | 1 }
  | {
      readonly kind: "image";
      readonly image: MaterialXImage;
      readonly uv?: MaterialXExpression;
      /** Decode encoded file texels when the document uses linear Rec. 709. */
      readonly decodeSrgb?: true;
    }
  | {
      readonly kind: "channel";
      readonly source: MaterialXExpression;
      readonly index: number;
    }
  | {
      readonly kind: "compose";
      readonly inputs: readonly MaterialXExpression[];
    }
  | {
      readonly kind: "math";
      readonly operator: keyof typeof ports | MaterialXNumericOperator;
      readonly inputs: readonly MaterialXExpression[];
    }
);

interface Source {
  value: readonly number[];
  expression?: MaterialXExpression;
}

/** Retains the operands of an image-driven operation after the loader validates its numeric signature. */
export function materialXSampleOperation(
  kind: string,
  components: number,
  sources: ReadonlyMap<string, Source>,
): MaterialXExpression {
  function operand(name: string, defaultWidth = 1): MaterialXExpression {
    const source = sources.get(name);
    if (source?.expression) return source.expression;
    const value = source?.value ?? Array<number>(defaultWidth).fill(0);
    return { kind: "constant", components: value.length, value };
  }
  if (/^separate[234]$/.test(kind)) return operand("in");
  if (kind === "extract") {
    if (sources.get("index")?.expression)
      return modelError(
        "materialx",
        "Sampled MaterialX extract requires a constant index.",
      );
    return {
      kind: "channel",
      components: 1,
      source: operand("in"),
      index: sources.get("index")?.value[0] ?? 0,
    };
  }
  const combine = /^combine([234])$/.exec(kind);
  if (combine) {
    const count = Number(combine[1]);
    const inputs = Array.from({ length: count }, (_, i) => {
      const other = sources.get(i === 0 ? "in2" : "in1");
      return operand(
        "in" + (i + 1),
        count === 2 && other ? components - other.value.length : 1,
      );
    });
    return { kind: "compose", components, inputs };
  }
  const numeric = materialXNumericPorts(kind);
  if (numeric)
    return {
      kind: "math",
      operator: kind as MaterialXNumericOperator,
      components,
      inputs: numeric.map(([name]) => operand(name)),
    };
  if (!Object.hasOwn(ports, kind))
    return modelError(
      "materialx",
      "Unsupported sampled MaterialX operator " + kind + ".",
    );
  const operator = kind as keyof typeof ports;
  const width =
    sources.get("in1")?.value.length ??
    sources.get("in2")?.value.length ??
    components;
  const inputs = ports[operator].map((name) => {
    if (name === "axis" && !sources.has(name))
      return { kind: "constant", components: 3, value: [0, 1, 0] } as const;
    return operand(name, name === "mix" || name === "amount" ? 1 : width);
  });
  return { kind: "math", operator, components, inputs };
}
