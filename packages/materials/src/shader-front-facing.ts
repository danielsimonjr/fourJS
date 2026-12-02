import type { MaterialSide } from "./material.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

/**
 * r187 {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/display/FrontFacingNode.js | negateOnBackSide}:
 * flip or scale a direction by material face and fragment orientation.
 */
export function shaderNegateOnBackSide(
  b: ShaderGraphBuilder,
  vector: ShaderExpression,
  side: MaterialSide = "front",
): ShaderExpression {
  if (side === "back") return vector.negate();
  if (side === "double") return vector.multiply(b.faceDirection());
  return vector;
}

/**
 * Deprecated r187 alias of {@link shaderNegateOnBackSide}; behavior matches three without a host warning.
 */
export function shaderDirectionToFaceDirection(
  b: ShaderGraphBuilder,
  vector: ShaderExpression,
  side: MaterialSide = "front",
): ShaderExpression {
  return shaderNegateOnBackSide(b, vector, side);
}
