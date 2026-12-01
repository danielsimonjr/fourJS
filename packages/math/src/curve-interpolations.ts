/** Evaluates a scalar quadratic Bézier, including extrapolation beyond its two endpoints. */
export function quadraticBezier(
  t: number,
  start: number,
  control: number,
  end: number,
): number {
  const s = 1 - t;
  return s * s * start + 2 * s * t * control + t * t * end;
}

/** Evaluates a scalar cubic Bézier with two control values and an unclamped parameter. */
export function cubicBezier(
  t: number,
  start: number,
  firstControl: number,
  secondControl: number,
  end: number,
): number {
  const s = 1 - t;
  return (
    s * s * s * start +
    3 * s * s * t * firstControl +
    3 * s * t * t * secondControl +
    t * t * t * end
  );
}

/** Evaluates the uniform Catmull–Rom span between start and end, using their adjacent knots for the tangents. */
export function catmullRom(
  t: number,
  before: number,
  start: number,
  end: number,
  after: number,
): number {
  const startTangent = (end - before) / 2,
    endTangent = (after - start) / 2;
  const difference = end - start;
  return (
    start +
    t *
      (startTangent +
        t *
          (3 * difference -
            2 * startTangent -
            endTangent +
            t * (startTangent + endTangent - 2 * difference)))
  );
}
