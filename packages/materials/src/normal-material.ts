import {
  graphDisplacedPosition,
  type GraphDisplacementOptions,
} from "./graph-displacement.js";
import {
  graphWorldSurfaceNormal,
  type SurfaceNormalMaps,
} from "./graph-surface-normal.js";
import type { MaterialOptions } from "./material.js";
import { NodeMaterialBuilder } from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";
import type { MaterialTexture } from "./texture.js";

/** Surface normal visualization with smooth or faceted shading and vertex displacement. */
export interface NormalMaterialOptions
  extends MaterialOptions, GraphDisplacementOptions, SurfaceNormalMaps {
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
    normalScale,
    normalMapTransform,
    bumpMap,
    bumpScale,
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
  const normal = graphWorldSurfaceNormal(
    b,
    position,
    {
      flatShading,
      normalMap,
      normalSpace,
      normalScale,
      normalMapTransform,
      bumpMap,
      bumpScale,
      bumpMapTransform,
      side: state.side,
    },
    textures,
    uniforms,
  );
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
