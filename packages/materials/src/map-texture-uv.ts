import type { Matrix3, Vector2 } from "@fourjs/math";
import type { MaterialTexture, MaterialTextureWrap } from "./texture.js";

function wrapCoordinate(value: number, mode: MaterialTextureWrap): number {
  if (value >= 0 && value <= 1) return value;
  if (mode === "clamp-to-edge") return Math.min(1, Math.max(0, value));
  const tile = Math.floor(value);
  const fraction = value - tile;
  return mode === "mirrored-repeat" && tile % 2 !== 0 ? 1 - fraction : fraction;
}

/** Maps a picked UV into a texture's unit square. Apply the optional UV matrix before wrapping and flip V last when addressing a top-first image. */
export function mapTextureUv(
  texture: Pick<MaterialTexture, "wrap" | "wrapS" | "wrapT">,
  uv: Readonly<{ x: number; y: number }>,
  out: Vector2,
  matrix?: Matrix3,
  flipY = false,
): Vector2 {
  out.set(uv.x, uv.y);
  if (matrix) out.applyMatrix3(matrix);
  const wrap = texture.wrap ?? "clamp-to-edge";
  const u = wrapCoordinate(out.x, texture.wrapS ?? wrap);
  const v = wrapCoordinate(out.y, texture.wrapT ?? wrap);
  return out.set(u, flipY ? 1 - v : v);
}
