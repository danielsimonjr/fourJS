import {
  arcPoint,
  doubleSignedArea,
  groupPathRings,
  splitSubpaths,
  type Path,
  type PathFillRings,
} from "./path.js";
import type { Point2D } from "./tessellation.js";

type Subpath = ReturnType<typeof splitSubpaths>[number];

function sample(subpath: Subpath, divisions: number): Point2D[] {
  let x = subpath.startX,
    y = subpath.startY;
  const points: Point2D[] = [{ x, y }];
  function emit(p: Point2D) {
    if (p.x !== x || p.y !== y) points.push(p);
    x = p.x;
    y = p.y;
  }
  for (const command of subpath.segments) {
    if (command.kind === "line") {
      emit({ x: command.x, y: command.y });
    } else if (command.kind === "arc") {
      for (let i = 0; i <= 2 * divisions; i++)
        emit(
          arcPoint(
            command,
            command.startAngle + command.deltaAngle * (i / (2 * divisions)),
          ),
        );
    } else {
      const fromX = x,
        fromY = y;
      for (let i = 1; i <= divisions; i++) {
        const t = i / divisions,
          s = 1 - t;
        if (command.kind === "quadratic") {
          emit({
            x: s * s * fromX + 2 * s * t * command.controlX + t * t * command.x,
            y: s * s * fromY + 2 * s * t * command.controlY + t * t * command.y,
          });
        } else {
          emit({
            x:
              s * s * s * fromX +
              3 * s * s * t * command.control1X +
              3 * s * t * t * command.control2X +
              t * t * t * command.x,
            y:
              s * s * s * fromY +
              3 * s * s * t * command.control1Y +
              3 * s * t * t * command.control2Y +
              t * t * t * command.y,
          });
        }
      }
    }
  }
  if (points.length > 1 && x === subpath.startX && y === subpath.startY)
    points.pop();
  return points;
}

/** Resolves native fill contours at the r187 classification resolution and samples each retained curve at fixed parameter intervals. */
export function extractPathShapes(path: Path, divisions = 12): PathFillRings[] {
  if (!Number.isSafeInteger(divisions) || divisions < 1 || divisions > 65536)
    throw new RangeError(
      "Curve divisions must be an integer from 1 through 65536.",
    );
  const entries = splitSubpaths(path.commands)
    .map((subpath) => {
      const points = sample(subpath, 12);
      return { subpath, points, area: Math.abs(doubleSignedArea(points)) };
    })
    .sort((a, b) => b.area - a.area);
  const groups = groupPathRings(entries, path.fillRule);
  if (divisions === 12) return groups;
  const sources = new Map<readonly Point2D[], Subpath>(
    entries.map((e) => [e.points, e.subpath]),
  );
  const extract = (points: readonly Point2D[]) =>
    sample(sources.get(points)!, divisions);
  return groups.map(({ outline, holes }) => ({
    outline: extract(outline),
    holes: holes.map(extract),
  }));
}
