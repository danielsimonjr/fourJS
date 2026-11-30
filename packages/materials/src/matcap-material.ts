import type { TextureUvTransform } from "./texture-uv-transform.js";
import type { MaterialOptions } from "./material.js";
import { NodeMaterialBuilder } from "./node-material-builder.js";
import type { NodeMaterial } from "./node-material.js";
import type { MaterialTexture } from "./texture.js";

/** Capture texture, optional UV-mapped albedo, and shared render state. */
export interface MatcapMaterialOptions extends MaterialOptions {
  /** Optional capture image. An absent capture uses the r187 grey gradient. */
  matcap?: MaterialTexture;
  /** Authored albedo UV channel and affine transform. */
  mapTransform?: TextureUvTransform;
  /** Multiply surface tint by the mesh color stream. */
  vertexColors?: boolean;
  color?: readonly [number, number, number, number];
  map?: MaterialTexture;
}

/**
 * Shades a mesh with the view-relative color of a photographed or painted sphere.
 * The capture needs normals and no UV stream. Use an sRGB texture for a painted
 * image, or a linear texture for authored linear radiance. Capture alpha is ignored.
 */
export function createMatcapMaterial(
  options: MatcapMaterialOptions = {},
): NodeMaterial {
  const {
    matcap,
    color = [1, 1, 1, 1],
    map,
    mapTransform,
    vertexColors,
    ...state
  } = options;
  const builder = new NodeMaterialBuilder();
  const normal = builder.attribute("normal");
  const oriented =
    state.side === "back"
      ? normal.negate()
      : state.side === "double"
        ? normal.multiply(builder.faceDirection())
        : normal;
  const uv = builder.matcapUv(builder.attribute("position"), oriented);
  const capture = matcap
    ? builder.sampler("matcap", uv).swizzle("xyz")
    : uv.swizzle("y").multiply(0.6).add(0.2);
  const tint = builder.uniform("tint", "vec4");
  let surface = vertexColors ? tint.multiply(builder.attribute("color")) : tint;
  if (map) {
    let uv =
      mapTransform?.texCoord === 1 ? builder.attribute("uv1") : builder.uv();
    if (mapTransform?.matrix)
      uv = builder
        .constant(Array.from(mapTransform.matrix.elements))
        .multiply(builder.vec3(uv, 1))
        .swizzle("xy");
    surface = surface.multiply(builder.sampler("map", uv));
  }
  builder.output.color = builder.vec4(
    surface.swizzle("xyz").multiply(capture),
    surface.swizzle("w"),
  );
  return builder.build({
    ...state,
    uniforms: { tint: color },
    textures: { ...(matcap && { matcap }), ...(map && { map }) },
  });
}
