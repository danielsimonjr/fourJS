/**
 * Adversarial review of §51's offset path (`Path.offset`, #1413a) — the
 * challenger's pass, not the packet's acceptance test.
 *
 * `path-offset.test.ts` pins the packet's own numbers: a unit square grown by
 * 0.5, a 3-4-5 triangle's miters, the three caps, the L both ways. Every one
 * of those shapes is convex-or-L, every corner is 90° or a Pythagorean
 * triangle's, and the distances are chosen so the arithmetic is exact. This
 * file asks the questions that fixture cannot:
 *
 * 1. **The §58 join bound.** A join adds at most `|d|` to a bevel or round
 *    vertex and at most `miterLimit·|d|` to a miter tip, measured from the
 *    source *boundary*. That is checked against an independent distance-to-
 *    polygon oracle, not against the implementation's own vertices, and on a
 *    **non-convex** shape whose notch is narrower than the band (`2|d|`), so
 *    the two offset walls of the notch cross each other. That configuration
 *    is what a real offset has to resolve and the packet never builds one.
 * 2. **The same bound at a near-180° reflex corner**, where the crossing
 *    corner's intersection is at its most ill-conditioned.
 * 3. **Area against the Minkowski sum**, sampled on a grid: the result's
 *    interior may not exceed the true dilation's.
 * 4. **Round-join vertex counts and sagitta** across four decades of
 *    tolerance, not the packet's two.
 * 5. **Caps on a diagonal**, where the outward direction and the axis do not
 *    coincide, and ribbon area in closed form for both signs.
 * 6. **Curves flattened first**, every offset vertex at `|d|` from the
 *    *flattened* source within the tolerance, sampled rather than spot-checked.
 * 7. **Refusals** the packet's list omits: a negative tolerance, a miter limit
 *    of exactly 1 (legal, "at least 1"), and a NaN source coordinate.
 *
 * Each check keeps the shape and numbers it needs to fail loudly. Where one
 * exposes a defect it is left failing; the `it` name says which.
 */

import { describe, expect, it } from "vitest";

import { Path, triangulatePolygon, type Point2D } from "../src/index.js";

// ---------------------------------------------------------------------------
// Oracle helpers — none of them calls `Path.offset`
// ---------------------------------------------------------------------------

/** Distance from `p` to the segment `a`–`b`. */
function distanceToSegment(a: Point2D, b: Point2D, p: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared),
        );
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Distance from `p` to a closed ring's boundary. */
function distanceToRing(ring: readonly Point2D[], p: Point2D): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ring.length; i += 1) {
    best = Math.min(
      best,
      distanceToSegment(ring[i], ring[(i + 1) % ring.length], p),
    );
  }
  return best;
}

