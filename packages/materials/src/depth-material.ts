import {
  graphDisplacedPosition,
  type GraphDisplacementOptions,
} from "./graph-displacement.js";
import { graphTextureUv } from "./graph-texture-uv.js";
import type { TextureUvTransform } from "./texture-uv-transform.js";
import type { MaterialOptions } from "./material.js";
import { NodeMaterialBuilder } from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";
import type { MaterialTexture } from "./texture.js";

/** Inverted monochrome or r187 depth packed into two, three or four color channels. */
export type DepthPacking = "basic" | "rgba" | "rgb" | "rg";

/** Projected depth visualization, with optional vertex displacement. */
export interface DepthMaterialOptions
  extends MaterialOptions, GraphDisplacementOptions {
  packing?: DepthPacking;
  map?: MaterialTexture;
  alphaMap?: MaterialTexture;
  mapTransform?: TextureUvTransform;
  alphaMapTransform?: TextureUvTransform;
  alphaCutoff?: number;
  alphaHash?: boolean;
}

/** Encodes the current raster depth into color using the r187 MeshDepthMaterial packing. */
export function createDepthMaterial(
  options: DepthMaterialOptions = {},
): NodeMaterial {
  const {
    packing = "basic",
    map,
    alphaMap,
    mapTransform,
    alphaMapTransform,
    alphaCutoff = 0,
    alphaHash = false,
    displacementMap,
    displacementScale,
    displacementBias,
    displacementMapTransform,
    ...state
  } = options;
  const b = new NodeMaterialBuilder(),
    textures: Record<string, MaterialTexture> = {},
    uniforms: Record<string, readonly number[]> = {};
  if (displacementMap)
    graphDisplacedPosition(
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
  const depth = b.fragmentDepth(),
    one = b.constant(1);
  if (alphaCutoff || alphaHash) {
    let coverage = one;
    if (map) {
      textures.map = map;
      coverage = b.sampler("map", graphTextureUv(b, mapTransform)).swizzle("w");
    }
    if (alphaMap) {
      textures.alphaMap = alphaMap;
      coverage = coverage.multiply(
        b
          .sampler("alphaMap", graphTextureUv(b, alphaMapTransform))
          .swizzle("y"),
      );
    }
    b.alphaDiscard = {
      source: coverage.nodeId,
      cutoff: alphaCutoff,
      hash: alphaHash,
      smooth: state.alphaToCoverage,
    };
  }
  if (packing === "basic") {
    const inverse = one.subtract(depth);
    b.output.color = b.vec4(inverse, inverse, inverse, one);
  } else {
    const channels = packing === "rgba" ? 4 : packing === "rgb" ? 3 : 2;
    const packed = [];
    const far = one.step(depth);
    // Intermediate channels contain whole bytes. Only the last channel carries a fractional residue.
    for (let i = 0; i < channels; i++) {
      const scaled = depth.multiply(256 ** i).fract();
      const value =
        i === channels - 1 ? scaled : scaled.multiply(256).floor().divide(255);
      packed.push(value.max(far));
    }
    b.output.color = b.vec4(
      packed[0],
      packed[1],
      packed[2] ?? b.constant(0),
      packed[3] ?? one,
    );
  }
  return b.build({
    ...state,
    opacity: packing === "basic" ? state.opacity : 1,
    textures,
    uniforms,
  });
}
