import { advance, arcPoint, newCursor, type Path } from "./path.js";

function curveHeader(type: string) {
  return {
    metadata: { version: 4.7, type: "Curve", generator: "Curve.toJSON" },
    arcLengthDivisions: 200,
    type,
  };
}

/** Writes an editable r187 Path JSON record, including curve control points, elliptical arcs and the native current point. */
export function serializeThreePath(path: Path) {
  const curves: (ReturnType<typeof curveHeader> & Record<string, unknown>)[] =
    [];
  const cursor = newCursor();
  const line = (x: number, y: number) =>
    curves.push({
      ...curveHeader("LineCurve"),
      v1: [cursor.x, cursor.y],
      v2: [x, y],
    });
  for (const command of path.commands) {
    switch (command.kind) {
      case "line":
        line(command.x, command.y);
        break;
      case "close":
        if (cursor.x !== cursor.startX || cursor.y !== cursor.startY)
          line(cursor.startX, cursor.startY);
        break;
      case "quadratic":
        curves.push({
          ...curveHeader("QuadraticBezierCurve"),
          v0: [cursor.x, cursor.y],
          v1: [command.controlX, command.controlY],
          v2: [command.x, command.y],
        });
        break;
      case "cubic":
        curves.push({
          ...curveHeader("CubicBezierCurve"),
          v0: [cursor.x, cursor.y],
          v1: [command.control1X, command.control1Y],
          v2: [command.control2X, command.control2Y],
          v3: [command.x, command.y],
        });
        break;
      case "arc": {
        const start = arcPoint(command, command.startAngle);
        if (start.x !== cursor.x || start.y !== cursor.y)
          line(start.x, start.y);
        curves.push({
          ...curveHeader("EllipseCurve"),
          aX: command.centerX,
          aY: command.centerY,
          xRadius: command.radiusX,
          yRadius: command.radiusY,
          aStartAngle: command.startAngle,
          aEndAngle: command.startAngle + command.deltaAngle,
          aClockwise: command.deltaAngle < 0,
          aRotation: command.rotation,
        });
        break;
      }
    }
    advance(command, cursor);
  }
  const currentPoint: [number, number] = [cursor.x, cursor.y];
  return { ...curveHeader("Path"), autoClose: false, curves, currentPoint };
}

/** Writes one native outline and its explicit hole paths as an r187 Shape record, retaining the caller's asset UUID. */
export function serializeThreeShape(
  uuid: string,
  outline: Path,
  holes: readonly Path[] = [],
) {
  return {
    ...serializeThreePath(outline),
    type: "Shape",
    uuid,
    holes: holes.map(serializeThreePath),
  };
}
