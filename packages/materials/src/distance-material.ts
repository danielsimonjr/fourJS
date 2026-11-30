import {
  graphDisplacedPosition,
  type GraphDisplacementOptions,
} from "./graph-displacement.js";
import { graphTextureUv } from "./graph-texture-uv.js";
import type { MaterialOptions } from "./material.js";
import { NodeMaterialBuilder } from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";
import type { TextureUvTransform } from "./texture-uv-transform.js";
import type { MaterialTexture } from "./texture.js";

/** World-space reference, radial interval and optional alpha-masked surface. */
export interface DistanceMaterialOptions
  extends MaterialOptions, GraphDisplacementOptions {
  /** World-space point from which to measure distance. Defaults to the origin. */
  referencePosition?: readonly [number, number, number];
  /** Radial distance encoded as red zero. Defaults to 0.5. */
  nearDistance?: number;
  /** Radial distance encoded as red one. Defaults to 500. */
  farDistance?: number;
  /** Cut off fragments whose sampled alpha falls below this threshold. */
  alphaCutoff?: number;
  /** Stochastic alpha coverage in object space. */
  alphaHash?: boolean;
  /** Base texture alpha multiplied by alphaMap green. */
  map?: MaterialTexture;
  alphaMap?: MaterialTexture;
  mapTransform?: TextureUvTransform;
  alphaMapTransform?: TextureUvTransform;
}

/** Renders normalized world-space distance to red, as used by r187 point-light shadow passes. */
export function createDistanceMaterial(
  options: DistanceMaterialOptions = {},
): NodeMaterial {
  const {
    referencePosition = [0, 0, 0],
    nearDistance = 0.5,
    farDistance = 500,
    alphaCutoff = 0,
    alphaHash = false,
    map,
    alphaMap,
    displacementMap,
    displacementScale = 1,
    displacementBias = 0,
    displacementMapTransform,
    mapTransform,
    alphaMapTransform,
    ...state
  } = options;
  if (
    !referencePosition.every(Number.isFinite) ||
    !Number.isFinite(nearDistance) ||
    !Number.isFinite(farDistance) ||
    nearDistance < 0 ||
    farDistance <= nearDistance
  )
    throw new RangeError(
      "Expected a finite reference and increasing nonnegative distance range.",
    );
  if (!Number.isFinite(alphaCutoff) || alphaCutoff < 0 || alphaCutoff > 1)
    throw new RangeError("Distance material alpha cutoff must be in [0,1].");
  const b = new NodeMaterialBuilder(),
    textures: Record<string, MaterialTexture> = {};
  const uniforms: Record<string, readonly number[]> = {
    referencePosition,
    distanceRange: [nearDistance, farDistance],
  };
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
  const world = b.modelMatrix().multiply(b.vec4(position, 1)).swizzle("xyz");
  const range = b.uniform("distanceRange", "vec2"),
    near = range.swizzle("x");
  const radial = world
    .subtract(b.uniform("referencePosition", "vec3"))
    .length()
    .subtract(near)
    .divide(range.swizzle("y").subtract(near))
    .saturate();
  let alpha = b.constant(1);
  if (alphaCutoff > 0 || alphaHash) {
    if (map) {
      textures.map = map;
      alpha = b.sampler("map", graphTextureUv(b, mapTransform)).swizzle("w");
    }
    if (alphaMap) {
      textures.alphaMap = alphaMap;
      alpha = alpha.multiply(
        b
          .sampler("alphaMap", graphTextureUv(b, alphaMapTransform))
          .swizzle("y"),
      );
    }
    b.alphaDiscard = { cutoff: alphaCutoff, hash: alphaHash, opaque: true };
  }
  b.output.color = b.vec4(radial, 0, 0, alpha);
  return b.build({
    ...state,
    opacity: 1,
    uniforms,
    textures,
  });
}
