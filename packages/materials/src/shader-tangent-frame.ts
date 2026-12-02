import type { MaterialSide } from "./material.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/**
 * Derivative axes before applying the common tangent-frame scale.
 * @internal
 */
export function derivativeTangentAxes(
  position: ShaderExpression,
  normal: ShaderExpression,
  uv: ShaderExpression,
): { tangent: ShaderExpression; bitangent: ShaderExpression } {
  const dx = position.dFdx(),
    dy = position.dFdy();
  const ds = uv.dFdx(),
    dt = uv.dFdy();
  const p = dy.cross(normal),
    q = normal.cross(dx);
  return {
    tangent: p.multiply(ds.swizzle("x")).add(q.multiply(dt.swizzle("x"))),
    bitangent: p.multiply(ds.swizzle("y")).add(q.multiply(dt.swizzle("y"))),
  };
}

/** Scaled derivative tangent/bitangent axes matching r187 `tangentViewFrame` / `bitangentViewFrame`. */
export function shaderTangentViewFrame(
  builder: ShaderGraphBuilder,
  position: ShaderExpression,
  normal: ShaderExpression,
  uv = builder.uv(),
): { tangent: ShaderExpression; bitangent: ShaderExpression } {
  const { tangent, bitangent } = derivativeTangentAxes(position, normal, uv);
  const squared = tangent.dot(tangent).max(bitangent.dot(bitangent));
  const scale = squared.compare("==", 0).choose(0, squared.inverseSqrt());
  return {
    tangent: tangent.multiply(scale),
    bitangent: bitangent.multiply(scale),
  };
}

/** Construct a fragment tangent-to-surface matrix from position and UV derivatives in one coordinate space. */
export function shaderCotangentFrame(
  builder: ShaderGraphBuilder,
  position: ShaderExpression,
  normal: ShaderExpression,
  uv = builder.uv(),
): ShaderExpression {
  const { tangent, bitangent } = shaderTangentViewFrame(
    builder,
    position,
    normal,
    uv,
  );
  return builder.matrixFromColumns(tangent, bitangent, normal);
}

/** r187 `TBNViewMatrix` from derivative tangent frames and oriented view normal. */
export function shaderTbnViewMatrix(
  builder: ShaderGraphBuilder,
  position: ShaderExpression,
  normal: ShaderExpression,
  uv = builder.uv(),
  side?: MaterialSide,
): ShaderExpression {
  let { tangent, bitangent } = shaderTangentViewFrame(
    builder,
    position,
    normal,
    uv,
  );
  if (side === "back") {
    tangent = tangent.negate();
    bitangent = bitangent.negate();
  } else if (side === "double") {
    const face = builder.faceDirection();
    tangent = tangent.multiply(face);
    bitangent = bitangent.multiply(face);
  }
  return builder.matrixFromColumns(tangent, bitangent, normal);
}

/** Project a surface-to-eye direction onto tangent, bitangent and normal axes. */
export function shaderParallaxDirection(
  frame: ShaderExpression,
  viewDirection: ShaderExpression,
): ShaderExpression {
  return frame.transpose().multiply(viewDirection);
}

/** Displace a 2D texture coordinate by the scaled XY components of the tangent-space eye direction. */
export function shaderParallaxUv(
  uv: ShaderExpression,
  tangentViewDirection: ShaderExpression,
  scale: ShaderOperand,
): ShaderExpression {
  return uv.subtract(tangentViewDirection.swizzle("xy").multiply(scale));
}

/** Bend a surface normal toward the anisotropic reflection direction according to anisotropy and roughness. */
export function shaderAnisotropicBentNormal(
  b: ShaderGraphBuilder,
  normal: ShaderExpression,
  viewDirection: ShaderExpression,
  anisotropyBitangent: ShaderExpression,
  anisotropy: ShaderOperand,
  roughness: ShaderOperand,
): ShaderExpression {
  const bent = anisotropyBitangent
    .cross(viewDirection)
    .cross(anisotropyBitangent)
    .normalize();
  const weight = b
    .constant(1)
    .subtract(
      b.expression(anisotropy).multiply(b.constant(1).subtract(roughness)),
    );
  const squared = weight.multiply(weight);
  return bent.mix(normal, squared.multiply(squared)).normalize();
}
