import { graphTextureUv } from "./graph-texture-uv.js";
import type { MaterialOptions } from "./material.js";
import { NodeMaterialBuilder } from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";
import type { TextureUvTransform } from "./texture-uv-transform.js";
import type { MaterialTexture } from "./texture.js";

/** World-space reference, radial interval and optional alpha-masked surface. */
export interface DistanceMaterialOptions extends MaterialOptions {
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
  /** Red-channel displacement sampled per vertex along its normalized object-space normal. */
  displacementMap?: MaterialTexture;
  /** Multiplier for sampled displacement. Defaults to one. */
  displacementScale?: number;
  /** Offset added after scaling. Defaults to zero. */
  displacementBias?: number;
  displacementMapTransform?: TextureUvTransform;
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
  let position = b.attribute("position");
  if (displacementMap) {
    if (
      !Number.isFinite(displacementScale) ||
      !Number.isFinite(displacementBias)
    )
      throw new RangeError("Expected finite displacement scale and bias.");
    textures.displacementMap = displacementMap;
    uniforms.displacement = [displacementScale, displacementBias];
    const factor = b.uniform("displacement", "vec2");
    const height = b
      .sampler("displacementMap", graphTextureUv(b, displacementMapTransform))
      .level(0)
      .swizzle("x")
      .multiply(factor.swizzle("x"))
      .add(factor.swizzle("y"));
    const offset = b.attribute("normal").normalize().multiply(height);
    b.output.positionOffset = offset;
    position = b.interpolate(position.add(offset));
  }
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
