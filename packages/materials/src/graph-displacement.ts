import { graphTextureUv } from "./graph-texture-uv.js";
import type { NodeMaterialBuilder } from "./node-material-builder.js";
import type { TextureUvTransform } from "./texture-uv-transform.js";
import type { MaterialTexture } from "./texture.js";

/** Vertex texture displacement along the normalized object-space normal. */
export interface GraphDisplacementOptions {
  /** Red-channel displacement sampled per vertex along its normalized object-space normal. */
  displacementMap?: MaterialTexture;
  /** Multiplier for sampled displacement. Defaults to one. */
  displacementScale?: number;
  /** Offset added after scaling. Defaults to zero. */
  displacementBias?: number;
  displacementMapTransform?: TextureUvTransform;
}

/** Apply the same displaced object position to rasterization and fragment evaluation. */
export function graphDisplacedPosition(
  b: NodeMaterialBuilder,
  options: GraphDisplacementOptions,
  textures: Record<string, MaterialTexture>,
  uniforms: Record<string, readonly number[]>,
) {
  const {
    displacementMap,
    displacementScale = 1,
    displacementBias = 0,
    displacementMapTransform,
  } = options;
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
  return position;
}
