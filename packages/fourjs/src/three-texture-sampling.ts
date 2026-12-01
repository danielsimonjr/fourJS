/** Address modes in ascending Three wrapping-constant order, starting at 1000. */
export const wraps = ["repeat", "clamp-to-edge", "mirrored-repeat"] as const;
/** Texel filters in ascending Three filter-constant order, starting at 1003. */
export const filters = [
  "nearest",
  "nearest-mipmap-nearest",
  "nearest-mipmap-linear",
  "linear",
  "linear-mipmap-nearest",
  "linear-mipmap-linear",
] as const;
