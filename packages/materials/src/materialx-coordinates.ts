import { rotateMaterialXVector } from "./shader-uv.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** Filters a scalar threshold using the Euclidean screen-space derivative footprint. */
export function materialXAntialiasedStep(
  b: ShaderGraphBuilder,
  threshold: ShaderOperand,
  value: ShaderExpression,
): ShaderExpression {
  if (
    b.typeOf(value) !== "float" ||
    b.typeOf(b.expression(threshold)) !== "float"
  )
    throw new RangeError("Antialiased steps require scalar inputs.");
  const radius = b
    .vec2(value.dFdx(), value.dFdy())
    .length()
    .multiply(Math.SQRT1_2);
  const edge = b.expression(threshold);
  return value.smoothstep(edge.subtract(radius), edge.add(radius));
}

/** Mixes endpoints along a clamped UV axis, or splits them at a filtered threshold when a center is given. */
export function materialXDirectionalRamp(
  b: ShaderGraphBuilder,
  axis: "x" | "y",
  low: ShaderOperand,
  high: ShaderOperand,
  uv = b.uv(),
  center?: ShaderOperand,
): ShaderExpression {
  if (b.typeOf(uv) !== "vec2")
    throw new RangeError("A MaterialX ramp requires vec2 coordinates.");
  const t = uv.swizzle(axis);
  return b.mix(
    low,
    high,
    center === undefined
      ? t.saturate()
      : materialXAntialiasedStep(b, center, t),
  );
}

/** Interpolates top-left, top-right, bottom-left and bottom-right values with the origin at bottom left. */
export function materialXFourCornerRamp(
  b: ShaderGraphBuilder,
  tl: ShaderOperand,
  tr: ShaderOperand,
  bl: ShaderOperand,
  br: ShaderOperand,
  uv = b.uv(),
): ShaderExpression {
  return materialXDirectionalRamp(
    b,
    "y",
    materialXDirectionalRamp(b, "x", bl, br, uv),
    materialXDirectionalRamp(b, "x", tl, tr, uv),
    uv,
  );
}

/** MaterialX place2d controls. Rotation is clockwise in degrees. Scaling divides centered UVs. */
export interface MaterialXPlacement {
  pivot?: ShaderOperand;
  scale?: ShaderOperand;
  rotate?: ShaderOperand;
  offset?: ShaderOperand;
  /** Zero selects scale, rotation, translation. One selects translation, rotation, scale. */
  operationOrder?: ShaderOperand;
}

/** Places a UV in MaterialX texture space with independent pivot, scale, rotation and translation. */
export function materialXPlace2d(
  b: ShaderGraphBuilder,
  uv: ShaderExpression,
  options: MaterialXPlacement = {},
): ShaderExpression {
  const {
    pivot = [0, 0],
    scale = [1, 1],
    rotate = 0,
    offset = [0, 0],
    operationOrder = 0,
  } = options;
  if (
    b.typeOf(uv) !== "vec2" ||
    [pivot, scale, offset].some((v) => b.typeOf(b.expression(v)) !== "vec2")
  )
    throw new RangeError(
      "MaterialX placement requires vec2 coordinates, pivot, scale and offset.",
    );
  const centered = uv.subtract(pivot);
  const srt = () =>
    rotateMaterialXVector(b, centered.divide(scale), rotate)
      .subtract(offset)
      .add(pivot);
  const trs = () =>
    rotateMaterialXVector(b, centered.subtract(offset), rotate)
      .divide(scale)
      .add(pivot);
  if (typeof operationOrder === "number")
    return Math.abs(operationOrder) > Number.EPSILON ? trs() : srt();
  return b.expression(operationOrder).compare(">=", 0.5).choose(trs(), srt());
}

/** Encodes the UV-space normal of a scalar height field using fragment derivatives. */
export function materialXHeightToNormal(
  b: ShaderGraphBuilder,
  height: ShaderExpression,
  scale: ShaderOperand = 1,
  uv: ShaderExpression = b.uv(),
): ShaderExpression {
  const slope = height.multiply(1 / 16);
  const du = uv.dFdx(),
    dv = uv.dFdy();
  const tangent = b.vec3(du, slope.dFdx().multiply(scale));
  const bitangent = b.vec3(dv, slope.dFdy().multiply(scale));
  const normal = tangent.cross(bitangent);
  const facing = normal
    .swizzle("z")
    .compare("<", 0)
    .choose(normal.multiply(-1), normal);
  const valid = normal
    .dot(normal)
    .compare("<", 1e-12)
    .choose([0, 0, 1], facing);
  return valid.normalize().multiply(0.5).add(0.5);
}
