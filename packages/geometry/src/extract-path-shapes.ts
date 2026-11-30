import { doubleSignedArea } from "./contour-area.js";
import { groupPathRings, type Path, type PathFillRings } from "./path.js";
import { samplePathContours } from "./path-points.js";
import type { Point2D } from "./tessellation.js";

/** Resolves native fill contours at the r187 classification resolution and samples each retained curve at fixed parameter intervals. */
export function extractPathShapes(path: Path, divisions = 12): PathFillRings[] {
  const sampled = samplePathContours(path, divisions);
  const reference = divisions === 12 ? sampled : samplePathContours(path, 12);
  const entries = reference
    .map((points, index) => ({
      points,
      index,
      area: Math.abs(doubleSignedArea(points)),
    }))
    .sort((a, b) => b.area - a.area);
  const groups = groupPathRings(entries, path.fillRule);
  if (divisions === 12) return groups;
  const output = new Map<readonly Point2D[], Point2D[]>();
  for (const { points, index } of entries) {
    const ring = sampled[index];
    const last = ring[ring.length - 1];
    if (ring.length > 1 && ring[0].x === last.x && ring[0].y === last.y)
      ring.pop();
    output.set(points, ring);
  }
  return groups.map(({ outline, holes }) => ({
    outline: output.get(outline)!,
    holes: holes.map((h) => output.get(h)!),
  }));
}
