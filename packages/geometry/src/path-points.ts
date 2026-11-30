import { advance, arcPoint, newCursor, type Path } from "./path.js";
import type { Point2D } from "./tessellation.js";

function requirePathDivisions(divisions: number): void {
  if (!Number.isSafeInteger(divisions) || divisions < 1 || divisions > 65536)
    throw new RangeError(
      "Path divisions must be an integer from 1 through 65536.",
    );
}

/** Samples the entire path at equal arc-length intervals, including both endpoints. Closing edges contribute length and moves between subpaths do not. */
export function sampleSpacedPathPoints(
  path: Path,
  divisions = 40,
  options: { readonly tolerance?: number; readonly autoClose?: boolean } = {},
): Point2D[] {
  requirePathDivisions(divisions);
  const points = Array.from({ length: divisions + 1 }, (_, i) =>
    path.pointAt(i / divisions, options.tolerance),
  );
  if (options.autoClose) points.push(points[0]);
  return points;
}

/** Samples each native subpath at fixed parameter intervals. Lines contribute
 * endpoints, Béziers use the given subdivision count and ellipses use twice
 * that count. Closed contours repeat their start point. */
export function samplePathContours(path: Path, divisions = 12): Point2D[][] {
  requirePathDivisions(divisions);
  const contours: Point2D[][] = [];
  const cursor = newCursor();
  let points: Point2D[] = [];
  function add(point: Point2D): void {
    const last = points.at(-1);
    if (!last || last.x !== point.x || last.y !== point.y) points.push(point);
  }
  for (const c of path.commands) {
    if (c.kind === "move") {
      points = [];
    } else {
      if (points.length === 0) {
        contours.push(points);
        add({ x: cursor.x, y: cursor.y });
      }
      if (c.kind === "arc") {
        for (let i = 0; i <= divisions * 2; i++)
          add(arcPoint(c, c.startAngle + c.deltaAngle * (i / (2 * divisions))));
      } else if (c.kind === "line") {
        add({ x: c.x, y: c.y });
      } else if (c.kind === "close") {
        add({ x: cursor.startX, y: cursor.startY });
        points = [];
      } else {
        for (let i = 1; i <= divisions; i++) {
          const t = i / divisions,
            s = 1 - t;
          const x =
            c.kind === "quadratic"
              ? s * s * cursor.x + 2 * s * t * c.controlX + t * t * c.x
              : s * s * s * cursor.x +
                3 * s * s * t * c.control1X +
                3 * s * t * t * c.control2X +
                t * t * t * c.x;
          const y =
            c.kind === "quadratic"
              ? s * s * cursor.y + 2 * s * t * c.controlY + t * t * c.y
              : s * s * s * cursor.y +
                3 * s * s * t * c.control1Y +
                3 * s * t * t * c.control2Y +
                t * t * t * c.y;
          add({ x, y });
        }
      }
    }
    advance(c, cursor);
  }
  return contours;
}
