import type { BufferGeometry } from "./buffer-geometry.js";
// WebGL2 bufferData usage tokens, grouped by frequency (draw, read, copy).
const usageHints = [
  0x88e0, 0x88e1, 0x88e2, 0x88e4, 0x88e5, 0x88e6, 0x88e8, 0x88e9, 0x88ea,
] as const;

/** WebGL2 bufferData allocation hint. Read and copy hints do not initiate transfers. */
export type WebglBufferUsage = (typeof usageHints)[number];

/** Reject unknown values before they reach WebGL, including untrusted JSON. */
export function checkedUsage(value: unknown): WebglBufferUsage | undefined {
  if (value === undefined) return;
  if (!usageHints.includes(value as WebglBufferUsage))
    throw new RangeError("Invalid WebGL2 buffer usage.");
  return value as WebglBufferUsage;
}

const streams = [
  "positions",
  "normals",
  "uvs",
  "tangents",
  "colors",
  "joints",
  "weights",
  "indices",
] as const;
/** Allocation hints for WebGL2 base vertex streams and indices. */
export type WebglGeometryUsage = Partial<
  Record<(typeof streams)[number], WebglBufferUsage>
>;

/** Set immutable WebGL2 allocation hints once, before first upload. UV sets share one buffer. */
export function setWebglGeometryUsage<T extends BufferGeometry>(
  geometry: T,
  usage: WebglGeometryUsage,
): T {
  if (!usage || typeof usage !== "object" || Array.isArray(usage))
    throw new TypeError("Expected a WebGL2 usage map.");
  const hints = { ...usage };
  for (const [key, hint] of Object.entries(hints)) {
    if (!(streams as readonly string[]).includes(key))
      throw new RangeError("Unknown WebGL2 geometry stream: " + key);
    checkedUsage(hint);
  }
  Object.defineProperty(geometry, "webglUsage", {
    value: Object.freeze(hints),
  });
  return geometry;
}
