import { cubicBezier, quadraticBezier } from "@fourjs/math";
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
          const t = i / divisions;
          const x =
            c.kind === "quadratic"
              ? quadraticBezier(t, cursor.x, c.controlX, c.x)
              : cubicBezier(t, cursor.x, c.control1X, c.control2X, c.x);
          const y =
            c.kind === "quadratic"
              ? quadraticBezier(t, cursor.y, c.controlY, c.y)
              : cubicBezier(t, cursor.y, c.control1Y, c.control2Y, c.y);
          add({ x, y });
        }
      }
    }
    advance(c, cursor);
  }
  return contours;
}
