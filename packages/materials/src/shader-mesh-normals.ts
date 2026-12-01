import type { MaterialSide } from "./material.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";

/** Transform a surface normal by the inverse transpose of the matrix's linear part. */
export function shaderTransformNormal(
  b: ShaderGraphBuilder,
  normal: ShaderExpression,
  matrix = b.modelMatrix(),
): ShaderExpression {
  const linear =
    b.typeOf(matrix) === "mat4"
      ? b.matrixFromColumns(
          matrix.multiply([1, 0, 0, 0]).swizzle("xyz"),
          matrix.multiply([0, 1, 0, 0]).swizzle("xyz"),
          matrix.multiply([0, 0, 1, 0]).swizzle("xyz"),
        )
      : matrix;
  return linear.inverse().transpose().multiply(normal).normalize();
}

/** Surface data in the current draw. Matrices use the active model and camera. */
export interface ShaderMeshNormalInputs {
  readonly modelViewNormal: ShaderExpression;
  readonly viewMatrix: ShaderExpression;
  readonly viewPosition: ShaderExpression;
  readonly flatShading?: boolean;
  /** Set to false for geometry without a normal stream. Local reads use +Y and geometry shading uses face derivatives. */
  readonly hasNormals?: boolean;
  readonly side?: MaterialSide;
  /** Substitute a deformed normal or a fallback for geometry without normals. */
  readonly local?: ShaderExpression;
  /** Authored material normal in view space. */
  readonly surface?: ShaderExpression;
  /** Authored clearcoat normal in view space. */
  readonly clearcoat?: ShaderExpression;
}

/** Read local normal attributes, flat and smooth geometry normals, and authored material normals. */
export function shaderMeshNormals(
  b: ShaderGraphBuilder,
  inputs: ShaderMeshNormalInputs,
) {
  const geometry = b.attribute("normal");
  const missing = inputs.hasNormals === false;
  const local = inputs.local ?? (missing ? b.constant([0, 1, 0]) : geometry);
  const flatShading = inputs.flatShading || missing;
  const toView = (n: ShaderExpression) =>
    inputs.modelViewNormal.multiply(n).normalize();
  const inverseView = inputs.viewMatrix.transpose();
  const toWorld = (n: ShaderExpression) =>
    inverseView.multiply(b.vec4(n, 0)).swizzle("xyz").normalize();
  const flat = inputs.viewPosition
    .dFdx()
    .cross(inputs.viewPosition.dFdy())
    .normalize();
  const localView = toView(local);
  const viewGeometry = flatShading
    ? flat
    : b.interpolate(localView).normalize();
  const worldGeometry = flatShading
    ? toWorld(flat)
    : b.interpolate(toWorld(localView)).normalize();
  let surface = viewGeometry;
  if (!flatShading) {
    if (inputs.side === "back") surface = surface.negate();
    if (inputs.side === "double") surface = surface.multiply(b.faceDirection());
  }
  const view = inputs.surface ?? surface;
  return {
    geometry,
    local,
    flat,
    viewGeometry,
    worldGeometry,
    view,
    world: toWorld(view),
    clearcoat: inputs.clearcoat ?? surface,
    toView,
  };
}
