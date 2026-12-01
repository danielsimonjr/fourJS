import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** Matrices and vertex streams used when shading a mesh in its local, world, view and clip spaces. */
export interface ShaderMeshPositionInputs {
  readonly modelView: ShaderExpression;
  readonly projection: ShaderExpression;
  /** Nonzero for an orthographic view. */
  readonly orthographic: ShaderOperand;
  /** Local vertex position after deformation. Defaults to the geometry plus the current graph position offset. */
  readonly local?: ShaderExpression;
  /** Previous local vertex pose. Supply the previous vertex stream when animating geometry. */
  readonly previous?: ShaderExpression;
}

/** Interpolate authored or deformed positions and directions across a mesh surface. */
export function shaderMeshPositions(
  b: ShaderGraphBuilder,
  inputs: ShaderMeshPositionInputs,
) {
  const geometry = b.attribute("position");
  const offset = b.output.positionOffset;
  const local = inputs.local ?? (offset ? geometry.add(offset) : geometry);
  const vertex = b.vec4(local, 1);
  const worldMatrix = b.modelMatrix();
  const viewVertex = inputs.modelView.multiply(vertex);
  const viewPosition = b.interpolate(viewVertex.swizzle("xyz"));
  const projected = b.interpolate(inputs.projection.multiply(viewVertex));
  const override = b.output.clipPosition;
  const clip = override ? b.interpolate(override) : projected;
  const reconstructed = override
    ? inputs.projection.inverse().multiply(clip)
    : null;
  const view = reconstructed
    ? reconstructed.swizzle("xyz").divide(reconstructed.swizzle("w"))
    : viewPosition;
  const direction = worldMatrix
    .multiply(b.vec4(local, 0))
    .swizzle("xyz")
    .normalize();
  return {
    geometry,
    local: b.interpolate(local),
    previous: b.interpolate(inputs.previous ?? geometry),
    world: b.interpolate(worldMatrix.multiply(vertex).swizzle("xyz")),
    view,
    clip,
    projected,
    worldDirection: b.interpolate(direction).normalize(),
    viewDirection: b
      .expression(inputs.orthographic)
      .choose([0, 0, 1], viewPosition.negate().normalize()),
  };
}
