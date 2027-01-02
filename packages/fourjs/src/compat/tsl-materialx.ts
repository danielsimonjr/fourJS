import {
  materialXAtan2,
  materialXConditional,
  materialXSafePower,
  materialXSeparate,
  materialXSmoothstep,
} from "@fourjs/materials";
import {
  add,
  sub,
  mul,
  div,
  pow,
  mod,
  mix,
  step,
  smoothstep,
  node,
  snapshot,
  type TslInput,
} from "./tsl-core.js";
import { frameId } from "./tsl-uniforms.js";

/** Interpolate two values with the method receiver as the first operand. */
export function mixElement(factor: TslInput, low: TslInput, high: TslInput) {
  return mix(low, high, factor);
}
/** Compare a value to a threshold using receiver-first order. */
export function stepElement(value: TslInput, threshold: TslInput) {
  return step(threshold, value);
}
/** Hermite interpolation in receiver-first order. */
export function smoothstepElement(
  value: TslInput,
  low: TslInput,
  high: TslInput,
) {
  return smoothstep(low, high, value);
}

/** MaterialX elapsed frame index, shared with the renderer's animation clock. */
export function mx_frame() {
  return frameId;
}
/** Add two scalar or vector operands with MaterialX defaults. */
export function mx_add(input: TslInput = 0, amount: TslInput = 0) {
  return add(input, amount);
}
/** Subtract the second operand from the first. */
export function mx_subtract(input: TslInput = 0, amount: TslInput = 0) {
  return sub(input, amount);
}
/** Componentwise MaterialX product. */
export function mx_multiply(input: TslInput = 0, scale: TslInput = 1) {
  return mul(input, scale);
}
/** Componentwise MaterialX quotient. */
export function mx_divide(input: TslInput = 0, divisor: TslInput = 1) {
  return div(input, divisor);
}
/** Raise a base to an exponent. Use mx_safepower for signed inputs. */
export function mx_power(input: TslInput = 0, exponent: TslInput = 1) {
  return pow(input, exponent);
}
/** Floor-based modulo, including for negative inputs. */
export function mx_modulo(input: TslInput = 0, divisor: TslInput = 1) {
  return mod(input, divisor);
}
/** Subtract each channel from a reference amount. */
export function mx_invert(input: TslInput = 0, amount: TslInput = 1) {
  return sub(amount, input);
}
/** Signed angle in radians from the positive X axis. */
export function mx_atan2(y: TslInput = 0, x: TslInput = 1) {
  const readY = snapshot(y),
    readX = snapshot(x);
  return node((b) => materialXAtan2(b, readY(b), readX(b)));
}
/** Preserve the sign of the first input component under fractional powers. */
export function mx_safepower(input: TslInput = 0, exponent: TslInput = 1) {
  const x = snapshot(input),
    power = snapshot(exponent);
  return node((b) => materialXSafePower(b, x(b), power(b)));
}
/** Interpolate each lane, applying a step for equal or reversed edges. */
export function mx_smoothstep(
  value: TslInput = 0,
  low: TslInput = 0,
  high: TslInput = 1,
) {
  const x = snapshot(value),
    a = snapshot(low),
    c = snapshot(high);
  return node((b) => materialXSmoothstep(b, x(b), a(b), c(b)));
}
/** Select a numbered lane or MaterialX output such as outA or outy. */
export function mx_separate(input: TslInput, output?: string | number | null) {
  const x = snapshot(input);
  return node((b) => materialXSeparate(b, x(b), output));
}

function conditional(operation: "ifgreater" | "ifgreatereq" | "ifequal") {
  return (
    left: TslInput = operation === "ifequal" ? 0 : 1,
    right: TslInput = 0,
    yes: TslInput = 0,
    no: TslInput = 0,
  ) => {
    const a = snapshot(left),
      c = snapshot(right),
      on = snapshot(yes),
      off = snapshot(no);
    return node((b) =>
      materialXConditional(b, operation, a(b), c(b), on(b), off(b)),
    );
  };
}
/** Select a whole value or each lane using strict greater-than. */
export const mx_ifgreater = /* @__PURE__ */ conditional("ifgreater");
/** Select a whole value or each lane using inclusive greater-than. */
export const mx_ifgreatereq = /* @__PURE__ */ conditional("ifgreatereq");
/** Select a whole value or each lane by equality. */
export const mx_ifequal = /* @__PURE__ */ conditional("ifequal");
