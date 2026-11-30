import {
  graphDisplacedPosition,
  type GraphDisplacementOptions,
} from "./graph-displacement.js";
import {
  graphSurfaceNormal,
  type SurfaceNormalMaps,
} from "./graph-surface-normal.js";
import { graphTextureUv } from "./graph-texture-uv.js";
import type { TextureUvTransform } from "./texture-uv-transform.js";
import type { MaterialOptions } from "./material.js";
import {
  NodeMaterialBuilder,
  type ShaderExpression,
} from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";
import type { MaterialTexture } from "./texture.js";

/** Surface normal visualization with smooth or faceted shading and vertex displacement. */
export interface NormalMaterialOptions
  extends MaterialOptions, GraphDisplacementOptions, SurfaceNormalMaps {
  normalMapTransform?: TextureUvTransform;
  bumpMapTransform?: TextureUvTransform;
  flatShading?: boolean;
}

/** Encodes normalized camera-space normals as linear RGB using the r187 MeshNormalMaterial convention. */
export function createNormalMaterial(
  options: NormalMaterialOptions = {},
): NodeMaterial {
  const {
    flatShading,
    normalMap,
    normalSpace,
    normalScale = [1, 1],
    normalMapTransform,
    bumpMap,
    bumpScale = 1,
    bumpMapTransform,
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
  const world = model.multiply(b.vec4(position, 1)).swizzle("xyz");
  const face =
    state.side === "back"
      ? b.constant(-1)
      : state.side === "double"
        ? b.faceDirection()
        : b.constant(1);
  function worldNormal(n: ShaderExpression) {
    const x = model.multiply([1, 0, 0, 0]).swizzle("xyz"),
      y = model.multiply([0, 1, 0, 0]).swizzle("xyz"),
      z = model.multiply([0, 0, 1, 0]).swizzle("xyz"),
      yz = y.cross(z);
    return yz
      .multiply(n.swizzle("x"))
      .add(z.cross(x).multiply(n.swizzle("y")))
      .add(x.cross(y).multiply(n.swizzle("z")))
      .normalize()
      .multiply(b.unary("sign", x.dot(yz)));
  }
  let normal = flatShading
    ? world.dFdx().cross(world.dFdy()).normalize()
    : b
        .interpolate(worldNormal(b.attribute("normal")))
        .normalize()
        .multiply(face);
  if (normalMap || bumpMap) {
    if (normalMap) {
      textures.normalMap = normalMap;
      if (normalSpace !== "object") uniforms.normalScale = normalScale;
    } else if (bumpMap) {
      textures.bumpMap = bumpMap;
      uniforms.bumpScale = [bumpScale];
    }
    normal = graphSurfaceNormal(
      b,
      { normalMap, normalSpace, bumpMap, side: state.side },
      world,
      normal,
      face,
      (slot) =>
        graphTextureUv(
          b,
          slot === "normalMap" ? normalMapTransform : bumpMapTransform,
        ),
      worldNormal,
    );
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
