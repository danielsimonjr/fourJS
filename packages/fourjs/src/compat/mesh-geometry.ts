import type { BufferGeometry } from "./geometry.js";

/** Validate current mesh edits before borrowing the authored draw or export streams. */
export function drawGeometry(geometry: BufferGeometry) {
  const source = geometry.native;
  if (source.mode === "points" && geometry.authoredMode !== "points")
    throw new RangeError(
      "Mesh needs complete triangles. Use Points for point data.",
    );
  return source;
}
