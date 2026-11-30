import {
  graphDisplacedPosition,
  type GraphDisplacementOptions,
} from "./graph-displacement.js";
import type { MaterialOptions } from "./material.js";
import { NodeMaterialBuilder } from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";
import type { MaterialTexture } from "./texture.js";

/** Surface normal visualization with smooth or faceted shading and vertex displacement. */
export interface NormalMaterialOptions
  extends MaterialOptions, GraphDisplacementOptions {
  flatShading?: boolean;
}

/** Encodes normalized camera-space normals as linear RGB using the r187 MeshNormalMaterial convention. */
export function createNormalMaterial(
  options: NormalMaterialOptions = {},
): NodeMaterial {
  const {
    flatShading,
    displacementMap,
    displacementScale,
    displacementBias,
    displacementMapTransform,
    ...state
  } = options;
  const b = new NodeMaterialBuilder();
  const textures: Record<string, MaterialTexture> = {};
  const uniforms: Record<string, readonly number[]> = {};
  const position = graphDisplacedPosition(
    b,
    {
      displacementMap,
      displacementScale,
      displacementBias,
      displacementMapTransform,
    },
    textures,
    uniforms,
  );
  const model = b.modelMatrix();
  let normal;
  if (flatShading) {
    const world = model.multiply(b.vec4(position, 1)).swizzle("xyz");
    normal = world.dFdx().cross(world.dFdy()).normalize();
  } else {
    const x = model.multiply([1, 0, 0, 0]).swizzle("xyz"),
      y = model.multiply([0, 1, 0, 0]).swizzle("xyz"),
      z = model.multiply([0, 0, 1, 0]).swizzle("xyz"),
      yz = y.cross(z),
      n = b.attribute("normal");
    const transformed = yz
      .multiply(n.swizzle("x"))
      .add(z.cross(x).multiply(n.swizzle("y")))
      .add(x.cross(y).multiply(n.swizzle("z")))
      .normalize()
      .multiply(b.unary("sign", x.dot(yz)));
    normal = b.interpolate(transformed).normalize();
    if (state.side === "back") normal = normal.negate();
    else if (state.side === "double")
      normal = normal.multiply(b.faceDirection());
  }
  // Remove off-center perspective offsets from the projection's right and up rows.
  const rows = b.viewProjection().transpose();
  const w = rows.multiply([0, 0, 0, 1]).swizzle("xyz");
  const axis = (v: readonly number[]) => {
    const row = rows.multiply(v).swizzle("xyz");
    return row
      .subtract(w.multiply(row.dot(w).divide(w.dot(w).max(1e-12))))
      .normalize();
  };
  const right = axis([1, 0, 0, 0]),
    up = axis([0, 1, 0, 0]);
  const viewNormal = b.vec3(
    right.dot(normal),
    up.dot(normal),
    right.cross(up).dot(normal),
  );
  if (
    !state.transparent &&
    !state.alphaToCoverage &&
    (!state.blendMode ||
      state.blendMode === "normal" ||
      state.blendMode === "source-over")
  )
    b.alphaDiscard = { opaque: true };
  b.output.color = b.vec4(viewNormal.multiply(0.5).add(0.5), 1);
  return b.build({
    ...state,
    textures,
    uniforms,
  });
}
