import type { RenderTarget } from "./render-target.js";
import type { Texture } from "./texture.js";

/** Integer texel bounds in the selected mip. Z addresses a layer or a volume slice. */
export interface TextureRegionCopy {
  readonly sourceMip?: number;
  readonly destinationMip?: number;
  readonly sourceOrigin?: readonly [number, number, number];
  readonly destinationOrigin?: readonly [number, number, number];
  readonly extent?: readonly [number, number, number];
}
function dimensions(texture: Texture, mip: number): [number, number, number] {
  const volume = texture.dimension === "3d",
    n = Math.max(texture.width, texture.height, volume ? texture.depth : 1);
  if (
    !Number.isSafeInteger(mip) ||
    mip < 0 ||
    mip > (texture.mipmaps ? Math.floor(Math.log2(n)) : 0)
  )
    throw new RangeError("Texture copy mip is outside the allocation.");
  const shrink = (size: number) => Math.max(1, Math.floor(size / 2 ** mip));
  return [
    shrink(texture.width),
    shrink(texture.height),
    volume ? shrink(texture.depth) : texture.depth,
  ];
}
/** Checks matching linear RGBA storage and validates all spans against the two independently selected mip levels. */
export function resolveTextureRegionCopy(
  source: Texture,
  destination: Texture | RenderTarget,
  region: TextureRegionCopy = {},
) {
  const target = "colorTexture" in destination;
  const dimension = target ? "2d" : destination.dimension;
  const format =
    target && destination.format === "rgba8"
      ? "rgba8unorm"
      : destination.format;
  if (target && destination.samples !== 1)
    throw new RangeError(
      "Texture copies require a single-sample destination render target.",
    );
  if (
    source.disposed ||
    destination.disposed ||
    (!target && (source.dimension === "3d") !== (dimension === "3d")) ||
    !["2d", "array", "3d"].includes(dimension) ||
    !["2d", "array", "3d"].includes(source.dimension) ||
    source.format !== format ||
    source.colorSpace !== "linear" ||
    destination.colorSpace !== "linear" ||
    !["rgba8unorm", "rgba16float"].includes(source.format)
  )
    throw new RangeError(
      "Texture copies require live, matching linear RGBA 2D, array or volume textures.",
    );
  const {
    sourceMip = 0,
    destinationMip = 0,
    sourceOrigin = [0, 0, 0],
    destinationOrigin = [0, 0, 0],
  } = region;
  if (source === destination && sourceMip === destinationMip)
    throw new RangeError("Cannot copy within the same texture mip.");
  if (target && destinationMip !== 0)
    throw new RangeError("A render target has only destination mip zero.");
  const src = dimensions(source, sourceMip),
    dst = target
      ? [destination.width, destination.height, 1]
      : dimensions(destination, destinationMip);
  const extent =
    region.extent ??
    (src.map((n, i) => (target && i === 2 ? 1 : n - sourceOrigin[i])) as [
      number,
      number,
      number,
    ]);
  for (let axis = 0; axis < 3; axis++) {
    const a = sourceOrigin[axis],
      b = destinationOrigin[axis],
      n = extent[axis];
    if (
      ![a, b, n].every(Number.isSafeInteger) ||
      a < 0 ||
      b < 0 ||
      n < 1 ||
      n > src[axis] - a ||
      n > dst[axis] - b
    )
      throw new RangeError("Texture copy region is outside the selected mip.");
  }
  return { sourceMip, destinationMip, sourceOrigin, destinationOrigin, extent };
}
