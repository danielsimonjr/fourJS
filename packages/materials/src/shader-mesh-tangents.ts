import type { MaterialSide } from "./material.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";
import { shaderCotangentFrame } from "./shader-tangent-frame.js";

/** Tangent-space inputs for a mesh draw. Supply the normals from shaderMeshNormals in the same graph. */
export interface ShaderMeshTangentInputs {
  readonly modelView: ShaderExpression;
  readonly viewMatrix: ShaderExpression;
  readonly viewPosition: ShaderExpression;
  readonly normals: {
    readonly geometry: ShaderExpression;
    readonly local: ShaderExpression;
    readonly view: ShaderExpression;
    readonly world: ShaderExpression;
  };
  readonly side?: MaterialSide;
  readonly flatShading?: boolean;
  readonly hasTangents?: boolean;
  readonly uv?: ShaderExpression;
  readonly local?: ShaderExpression;
}

/** Read mesh tangent frames with authored handedness or derive the view-space axes from UV and position gradients. */
export function shaderMeshTangents(
  b: ShaderGraphBuilder,
  inputs: ShaderMeshTangentInputs,
) {
  const { normals } = inputs;
  const authored = inputs.hasTangents !== false;
  const geometry = authored ? b.attribute("tangent") : b.constant([0, 0, 0, 1]);
  const local = inputs.local ?? geometry.swizzle("xyz");
  const handedness = geometry.swizzle("w");
  const bitangent = (n: ShaderExpression, t: ShaderExpression) =>
    n.cross(t).multiply(handedness).normalize();
  const orient = (n: ShaderExpression) => {
    if (!inputs.flatShading && inputs.side === "double")
      return n.multiply(b.faceDirection());
    if (!inputs.flatShading && inputs.side === "back") return n.negate();
    return n;
  };
  const vertexView = inputs.modelView.multiply(b.vec4(local, 0)).swizzle("xyz");
  const frame = authored
    ? null
    : shaderCotangentFrame(b, inputs.viewPosition, normals.view, inputs.uv);
  const view = orient(
    frame ? frame.multiply([1, 0, 0]) : b.interpolate(vertexView).normalize(),
  );
  const toWorld = (d: ShaderExpression) =>
    inputs.viewMatrix
      .transpose()
      .multiply(b.vec4(d, 0))
      .swizzle("xyz")
      .normalize();
  const vertexWorld = toWorld(vertexView);
  const world = frame
    ? toWorld(view)
    : b
        .interpolate(
          !inputs.flatShading && inputs.side === "back"
            ? vertexWorld.negate()
            : vertexWorld,
        )
        .normalize();
  return {
    geometry,
    local,
    view,
    world,
    bitangentGeometry: bitangent(normals.geometry, geometry.swizzle("xyz")),
    bitangentLocal: bitangent(normals.local, local),
    bitangentView: orient(
      frame ? frame.multiply([0, 1, 0]) : bitangent(normals.view, view),
    ),
    bitangentWorld: bitangent(normals.world, world),
  };
}
