import type {
  NodeMaterialBuilder,
  ShaderExpression,
} from "./node-material-builder.js";
import {
  writeTextureUvTransform,
  type TextureUvTransform,
} from "./texture-uv-transform.js";

/** Selects a native UV stream and applies its authored affine texture transform. */
export function graphTextureUv(
  builder: NodeMaterialBuilder,
  transform?: TextureUvTransform,
): ShaderExpression {
  const uv =
    transform?.texCoord === 1 ? builder.attribute("uv1") : builder.uv();
  if (!transform) return uv;
  const r = new Float32Array(8);
  writeTextureUvTransform(r, "map", transform);
  return builder
    .constant([r[0] + 1, r[4], 0, r[1], r[5] + 1, 0, r[2], r[6], 1])
    .multiply(builder.vec3(uv, 1))
    .swizzle("xy");
}
