import {
  advance,
  arcPoint,
  newCursor,
  type Path,
  type PathArcCommand,
} from "./path.js";
import { requirePositive } from "./primitive-support.js";

/** Ellipse center offsets are measured from the current path point. Radii are positive and angles are in radians. */
export interface RelativePathEllipseOptions {
  readonly x?: number;
  readonly y?: number;
  readonly radiusX?: number;
  readonly radiusY?: number;
  readonly rotation?: number;
  readonly startAngle?: number;
  readonly endAngle?: number;
  readonly clockwise?: boolean;
}

/** Appends a relative ellipse or circular arc with r187 angular wrapping. A preceding drawn curve connects to its first point. */
export function appendRelativePathEllipse(
  path: Path,
  options: RelativePathEllipseOptions = {},
): Path {
  const cursor = newCursor();
  let drawn = false;
  for (const command of path.commands) {
    advance(command, cursor);
    if (command.kind !== "move" && command.kind !== "close") drawn = true;
  }
  const turn = 2 * Math.PI;
  const centerX = cursor.x + (options.x ?? 0),
    centerY = cursor.y + (options.y ?? 0);
  const radiusX = requirePositive("radiusX", options.radiusX ?? 1);
  const radiusY = requirePositive("radiusY", options.radiusY ?? radiusX);
  const rotation = options.rotation ?? 0,
    startAngle = options.startAngle ?? 0;
  const difference = (options.endAngle ?? turn) - startAngle;
  if (
    ![centerX, centerY, rotation, startAngle, difference].every(Number.isFinite)
  )
    throw new RangeError(
      "Relative ellipse coordinates and angles must be finite.",
    );
  let sweep = difference % turn;
  if (sweep < 0) sweep += turn;
  if (Math.abs(difference) < Number.EPSILON) sweep = 0;
  else {
    if (sweep < Number.EPSILON) sweep = turn;
    if (options.clockwise) sweep = sweep === turn ? -turn : sweep - turn;
  }
  if (!drawn && !path.isEmpty) {
    const arc: PathArcCommand = {
      kind: "arc",
      centerX,
      centerY,
      radiusX,
      radiusY,
      rotation,
      startAngle,
      deltaAngle: sweep,
    };
    const start = arcPoint(arc, startAngle);
    path.moveTo(start.x, start.y);
  }
  return path.ellipse(
    centerX,
    centerY,
    radiusX,
    radiusY,
    rotation,
    startAngle,
    startAngle + sweep,
    sweep < 0,
  );
}
