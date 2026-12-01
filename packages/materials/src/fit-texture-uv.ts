import type { TextureUvTransform } from "./texture-uv-transform.js";

/** Maps image UVs to a surface, centering the crop or fitting the full image. An image awaiting dimensions uses a square placeholder. Coordinates outside the image use the texture's wrap mode. */
export function fitTextureUv(
  image: { readonly width: number; readonly height: number } | null | undefined,
  surfaceAspect: number,
  mode: "contain" | "cover" | "fill",
): TextureUvTransform {
  const { width, height } = image ?? { width: 1, height: 1 };
  const imageAspect = width / height;
  const ratio = imageAspect / surfaceAspect;
  if (
    ![width, height, surfaceAspect, ratio, 1 / ratio].every(
      (value) => Number.isFinite(value) && value > 0,
    )
  )
    throw new RangeError(
      "Texture and surface aspect ratios require finite positive dimensions.",
    );
  let u = 1,
    v = 1;
  switch (mode) {
    case "contain":
      u = Math.max(1, 1 / ratio);
      v = Math.max(1, ratio);
      break;
    case "cover":
      u = Math.min(1, 1 / ratio);
      v = Math.min(1, ratio);
      break;
    case "fill":
      break;
    default:
      throw new RangeError("Unknown texture fit mode.");
  }
  return { repeat: [u, v], offset: [(1 - u) / 2, (1 - v) / 2] };
}
