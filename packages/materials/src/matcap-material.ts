import type { MaterialOptions } from "./material.js";
import { NodeMaterialBuilder } from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";
import type { MaterialTexture } from "./texture.js";

/** Capture texture, optional UV-mapped albedo, and shared render state. */
export interface MatcapMaterialOptions extends MaterialOptions {
  matcap: MaterialTexture;
  color?: readonly [number, number, number, number];
  map?: MaterialTexture;
}

/**
 * Shades a mesh with the view-relative color of a photographed or painted sphere.
 * The capture needs normals and no UV stream. Use an sRGB texture for a painted
 * image, or a linear texture for authored linear radiance. Capture alpha is ignored.
 */
export function createMatcapMaterial(
  options: MatcapMaterialOptions,
): NodeMaterial {
  const { matcap, color = [1, 1, 1, 1], map, ...state } = options;
  const builder = new NodeMaterialBuilder();
  const capture = builder.sampler("matcap", builder.matcapUv());
  const tint = builder.uniform("tint", "vec4");
  const surface = map ? tint.multiply(builder.sampler("map")) : tint;
  builder.output.color = builder.vec4(
    capture.swizzle("xyz").multiply(surface.swizzle("xyz")),
    surface.swizzle("w"),
  );
  return builder.build({
    ...state,
    uniforms: { tint: color },
    textures: map ? { matcap, map } : { matcap },
  });
}
