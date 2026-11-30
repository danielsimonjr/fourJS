import { advance, newCursor, type Path } from "./path.js";
import type { Point2D } from "./tessellation.js";

/**
 * Appends a uniform Catmull–Rom spline through the supplied knots, starting at
 * the path's current point (or the origin for an empty path). Its exact cubic
 * Bézier representation participates in native filling, editing and SVG export.
 */
export function appendPathSpline(path: Path, points: readonly Point2D[]): Path {
  if (points.length === 0)
    throw new RangeError("A path spline requires at least one knot.");
  for (const { x, y } of points)
    if (!Number.isFinite(x) || !Number.isFinite(y))
      throw new RangeError("Spline knots must be finite.");
  const start = newCursor();
  for (const command of path.commands) advance(command, start);
  if (path.isEmpty) path.moveTo(0, 0);
  const knots = [start, ...points];
  for (let i = 1; i < knots.length; i++) {
    const a = knots[Math.max(0, i - 2)];
    const b = knots[i - 1];
    const c = knots[i];
    const d = knots[Math.min(knots.length - 1, i + 1)];
    path.cubicCurveTo(
      b.x + (c.x - a.x) / 6,
      b.y + (c.y - a.y) / 6,
      c.x - (d.x - b.x) / 6,
      c.y - (d.y - b.y) / 6,
      c.x,
      c.y,
    );
  }
  return path;
}