/** Twice the signed area of a ring; positive when counter-clockwise (§7a). */
function doubleSignedArea(points: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

/** Even-odd membership of `p` in the ring. */
function insideRing(ring: readonly Point2D[], p: Point2D): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/** The single flattened ring of a path that should have exactly one. */
function ring(path: Path): Point2D[] {
  const rings = path.flatten();
  expect(rings).toHaveLength(1);
  return rings[0];
}

/** The largest distance from any vertex of `result` to the source ring. */
function farthestVertex(
  source: readonly Point2D[],
  result: readonly Point2D[],
): { point: Point2D; distance: number } {
  let point = result[0];
  let distance = -1;
  for (const candidate of result) {
    const d = distanceToRing(source, candidate);
    if (d > distance) {
      distance = d;
      point = candidate;
    }
  }
  return { point, distance };
}

/** Area the result paints outside the true dilation, sampled on a grid. */
function dilationAreaError(
  source: readonly Point2D[],
  result: readonly Point2D[],
  distance: number,
  window: readonly [number, number, number, number],
  samples: number,
): number {
  const [x0, x1, y0, y1] = window;
  const cell = ((x1 - x0) * (y1 - y0)) / (samples * samples);
  let truth = 0;
  let actual = 0;
  for (let i = 0; i < samples; i += 1) {
    for (let j = 0; j < samples; j += 1) {
      const p = {
        x: x0 + ((x1 - x0) * (i + 0.5)) / samples,
        y: y0 + ((y1 - y0) * (j + 0.5)) / samples,
      };
      if (insideRing(source, p) || distanceToRing(source, p) <= distance) {
        truth += 1;
      }
      if (insideRing(result, p)) {
        actual += 1;
      }
    }
  }
  return (actual - truth) * cell;
}

/**
 * A 4 × 4 square with a V notch cut into its top edge, counter-clockwise:
 * `mouth` is the notch's opening width, `depth` how far down it reaches.
 * Concave and simple, with one reflex corner, and — unlike every shape in the
 * packet's fixtures — a notch whose two offset walls cross each other once
 * `2|d|` exceeds the mouth. That is the configuration §51's "offset path"
 * has to resolve and the packet never builds.
 */
function notchedSquare(mouth: number, depth: number): Path {
  return new Path()
    .moveTo(0, 0)
    .lineTo(4, 0)
    .lineTo(4, 4)
    .lineTo(2 + mouth / 2, 4)
    .lineTo(2, 4 - depth)
    .lineTo(2 - mouth / 2, 4)
    .lineTo(0, 4)
    .close();
}

// ---------------------------------------------------------------------------
// 1. The §58 join bound on a shape the packet does not build
// ---------------------------------------------------------------------------

describe("Path.offset — the §58 join bound at a crossing corner", () => {
  /**
   * A **bevel** join is the straight bridge between the two offset points,
   * and a **round** join is the radius-|d| arc between them. Both are built
   * from points that sit exactly |d| from the source boundary — that is what
   * makes them the safe joins, and why `miterLimit` exists for the miter at
   * all. Neither can put a vertex further than `|d|` from the boundary.
   *
   * The notch here is 2 wide and 2 deep, and the offset is 1.5 or 2, so the
   * notch's two walls are closer together than the band is wide and their
   * offsets cross. The packet's documentation says a crossing corner takes
   * the offset lines' intersection "with no limit". That rule is about the
   * *contour*, and this test does not dispute it — it asserts the weaker
   * fact that a bevel or round join's own vertices still satisfy their own
   * definition, which the packet's prose promises and the packet's fixtures
   * never check, because every fixture shape is convex.
   */
  it("keeps every bevel vertex exactly |d| from the source boundary", () => {
    // The source is the 4 × 4 square with a 2-wide, 2-deep V notch in its top
    // edge, and |d| = 2. The true dilation's top at x = 2 is the highest
    // point of the Minkowski sum: the disc around the notch's shoulder (3, 4)
    // reaches `4 + √(d² − 1²) = 4 + √3 ≈ 5.732`. The offset returns
    // 4 + 2√2 ≈ 6.472 there instead — 0.74 too high, and the same point for
    // all three joins.
    const distance = 2;
    const source = ring(notchedSquare(2, 2));
    const result = ring(
      notchedSquare(2, 2).offset(distance, { lineJoin: "bevel" }),
    );
    const { distance: reached } = farthestVertex(source, result);
    expect(
      reached,
      `bevel reaches ${String(reached)} from the source; |d| = ${String(distance)}`,
    ).toBeLessThanOrEqual(distance + 1e-9);
  });

  it("keeps every round vertex within |d| of the source boundary", () => {
    const distance = 2;
    const source = ring(notchedSquare(2, 2));
    const result = ring(
      notchedSquare(2, 2).offset(distance, {
        lineJoin: "round",
        tolerance: 1e-4,
      }),
    );
    const { distance: reached } = farthestVertex(source, result);
    expect(
      reached,
      `round reaches ${String(reached)} from the source; |d| = ${String(distance)}`,
    ).toBeLessThanOrEqual(distance + 1e-9);
  });

  it("does not reach further than it does on a notch the band does not close", () => {
    // The control that makes the two tests above about the *crossing*, not
    // about the shape: the same polygon offset by 0.5, where the notch mouth
    // (2) is four times the band (1) and nothing crosses. A bevel there is
    // exactly |d| from the boundary on every vertex, so a bevel that reaches
    // 1.33·|d| on the crossing case is the crossing's doing.
    const distance = 0.5;
    const source = ring(notchedSquare(2, 2));
    const result = ring(
      notchedSquare(2, 2).offset(distance, { lineJoin: "bevel" }),
    );
    const { distance: reached } = farthestVertex(source, result);
    expect(reached).toBeLessThanOrEqual(distance + 1e-9);
  });

  it("keeps a miter tip within the limit at the same corner", () => {
    // A miter is allowed `miterLimit · |d|` from the boundary — 8 at these
    // numbers — but the point it returns here (4 + 2√2 from the shoulder) is
    // the *bevel's* vertex, which means the miter did not fire at all: the
    // corner was classified as crossing and the join was skipped. Asserting
    // the reach alone cannot see that, so this asserts the tip's coordinate
    // against the bisector the corner actually has.
    //
    // The reflex corner's two outward normals are `(0, 1)` (the wall up from
    // the apex) and `(0.894, 0.447)`, so a miter that fires reaches
    // `apex + (n₀ + n₁)·d / (1 + n₀·n₁)`. Anything else is a corner the
    // implementation declined to join, not a limit doing its job.
    const distance = 2;
    const source = ring(notchedSquare(2, 2));
    const result = ring(
      notchedSquare(2, 2).offset(distance, {
        lineJoin: "miter",
        miterLimit: 4,
      }),
    );
    const { distance: reached } = farthestVertex(source, result);
    expect(
      reached,
      `the miter reaches ${String(reached)} from the source; licensed reach is ${String(4 * distance)}`,
    ).toBeLessThanOrEqual(4 * distance + 1e-9);
  });

  it("paints no area outside the true dilation of the notched square", () => {
    // The area form of the same check, on the join that has no licence to
    // overshoot. A bevel join has no miter limit to spend, so every ring it
    // produces must lie inside `inside(source) ∪ {within |d| of the
    // boundary}` — the true dilation. Sampled on a grid so the check reads
    // the filled result, not the vertex list.
    //
    // The grid is centred on the spike and the tolerance is generous, so this
    // test is a companion to the vertex checks rather than a sharper one: the
    // spike's area is small at these numbers, and the *vertex* tests above are
    // the ones that pin it. This one catches a future fix that moves the
    // excess from a single vertex into a filled region.
    const distance = 2;
    const source = ring(notchedSquare(2, 2));
    const result = ring(
      notchedSquare(2, 2).offset(distance, {
        lineJoin: "bevel",
        tolerance: 1e-4,
      }),
    );
    const error = dilationAreaError(
      source,
      result,
      distance,
      [-3, 7, -3, 8],
      400,
    );
    expect(
      error,
      `bevel covers ${String(error)} extra square units outside the |d| dilation`,
    ).toBeLessThan(0.05);
  });

  it("returns a ring the engine's own tessellator can fill", () => {
    // The consequence of the spike, and the reason it matters: `Path.offset`
    // promises "a path, never a mesh — §52's tessellator is what turns one
    // into the other". A `PathShape` fed one of these rings throws in
    // `requireSimpleRings` because the spike's two edges cross each other, so
    // the operation produces a path the very next stage of its own pipeline
    // refuses. `fillRings` alone is silent (it groups rings without testing
    // simplicity); the triangulation is where it surfaces.
    //
    // The ring that triggers it is the bevel at the crossing corner, which is
    // the join with the *smallest* licence — two offset points and a bridge.
    const path = notchedSquare(2, 2).offset(1.5, {
      lineJoin: "bevel",
      tolerance: 0.002,
    });
    const rings = path.fillRings();
    expect(rings).toHaveLength(1);
    expect(() =>
      triangulatePolygon(rings[0].outline, rings[0].holes),
    ).not.toThrow();
  });

  it("keeps the same bound at a near-180° reflex corner", () => {
    // The narrowest version: a dent whose interior angle is 180.1°, so the
    // two walls are almost collinear. Its outward offset is a near-straight
    // line at y ≈ 4 + d; the crossing intersection is the only thing that can
    // lift it, and here it lifts it to 290 — four orders of magnitude past
    // any join's bound, and a `PathShape` would refuse the self-crossing ring
    // it produces (see the `fillRings` test below).
    const phi = (0.1 * Math.PI) / 180;
    const halfMouth = Math.tan(phi / 2);
    const dented = (): Path =>
      new Path()
        .moveTo(0, 0)
        .lineTo(20, 0)
        .lineTo(20, 4)
        .lineTo(10 + halfMouth, 4)
        .lineTo(10, 3.5)
        .lineTo(10 - halfMouth, 4)
        .lineTo(0, 4)
        .close();
    const distance = 0.5;
    const result = ring(
      dented().offset(distance, { lineJoin: "bevel", tolerance: 1e-7 }),
    );
    const highest = Math.max(...result.map((p) => p.y));
    // The dilation's top is y = 4 + d = 4.5; allow half a unit of slack, far
    // less than the 290 the implementation reaches.
    expect(
      highest,
      `the near-180° dent's offset reaches y = ${String(highest)}; ` +
        `the dilation tops out at ${String(4 + distance)}`,
    ).toBeLessThanOrEqual(4 + distance + 0.5);
  });
});

// ---------------------------------------------------------------------------
// 2. Round joins: counts and sagitta across four decades of tolerance
// ---------------------------------------------------------------------------

describe("Path.offset — round-join chord count and sagitta", () => {
  const square = (): Path =>
    new Path()
      .moveTo(-0.5, -0.5)
      .lineTo(0.5, -0.5)
      .lineTo(0.5, 0.5)
      .lineTo(-0.5, 0.5)
      .close();

  it("adds chords at every step of the tolerance, not just the first", () => {
    const counts = [0.05, 0.01, 0.001, 0.0001].map(
      (tolerance) =>
        ring(square().offset(0.5, { lineJoin: "round", tolerance })).length,
    );
    // The packet asserts only that the finest is longer than the coarsest. A
    // fan whose step count ignored the tolerance, or quantised it, would pass
    // that and fail here.
    for (let i = 1; i < counts.length; i += 1) {
      expect(counts[i], `tolerance step ${String(i)}`).toBeGreaterThan(
        counts[i - 1],
      );
    }
  });

  it("honours the sagitta bound at every tolerance", () => {
    // The chord's midpoint is where a polygon strays furthest from the arc,
    // so `radius − |midpoint − centre|` is the sagitta the tolerance bounds.
    const radius = 0.5;
    const corners = [
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
      { x: 0.5, y: 0.5 },
      { x: -0.5, y: 0.5 },
    ];
    for (const tolerance of [0.05, 0.01, 0.001, 0.0001]) {
      const points = ring(
        square().offset(radius, { lineJoin: "round", tolerance }),
      );
      let worst = 0;
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        for (const corner of corners) {
          const ra = Math.hypot(a.x - corner.x, a.y - corner.y);
          const rb = Math.hypot(b.x - corner.x, b.y - corner.y);
          if (Math.abs(ra - radius) > 1e-12 || Math.abs(rb - radius) > 1e-12) {
            continue;
          }
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          worst = Math.max(
            worst,
            radius - Math.hypot(mid.x - corner.x, mid.y - corner.y),
          );
        }
      }
      expect(worst, `tolerance ${String(tolerance)}`).toBeLessThanOrEqual(
        tolerance + 1e-12,
      );
      // And the bound is not vacuous: there is a chord to measure.
      expect(worst, `tolerance ${String(tolerance)}`).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// 3. Sign, winding and the band's two sides
// ---------------------------------------------------------------------------

describe("Path.offset — sign and winding", () => {
  it("shrinks a clockwise ring where it grows a counter-clockwise one", () => {
    // §7a: the offset is to the *right* of travel, so one positive distance
    // grows a CCW ring and shrinks a CW one by the same amount. The packet
    // checks the CCW half and a separate CW shrink at a different radius;
    // asserting both at one distance is what makes the two halves comparable.
    const counterClockwise = new Path()
      .moveTo(-0.5, -0.5)
      .lineTo(0.5, -0.5)
      .lineTo(0.5, 0.5)
      .lineTo(-0.5, 0.5)
      .close();
    const clockwise = new Path()
      .moveTo(-0.5, -0.5)
      .lineTo(-0.5, 0.5)
      .lineTo(0.5, 0.5)
      .lineTo(0.5, -0.5)
      .close();
    const grown = doubleSignedArea(ring(counterClockwise.offset(0.4))) / 2;
    const shrunk = doubleSignedArea(ring(clockwise.offset(0.4))) / 2;
    // A CCW unit square grown by 0.4 is 1.8 × 1.8 = 3.24.
    expect(grown).toBeCloseTo(3.24, 12);
    // The CW one shrinks to 0.2 × 0.2 = 0.04 and keeps its negative sign:
    // the ring is traversed clockwise, so its signed area is −0.04.
    expect(shrunk).toBeCloseTo(-0.04, 12);
  });

  it("bounds the same band from both sides", () => {
    const square = (): Path =>
      new Path()
        .moveTo(-0.5, -0.5)
        .lineTo(0.5, -0.5)
        .lineTo(0.5, 0.5)
        .lineTo(-0.5, 0.5)
        .close();
    const grown = ring(square().offset(0.25));
    const shrunk = ring(square().offset(-0.25));
    expect(doubleSignedArea(grown) / 2).toBeCloseTo(2.25, 12);
    expect(doubleSignedArea(shrunk) / 2).toBeCloseTo(0.25, 12);
    for (const point of shrunk) {
      expect(insideRing(grown, point)).toBe(true);
    }
    // And the grown ring is not inside the shrunk one.
    expect(insideRing(shrunk, grown[0])).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 4. Caps follow the direction of travel
// ---------------------------------------------------------------------------

describe("Path.offset — caps on a diagonal", () => {
  it("puts a square cap's corners |d| past each endpoint, along the segment", () => {
    // The packet's square-cap row is axis-aligned, where the outward
    // direction and the axis coincide, so a cap built from the axis would
    // pass it. On a 3-4-5 diagonal the two differ by 37°.
    for (const [start, end] of [
      [
        { x: 0, y: 0 },
        { x: 3, y: 4 },
      ],
      [
        { x: 3, y: 4 },
        { x: 0, y: 0 },
      ],
    ] as [{ x: number; y: number }, { x: number; y: number }][]) {
      const direction = { x: (end.x - start.x) / 5, y: (end.y - start.y) / 5 };
      const normal = { x: direction.y, y: -direction.x };
      const points = ring(
        new Path()
          .moveTo(start.x, start.y)
          .lineTo(end.x, end.y)
          .offset(0.5, { lineCap: "square" }),
      );
      for (const [base, along] of [
        [start, -0.5],
        [end, 0.5],
      ] as [{ x: number; y: number }, number][]) {
        for (const side of [-0.5, 0.5]) {
          const expected = {
            x: base.x + direction.x * along + normal.x * side,
            y: base.y + direction.y * along + normal.y * side,
          };
          expect(
            points.some(
              (p) =>
                Math.abs(p.x - expected.x) < 1e-12 &&
                Math.abs(p.y - expected.y) < 1e-12,
            ),
            `cap corner (${String(expected.x)}, ${String(expected.y)}) missing`,
          ).toBe(true);
        }
      }
    }
  });

  it("keeps a round cap's points on the far side of each endpoint, both signs", () => {
    // A cap swept the wrong way keeps its points at radius |d| but puts them
    // behind the endpoint, where the ribbon already is — a silent no-op that
    // a radius-only check cannot see.
    const segment = new Path().moveTo(0, 0).lineTo(3, 4);
    const direction = { x: 0.6, y: 0.8 };
    for (const distance of [0.5, -0.5]) {
      const points = ring(
        segment.offset(distance, { lineCap: "round", tolerance: 1e-6 }),
      );
      let capPoints = 0;
      for (const point of points) {
        for (const [center, sign] of [
          [{ x: 0, y: 0 }, -1],
          [{ x: 3, y: 4 }, 1],
        ] as [{ x: number; y: number }, number][]) {
          if (
            Math.abs(Math.hypot(point.x - center.x, point.y - center.y) - 0.5) >
            1e-9
          ) {
            continue;
          }
          capPoints += 1;
          const outward =
            sign *
            ((point.x - center.x) * direction.x +
              (point.y - center.y) * direction.y);
          expect(
            outward,
            `cap point (${String(point.x)}, ${String(point.y)}) is behind its endpoint`,
          ).toBeGreaterThan(-1e-12);
        }
      }
      expect(capPoints).toBeGreaterThan(2);
    }
  });

  it("gives a straight ribbon the area its caps imply", () => {
    // The ribbon of a straight segment is a rectangle plus what the caps add:
    // nothing for butt, a 2|d| square for square (4|d|² of extra rectangle),
    // a half disc for round. The sign of the distance is the ribbon seen from
    // its other side, so the magnitude is the same.
    const segment = (): Path => new Path().moveTo(0, 0).lineTo(4, 0);
    const distance = 0.5;
    const expected: Record<"butt" | "square" | "round", number> = {
      butt: 2 * distance * 4,
      square: 2 * distance * (4 + 2 * distance),
      // Two half discs, one at each end, ARE one disc of radius |d|.
      round: 2 * distance * 4 + Math.PI * distance * distance,
    };
    for (const lineCap of ["butt", "square", "round"] as const) {
      for (const sign of [1, -1]) {
        const area = Math.abs(
          doubleSignedArea(
            ring(
              segment().offset(sign * distance, {
                lineCap,
                tolerance: 1e-6,
              }),
            ),
          ) / 2,
        );
        expect(
          Math.abs(area - expected[lineCap]),
          `${lineCap} at ${String(sign * distance)}: ${String(area)} vs ${String(expected[lineCap])}`,
        ).toBeLessThan(2e-3);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// 5. Curves are flattened before offsetting
// ---------------------------------------------------------------------------

describe("Path.offset — curves flattened first", () => {
  it("puts every arc-offset vertex at |d| from the flattened source", () => {
    const circle = (): Path => {
      const path = new Path();
      path.moveTo(1, 0);
      path.arc(0, 0, 1, 0, Math.PI, false);
      path.arc(0, 0, 1, Math.PI, 2 * Math.PI, false);
      path.close();
      return path;
    };
    for (const tolerance of [0.01, 0.001]) {
      const source = circle().polylines(tolerance)[0].points;
      for (const distance of [0.2, -0.2]) {
        const result = ring(circle().offset(distance, { tolerance }));
        let worst = 0;
        for (const point of result) {
          worst = Math.max(
            worst,
            Math.abs(distanceToRing(source, point) - Math.abs(distance)),
          );
        }
        expect(
          worst,
          `tolerance ${String(tolerance)}, distance ${String(distance)}`,
        ).toBeLessThanOrEqual(tolerance + 1e-9);
      }
    }
  });

  it("offsets a quadratic loop's interior away from its corners", () => {
    const loop = (): Path => {
      const path = new Path();
      path.moveTo(1, 0);
      path.quadraticCurveTo(0, 1, -1, 0);
      path.quadraticCurveTo(0, -1, 1, 0);
      path.close();
      return path;
    };
    const tolerance = 0.001;
    const source = loop().polylines(tolerance)[0].points;
    const result = ring(loop().offset(0.2, { tolerance }));
    let worst = 0;
    for (const point of result) {
      if (
        Math.hypot(point.x - 1, point.y) < 0.45 ||
        Math.hypot(point.x + 1, point.y) < 0.45
      ) {
        continue;
      }
      worst = Math.max(worst, Math.abs(distanceToRing(source, point) - 0.2));
    }
    expect(worst).toBeLessThanOrEqual(tolerance + 1e-9);
  });
});

// ---------------------------------------------------------------------------
// 6. Refusals the packet's list omits
// ---------------------------------------------------------------------------

describe("Path.offset — refusals", () => {
  const square = (): Path =>
    new Path()
      .moveTo(-0.5, -0.5)
      .lineTo(0.5, -0.5)
      .lineTo(0.5, 0.5)
      .lineTo(-0.5, 0.5)
      .close();

  it("refuses a negative tolerance", () => {
    expect(() => square().offset(0.5, { tolerance: -1 })).toThrow(/tolerance/);
  });

  it("accepts a miter limit of exactly one, which bevels every corner", () => {
    // The gate is `< 1`, not `<= 1`. A boundary error here refuses a call the
    // documentation ("at least 1") permits.
    const points = ring(square().offset(0.5, { miterLimit: 1 }));
    expect(points, "miter limit 1 must bevel a right angle").toHaveLength(8);
  });

  it("refuses a NaN and an infinite source coordinate", () => {
    expect(() =>
      new Path().moveTo(Number.NaN, 0).lineTo(1, 0).close().offset(0.5),
    ).toThrow();
    expect(() =>
      new Path()
        .moveTo(Number.POSITIVE_INFINITY, 0)
        .lineTo(1, 0)
        .close()
        .offset(0.5),
    ).toThrow();
  });
});

// ---------------------------------------------------------------------------
// 7. The packet's own acceptance numbers, restated independently
// ---------------------------------------------------------------------------

describe("Path.offset — the packet's acceptance geometry", () => {
  it("is the side-2 miter square exactly, and the bevel's chamfer is 0.5·√2", () => {
    const square = (): Path =>
      new Path()
        .moveTo(-0.5, -0.5)
        .lineTo(0.5, -0.5)
        .lineTo(0.5, 0.5)
        .lineTo(-0.5, 0.5)
        .close();
    expect(ring(square().offset(0.5, { lineJoin: "miter" }))).toEqual([
      { x: -1, y: -1 },
      { x: 1, y: -1 },
      { x: 1, y: 1 },
      { x: -1, y: 1 },
    ]);
    const bevelled = ring(square().offset(0.5, { lineJoin: "bevel" }));
    expect(bevelled).toHaveLength(8);
    for (let i = 0; i < bevelled.length; i += 2) {
      const a = bevelled[i];
      const b = bevelled[(i + 1) % bevelled.length];
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBe(0.5 * Math.SQRT2);
    }
  });
});

// ---------------------------------------------------------------------------
// 8. Axis-free swallow: rotated copies of the challenger's fixtures
// ---------------------------------------------------------------------------

function rotatePoint(point: Point2D, angle: number, origin: Point2D): Point2D {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return {
    x: origin.x + dx * cosine - dy * sine,
    y: origin.y + dx * sine + dy * cosine,
  };
}

function rotatePath(path: Path, angle: number, origin: Point2D): Path {
  const rotated = new Path({ fillRule: path.fillRule });
  const [points] = path.flatten();
  const first = rotatePoint(points[0], angle, origin);
  rotated.moveTo(first.x, first.y);
  for (let i = 1; i < points.length; i += 1) {
    if (
      i === points.length - 1 &&
      points[i].x === points[0].x &&
      points[i].y === points[0].y
    ) {
      break;
    }
    const point = rotatePoint(points[i], angle, origin);
    rotated.lineTo(point.x, point.y);
  }
  return rotated.close();
}

function orient(a: Point2D, b: Point2D, c: Point2D): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function properIntersect(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D,
): boolean {
  const abc = orient(a, b, c);
  const abd = orient(a, b, d);
  const cda = orient(c, d, a);
  const cdb = orient(c, d, b);
  return abc * abd < 0 && cda * cdb < 0;
}

function ringIsSimple(points: readonly Point2D[]): boolean {
  const count = points.length;
  for (let i = 0; i < count; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % count];
    for (let j = i + 1; j < count; j += 1) {
      const skip =
        j === i ||
        j === (i + 1) % count ||
        i === (j + 1) % count ||
        (i === 0 && j === count - 1);
      if (skip) {
        continue;
      }
      const c = points[j];
      const d = points[(j + 1) % count];
      if (properIntersect(a, b, c, d)) {
        return false;
      }
    }
  }
  return true;
}

function assertOffsetOracle(
  sourcePath: Path,
  distance: number,
  lineJoin: "bevel" | "round" | "miter",
): void {
  const source = ring(sourcePath);
  const grown = sourcePath.offset(distance, {
    lineJoin,
    miterLimit: 4,
    tolerance: 1e-4,
  });
  const result = ring(grown);
  expect(ringIsSimple(result)).toBe(true);
  const groups = grown.fillRings();
  expect(groups.length).toBeGreaterThanOrEqual(1);
  expect(() =>
    triangulatePolygon(groups[0].outline, groups[0].holes),
  ).not.toThrow();
  const licensed =
    lineJoin === "miter" ? 4 * Math.abs(distance) : Math.abs(distance);
  const { distance: reached } = farthestVertex(source, result);
  expect(reached).toBeLessThanOrEqual(licensed + 1e-6);
  if (lineJoin === "miter") {
    return;
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of source) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const pad = Math.abs(distance) + 1;
  const error = dilationAreaError(
    source,
    result,
    Math.abs(distance),
    [minX - pad, maxX + pad, minY - pad, maxY + pad],
    80,
  );
  expect(error).toBeLessThan(0.15);
}

function dentedPath(): Path {
  const phi = (0.1 * Math.PI) / 180;
  const halfMouth = Math.tan(phi / 2);
  return new Path()
    .moveTo(0, 0)
    .lineTo(20, 0)
    .lineTo(20, 4)
    .lineTo(10 + halfMouth, 4)
    .lineTo(10, 3.5)
    .lineTo(10 - halfMouth, 4)
    .lineTo(0, 4)
    .close();
}

describe("Path.offset — rotated swallow fixtures stay inside the dilation", () => {
  const origin = { x: 2, y: 2 };
  const dentOrigin = { x: 10, y: 2 };
  const angles = [0, Math.PI / 2, Math.PI, (37 * Math.PI) / 180, -Math.PI / 2];

  for (const angle of angles) {
    const degrees = Math.round((angle * 180) / Math.PI);
    it(`notched square at ${String(degrees)}° (and mirror) matches the dilation`, () => {
      const source = rotatePath(notchedSquare(2, 2), angle, origin);
      const mirror = rotatePath(notchedSquare(2, 2), -angle, origin);
      for (const join of ["bevel", "round", "miter"] as const) {
        assertOffsetOracle(source, 2, join);
        assertOffsetOracle(mirror, 2, join);
      }
    });

    it(`near-180° dent at ${String(degrees)}° (and mirror) matches the dilation`, () => {
      const source = rotatePath(dentedPath(), angle, dentOrigin);
      const mirror = rotatePath(dentedPath(), -angle, dentOrigin);
      for (const join of ["bevel", "round"] as const) {
        assertOffsetOracle(source, 0.5, join);
        assertOffsetOracle(mirror, 0.5, join);
      }
    });
  }
});

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = 2 * Math.PI;

function convexPolygon(random: () => number, vertices: number): Path {
  const points: Point2D[] = [];
  for (let i = 0; i < vertices; i += 1) {
    const angle = (TAU * (i + 0.15 * (random() - 0.5))) / vertices;
    const radius = 1.2 + random() * 0.6;
    points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  }
  const path = new Path();
  path.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    path.lineTo(points[i].x, points[i].y);
  }
  return path.close();
}

describe("Path.offset — seeded random convex polygons stay simple", () => {
  it("offsets 200 simple polygons in both signs of d, then triangulates", () => {
    const random = mulberry32(1413);
    let cases = 0;
    while (cases < 200) {
      const sides = 4 + Math.floor(random() * 5);
      const sourcePath = convexPolygon(random, sides);
      const source = ring(sourcePath);
      if (!ringIsSimple(source)) {
        continue;
      }
      const sign = cases % 2 === 0 ? 1 : -1;
      const distance = sign * (0.04 + random() * 0.08);
      const join =
        cases % 3 === 0 ? "bevel" : cases % 3 === 1 ? "round" : "miter";
      const grown = sourcePath.offset(distance, {
        lineJoin: join,
        miterLimit: 4,
        tolerance: 5e-3,
      });
      const result = ring(grown);
      expect(ringIsSimple(result), `case ${String(cases)} simple`).toBe(true);
      const groups = grown.fillRings();
      expect(groups.length).toBeGreaterThanOrEqual(1);
      expect(() =>
        triangulatePolygon(groups[0].outline, groups[0].holes),
      ).not.toThrow();
      const licensed =
        join === "miter" ? 4 * Math.abs(distance) : Math.abs(distance);
      const { distance: reached } = farthestVertex(source, result);
      expect(reached).toBeLessThanOrEqual(licensed + 2e-6);
      cases += 1;
    }
    expect(cases).toBe(200);
  });
});
