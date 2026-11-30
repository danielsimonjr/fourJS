import type { DebugColor, DebugDrawBuffer } from "@fourjs/diagnostics";
import { Vector3 } from "@fourjs/math";
import { resolveWorldTransform, type Node } from "@fourjs/scene";

/** Local direction at the center of a positional emitter cone. */
export type EmitterForwardAxis = "positive-z" | "negative-z";

/** Radius in world units and angular subdivisions for each part of an emitter guide. */
export interface AudioConeGuideOptions {
  /** Axis supplied when the emitter is attached to the spatial audio plugin. */
  readonly forwardAxis?: EmitterForwardAxis;
  readonly range?: number;
  readonly innerSegments?: number;
  readonly outerSegments?: number;
  readonly innerColor?: DebugColor;
  readonly outerColor?: DebugColor;
}

/** Draws the audible inner cone and outer transition in the emitter's horizontal plane.
 * Pass the live Web Audio panner so edits to its full cone angles (degrees) appear on the next collection.
 */
export function collectAudioConeGuide(
  buffer: DebugDrawBuffer,
  emitter: Node,
  panner: { readonly coneInnerAngle: number; readonly coneOuterAngle: number },
  options: AudioConeGuideOptions = {},
): number {
  const range = options.range ?? 1;
  const innerSteps = options.innerSegments ?? 16,
    outerSteps = options.outerSegments ?? 2;
  if (!Number.isFinite(range) || range <= 0)
    throw new RangeError("Audio cone range must be positive and finite.");
  if (
    ![innerSteps, outerSteps].every(
      (n) => Number.isSafeInteger(n) && n >= 1 && n <= 4096,
    )
  )
    throw new RangeError(
      "Audio cone subdivisions must be integers between 1 and 4096.",
    );
  if (
    ![panner.coneInnerAngle, panner.coneOuterAngle].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 360,
    )
  )
    throw new RangeError(
      "Audio cone angles must be between 0 and 360 degrees.",
    );
  const inner = (panner.coneInnerAngle * Math.PI) / 360,
    outer = (panner.coneOuterAngle * Math.PI) / 360;
  const world = resolveWorldTransform(emitter);
  const origin = new Vector3().setFromMatrixPosition(world);
  const forward = emitter.getWorldDirection(new Vector3());
  if (forward.lengthSq() === 0) forward.set(0, 0, -1);
  if (options.forwardAxis === "positive-z") forward.negate();
  const right = new Vector3().setFromMatrixColumn(world, 0);
  right.addScaledVector(forward, -right.dot(forward));
  if (right.lengthSq() === 0) {
    const axis =
      Math.abs(forward.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    right.crossVectors(forward, axis);
  }
  right.normalize();
  const a = new Vector3(),
    b = new Vector3();
  const point = (out: Vector3, angle: number) =>
    out
      .copy(origin)
      .addScaledVector(forward, range * Math.cos(angle))
      .addScaledVector(right, range * Math.sin(angle));
  const before = buffer.lineCount;
  function sector(from: number, to: number, steps: number, color: DebugColor) {
    point(a, from);
    buffer.addLine(origin, a, color);
    if (from === to) return;
    for (let i = 1; i <= steps; i++) {
      point(b, from + ((to - from) * i) / steps);
      buffer.addLine(a, b, color);
      buffer.addLine(origin, b, color);
      a.copy(b);
    }
  }
  const outerColor = options.outerColor ?? [1, 1, 0, 1];
  if (outer > inner) {
    sector(-outer, -inner, outerSteps, outerColor);
    sector(inner, outer, outerSteps, outerColor);
  }
  sector(-inner, inner, innerSteps, options.innerColor ?? [0, 1, 0, 1]);
  return buffer.lineCount - before;
}
