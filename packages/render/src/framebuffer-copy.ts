import type { Rectangle2 } from "@fourjs/math";
import type { Texture } from "./texture.js";
import type { RenderTarget } from "./render-target.js";
/** Pixel rectangle in the source framebuffer and a mip level of the destination. */
export interface FramebufferCopyRegion {
  readonly region?: Rectangle2;
  readonly mipLevel?: number;
}
/** Validate target compatibility and determine the exact texel rectangle to transfer. */
export function resolveFramebufferCopy(
  destination: Texture,
  options: FramebufferCopyRegion,
  source?: RenderTarget | null,
) {
  const { region, mipLevel = 0 } = options;
  if (
    destination.disposed ||
    destination.dimension !== "2d" ||
    destination.colorSpace !== "linear" ||
    !["rgba8unorm", "rgba16float"].includes(destination.format)
  )
    throw new RangeError(
      "Framebuffer copies require a live linear RGBA 2D destination.",
    );
  if (
    !Number.isSafeInteger(mipLevel) ||
    mipLevel < 0 ||
    mipLevel >
      (destination.mipmaps
        ? Math.floor(Math.log2(Math.max(destination.width, destination.height)))
        : 0)
  )
    throw new RangeError("Destination mip is outside the texture allocation.");
  const mipWidth = Math.max(1, Math.floor(destination.width / 2 ** mipLevel)),
    mipHeight = Math.max(1, Math.floor(destination.height / 2 ** mipLevel));
  const { x = 0, y = 0, width = mipWidth, height = mipHeight } = region ?? {};
  if (
    ![x, y, width, height].every(Number.isSafeInteger) ||
    x < 0 ||
    y < 0 ||
    width < 1 ||
    height < 1 ||
    width > mipWidth ||
    height > mipHeight
  )
    throw new RangeError("Invalid framebuffer copy rectangle.");
  if (
    source &&
    (source.disposed ||
      (source.format === "rgba16float") !==
        (destination.format === "rgba16float"))
  )
    throw new RangeError(
      "Framebuffer copy requires a live source with matching component type.",
    );
  if (source && (x + width > source.width || y + height > source.height))
    throw new RangeError("Copy rectangle exceeds the source framebuffer.");
  return { x, y, width, height, mipLevel };
}
