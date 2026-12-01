import type {
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

function first(b: ShaderGraphBuilder, value: ShaderOperand) {
  const v = b.expression(value);
  return b.typeOf(v) === "float" ? v : v.swizzle("x");
}

/** Signed angle in radians measured from the positive X axis. */
export function materialXAtan2(
  b: ShaderGraphBuilder,
  y: ShaderOperand = 0,
  x: ShaderOperand = 1,
) {
  return b.expression(y).atan2(x);
}

/** Raises the magnitude of the first component to a power and restores its sign. */
export function materialXSafePower(
  b: ShaderGraphBuilder,
  input: ShaderOperand,
  exponent: ShaderOperand = 1,
) {
  const x = first(b, input);
  return x
    .abs()
    .pow(exponent)
    .multiply(x.compare(">", 0).subtract(x.compare("<", 0)));
}

/** Scales the first input component about a pivot. */
export function materialXContrast(
  b: ShaderGraphBuilder,
  input: ShaderOperand,
  amount: ShaderOperand = 1,
  pivot: ShaderOperand = 0.5,
) {
  return first(b, input).subtract(pivot).multiply(amount).add(pivot);
}

/** Hermite interpolation with a step at the high edge for equal or reversed bounds. */
export function materialXSmoothstep(
  b: ShaderGraphBuilder,
  input: ShaderOperand,
  low: ShaderOperand = 0,
  high: ShaderOperand = 1,
) {
  const x = b.expression(input),
    hi = b.expression(high);
  const t = x
    .subtract(low)
    .divide(hi.subtract(low).abs().max(1e-6))
    .clamp(0, 1);
  return t
    .multiply(t)
    .multiply(b.expression(3).subtract(t.multiply(2)))
    .mix(hi.step(x), hi.step(low));
}

/** Selects an entire value with a scalar condition or individual components with a vector condition. */
export function materialXConditional(
  b: ShaderGraphBuilder,
  operation: "ifgreater" | "ifgreatereq" | "ifequal",
  value1: ShaderOperand,
  value2: ShaderOperand,
  in1: ShaderOperand,
  in2: ShaderOperand,
) {
  const op =
    operation === "ifequal" ? "==" : operation === "ifgreater" ? ">" : ">=";
  const a = b.expression(value1),
    k = b.typeOf(a),
    rhs = b.expression(value2),
    rk = b.typeOf(rhs);
  const width = k === "float" ? rk : k;
  if (width === "vec2" || width === "vec3" || width === "vec4") {
    const lanes = "xyzw".slice(0, Number(width.slice(3)));
    const component = (v: ShaderOperand, lane: string) => {
      const e = b.expression(v);
      return b.typeOf(e) === "float" ? e : e.swizzle(lane);
    };
    return b[width](
      ...Array.from(lanes, (c) =>
        component(a, c)
          .compare(op, component(rhs, c))
          .choose(component(in1, c), component(in2, c)),
      ),
    );
  }
  return a.compare(op, rhs).choose(in1, in2);
}

/** Selects a named or numbered vector component, preserving the input for an unknown output name. */
export function materialXSeparate(
  b: ShaderGraphBuilder,
  input: ShaderOperand,
  output?: string | number | null,
) {
  const v = b.expression(input);
  const name =
    typeof output === "string" ? output.replace(/^out/, "").toLowerCase() : "";
  const channel =
    typeof output === "number"
      ? output
      : name.length === 1
        ? "xyzwrgba".indexOf(name) % 4
        : -1;
  if (
    typeof output === "number" &&
    (!Number.isInteger(output) || output < 0 || output > 3)
  )
    throw new RangeError("Invalid MaterialX component index.");
  return channel < 0 ? v : v.swizzle("xyzw"[channel]);
}
