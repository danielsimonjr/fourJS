import { FourError } from "@fourjs/core";
import type { Curve, Point3d, RhinoModule } from "rhino3dm";

/** Converts OpenNURBS model curves into indexed line segments in file coordinates. */
export function visitRhinoCurveSegments(
  codec: RhinoModule,
  curve: Curve,
  visit: (positions: Float32Array, indices: Uint32Array) => void,
  reserve: (bytes: number) => void,
  release: (handle: object) => void,
): void {
  function append(count: number, point: (n: number) => Point3d) {
    if (count < 2) return;
    reserve(count * 12 + (count - 1) * 8);
    const positions = new Float32Array(count * 3);
    const indices = new Uint32Array((count - 1) * 2);
    for (let n = 0; n < count; n++) {
      const { X, Y, Z } = point(n);
      if (!Number.isFinite(X) || !Number.isFinite(Y) || !Number.isFinite(Z))
        throw new FourError(
          "UNTRUSTED_INPUT_REJECTED",
          "Invalid 3DM curve point.",
        );
      positions[n * 3] = X;
      positions[n * 3 + 1] = Y;
      positions[n * 3 + 2] = Z;
      if (n > 0) {
        indices[(n - 1) * 2] = n - 1;
        indices[(n - 1) * 2 + 1] = n;
      }
    }
    visit(positions, indices);
  }
  function sample(c: Curve) {
    if (c instanceof codec.LineCurve) {
      append(2, (n) => (n ? c.pointAtEnd : c.pointAtStart));
    } else if (c instanceof codec.PolylineCurve) {
      append(c.pointCount, (n) => c.point(n));
    } else if (c instanceof codec.NurbsCurve && c.degree === 1) {
      const [success, polyline] = c.tryGetPolyline();
      if (polyline) {
        try {
          if (success) append(polyline.count, (n) => polyline.get(n));
        } finally {
          release(polyline);
        }
      }
    } else {
      const { T0: start, T1: end } = c.domain;
      const count =
        c instanceof codec.ArcCurve
          ? Math.max(2, Math.floor(c.angleDegrees / 5))
          : 100;
      append(count, (n) =>
        c.pointAt(
          n === count - 1 ? end : start + (n / (count - 1)) * (end - start),
        ),
      );
    }
  }
  const stack = [{ curve, nextSegment: 0 }];
  try {
    while (stack.length) {
      const frame = stack[stack.length - 1];
      if (frame.curve instanceof codec.PolyCurve) {
        if (frame.nextSegment < frame.curve.segmentCount) {
          stack.push({
            curve: frame.curve.segmentCurve(frame.nextSegment++),
            nextSegment: 0,
          });
          continue;
        }
      } else sample(frame.curve);
      stack.pop();
      if (frame.curve !== curve) release(frame.curve);
    }
  } finally {
    for (let i = stack.length - 1; i > 0; i--) release(stack[i].curve);
  }
}
