/**
 * §51's offset path (`Path.offset`, 2026-12-04) — the operation the module
 * header had staged behind §58's join and cap model.
 *
 * The oracle here is the **vertex list itself**, asserted exactly: miter,
 * bevel and crossing corners are `+`, `-`, `*` and `/` on the input
 * coordinates, so for axis-aligned and Pythagorean segments at binary-fraction
 * distances the expected vertices are exact doubles and `toBe` is the honest
 * comparison — a tolerance would hide an offset that is merely near the right
 * shape. Only the `round`
 * joins and caps are sampled, and they are checked the way §52's stroke
 * module checks its fans: endpoints exact, every chord's sagitta within the
 * requested tolerance, and the ring's shoelace area against the closed form
 * the geometry has.
 *
 * The one r187 anchor is winding: r187 `Shape` has no offset, so the
 * convention this operation must state is pinned against r187
 * `ShapeUtils.isClockWise` (`src/extras/ShapeUtils.js`), the predicate r187's
 * own shape pipeline uses to classify a contour.
 */

import { ShapeUtils, Vector2 } from "three";
import { describe, expect, it } from "vitest";

import { Path, type Point2D } from "../src/index.js";

/** A counter-clockwise unit square centred on the origin — the packet's fixture. */
function unitSquare(): Path {
  return new Path()
    .moveTo(-0.5, -0.5)
    .lineTo(0.5, -0.5)
    .lineTo(0.5, 0.5)
    .lineTo(-0.5, 0.5)
    .close();
}

/** A clockwise unit square centred on the origin — the opposite winding. */
function clockwiseSquare(): Path {
  return new Path()
    .moveTo(-0.5, -0.5)
    .lineTo(-0.5, 0.5)
    .lineTo(0.5, 0.5)
    .lineTo(0.5, -0.5)
    .close();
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

/** The first flattened ring of a path, flat out. */
function ring(path: Path): Point2D[] {
  const rings = path.flatten();
  expect(rings).toHaveLength(1);
  return rings[0];
}

describe("Path.offset — the acceptance geometry", () => {
  it("grows a centred unit square by 0.5 into a side-2 square under miter joins", () => {
    const grown = unitSquare().offset(0.5, { lineJoin: "miter" });
    expect(grown).toBeInstanceOf(Path);
    // Only §51's straight commands — a mesh is a different operation.
    for (const command of grown.commands) {
      expect(["move", "line", "close"]).toContain(command.kind);
    }
    // Exact vertices, on the same centre: (±1, ±1).
    expect(ring(grown)).toEqual([
      { x: -1, y: -1 },
      { x: 1, y: -1 },
      { x: 1, y: 1 },
      { x: -1, y: 1 },
    ]);
  });

  it("bevels the same square into eight vertices with 0.5·√2 chamfers", () => {
    const chamfered = unitSquare().offset(0.5, { lineJoin: "bevel" });
    const points = ring(chamfered);
    expect(points).toEqual([
      { x: -1, y: -0.5 },
      { x: -0.5, y: -1 },
      { x: 0.5, y: -1 },
      { x: 1, y: -0.5 },
      { x: 1, y: 0.5 },
      { x: 0.5, y: 1 },
      { x: -0.5, y: 1 },
      { x: -1, y: 0.5 },
    ]);
    // Each chamfer is the hypotenuse of a 0.5 × 0.5 corner triangle —
    // 0.5·√2, not the miter square's corner.
    for (let i = 0; i < points.length; i += 2) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      expect(Math.sqrt(dx * dx + dy * dy)).toBe(0.5 * Math.SQRT2);
    }
    // The bevel ring's shoelace area is the miter square minus four corner
    // triangles of ½·½/2 — 4 − 4·0.125, exact in halves.
    expect(doubleSignedArea(points) / 2).toBe(3.5);
  });

  it("does not return the miter square under a bevel join", () => {
    const miter = ring(unitSquare().offset(0.5, { lineJoin: "miter" }));
    const bevel = ring(unitSquare().offset(0.5, { lineJoin: "bevel" }));
    expect(bevel).not.toEqual(miter);
    // And the miter corners themselves are absent from the bevel ring: the
    // chamfer cuts them off.
    for (const corner of miter) {
      expect(bevel).not.toContainEqual(corner);
    }
  });
});

describe("Path.offset — joins", () => {
  it("rounds a corner with a fan whose chords stay within the tolerance", () => {
    const coarse = ring(
      unitSquare().offset(0.5, { lineJoin: "round", tolerance: 0.01 }),
    );
    const fine = ring(
      unitSquare().offset(0.5, { lineJoin: "round", tolerance: 0.001 }),
    );
    // Endpoints exact at every corner, whatever the tolerance.
    expect(coarse[0]).toEqual({ x: -1, y: -0.5 });
    expect(coarse).toContainEqual({ x: -0.5, y: -1 });
    expect(fine).toContainEqual({ x: -1, y: -0.5 });
    expect(fine).toContainEqual({ x: -0.5, y: -1 });
    // Finer tolerance, more chords: the input changes the output.
    expect(fine.length).toBeGreaterThan(coarse.length);
    for (const points of [coarse, fine]) {
      // Every sampled point lies on the arc of radius 0.5 about its corner.
      for (const point of points) {
        const nearestCorner = {
          x: Math.sign(point.x) * 0.5,
          y: Math.sign(point.y) * 0.5,
        };
        const dx = point.x - nearestCorner.x;
        const dy = point.y - nearestCorner.y;
        expect(Math.sqrt(dx * dx + dy * dy)).toBeCloseTo(0.5, 9);
      }
      // And every chord's sagitta stays within the requested tolerance —
      // the midpoint of a chord is where the polygon strays furthest inside.
      for (let i = 0; i < points.length; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const corner = {
          x: Math.sign(mid.x) * 0.5,
          y: Math.sign(mid.y) * 0.5,
        };
        const dx = mid.x - corner.x;
        const dy = mid.y - corner.y;
        expect(Math.sqrt(dx * dx + dy * dy)).toBeGreaterThanOrEqual(0.5 - 0.01);
      }
      // The ring's area tends to the closed form 3 + π/4 from below — the
      // miter square minus four corner regions of ¼ − π/16 — with the
      // chords' deficit shrinking as the tolerance does.
      const target = 3 + Math.PI / 4;
      const area = doubleSignedArea(points) / 2;
      expect(area).toBeLessThan(target);
      expect(area).toBeGreaterThan(target - 0.05);
    }
    // Finer chords cut less off: the finer ring's area is the larger.
    expect(doubleSignedArea(fine) / 2).toBeGreaterThan(
      doubleSignedArea(coarse) / 2,
    );
    expect(doubleSignedArea(fine) / 2).toBeGreaterThan(3 + Math.PI / 4 - 0.01);
  });

  it("bevels a miter past the limit, and only then", () => {
    const bevelled = ring(unitSquare().offset(0.5, { lineJoin: "bevel" }));
    // √2 > 1 bevels every corner of the square: the ring is the bevel ring
    // exactly.
    expect(
      ring(unitSquare().offset(0.5, { lineJoin: "miter", miterLimit: 1 })),
    ).toEqual(bevelled);
    // √2 ≤ 4 (the default) keeps every corner mitered.
    expect(ring(unitSquare().offset(0.5))).toHaveLength(4);
  });

  it("miters a 3-4-5 triangle's corners exactly, sharp ones included", () => {
    // Non-axis-aligned segments exercise the unit-normal division: the
    // hypotenuse's direction is (−0.6, −0.8), exact in halves.
    const triangle = new Path().moveTo(0, 0).lineTo(3, 0).lineTo(3, 4).close();
    expect(ring(triangle.offset(0.5))).toEqual([
      { x: -1, y: -0.5 },
      { x: 3.5, y: -0.5 },
      { x: 3.5, y: 5.5 },
    ]);
  });

  it("leaves a hairpin's notch under miter and bevel, and rounds it", () => {
    const hairpin = new Path().moveTo(0, 0).lineTo(10, 0).lineTo(0, 0);
    const bevelled = ring(hairpin.offset(0.5, { lineJoin: "bevel" }));
    // The forward chain runs out at y = −0.5, takes the notch straight
    // through the tip — the bevel's bridge from (10, −0.5) to (10, 0.5) —
    // and runs back at y = +0.5. An out-and-back's mirror chain is itself,
    // so the closed ribbon traverses that boundary twice: the honest answer
    // for a curve that covers its own line.
    expect(bevelled.slice(0, 4)).toEqual([
      { x: 0, y: -0.5 },
      { x: 10, y: -0.5 },
      { x: 10, y: 0.5 },
      { x: 0, y: 0.5 },
    ]);
    expect(bevelled).toHaveLength(8);
    const rounded = ring(
      hairpin.offset(0.5, { lineJoin: "round", tolerance: 0.05 }),
    );
    // The round hairpin bulges forward of the tip, to (10.5, 0).
    expect(rounded).toContainEqual({ x: 10, y: -0.5 });
    expect(rounded).toContainEqual({ x: 10, y: 0.5 });
    const forwardmost = Math.max(...rounded.map((point) => point.x));
    expect(forwardmost).toBeCloseTo(10.5, 6);
  });

  it("carries a straight-through vertex as the collinear point it is", () => {
    const straight = new Path().moveTo(0, 0).lineTo(2, 0).lineTo(4, 0);
    for (const lineJoin of ["miter", "bevel", "round"] as const) {
      const points = ring(straight.offset(0.5, { lineJoin, lineCap: "butt" }));
      // The ribbon of a straight run is its rectangle; the middle vertex
      // contributes no join, and stays as the collinear point the two
      // segments' offsets share — `simplify` is what removes those.
      expect(points).toEqual([
        { x: 0, y: -0.5 },
        { x: 2, y: -0.5 },
        { x: 4, y: -0.5 },
        { x: 4, y: 0.5 },
        { x: 2, y: 0.5 },
        { x: 0, y: 0.5 },
      ]);
    }
  });
});

describe("Path.offset — crossing corners", () => {
  it("shrinks the unit square by 0.1 to a side-0.8 square, exactly", () => {
    // A convex corner under an inward offset *crosses*: the contour takes
    // the two offset lines' intersection, which is the sharper offset
    // corner — no bevel, no limit.
    const shrunk = unitSquare().offset(-0.1);
    expect(ring(shrunk)).toEqual([
      { x: -0.4, y: -0.4 },
      { x: 0.4, y: -0.4 },
      { x: 0.4, y: 0.4 },
      { x: -0.4, y: 0.4 },
    ]);
  });

  it("grows an L-shape outward by cutting its reflex corner, and shrinks it inward by joining it", () => {
    const el = new Path()
      .moveTo(0, 0)
      .lineTo(4, 0)
      .lineTo(4, 1)
      .lineTo(1, 1)
      .lineTo(1, 4)
      .lineTo(0, 4)
      .close();
    // Outward: the reflex corner's offset lines cross; the contour cuts the
    // corner at their intersection (1.1, 1.1).
    const outward = ring(el.offset(0.1));
    expect(outward[3]).toEqual({ x: 1.1, y: 1.1 });
    expect(outward[2]).toEqual({ x: 4.1, y: 1.1 });
    // Inward: the reflex corner separates; the miter joins at (0.9, 0.9).
    const inward = ring(el.offset(-0.1));
    expect(inward).toEqual([
      { x: 0.1, y: 0.1 },
      { x: 3.9, y: 0.1 },
      { x: 3.9, y: 0.9 },
      { x: 0.9, y: 0.9 },
      { x: 0.9, y: 3.9 },
      { x: 0.1, y: 3.9 },
    ]);
  });
});

describe("Path.offset — caps on an open subpath", () => {
  const segment = new Path().moveTo(0, 0).lineTo(2, 0);

  it("cuts a butt cap straight through each endpoint", () => {
    expect(ring(segment.offset(0.5))).toEqual([
      { x: 0, y: -0.5 },
      { x: 2, y: -0.5 },
      { x: 2, y: 0.5 },
      { x: 0, y: 0.5 },
    ]);
  });

  it("extends a square cap by the offset distance past each endpoint", () => {
    expect(ring(segment.offset(0.5, { lineCap: "square" }))).toEqual([
      { x: 0, y: -0.5 },
      { x: 2, y: -0.5 },
      { x: 2.5, y: -0.5 },
      { x: 2.5, y: 0.5 },
      { x: 2, y: 0.5 },
      { x: 0, y: 0.5 },
      { x: -0.5, y: 0.5 },
      { x: -0.5, y: -0.5 },
    ]);
  });

  it("sweeps a round cap of radius |distance| about each endpoint", () => {
    const points = ring(
      segment.offset(0.5, { lineCap: "round", tolerance: 0.01 }),
    );
    // The chains are exact, and the ring closes through both cap fans.
    expect(points[0]).toEqual({ x: 0, y: -0.5 });
    expect(points[1]).toEqual({ x: 2, y: -0.5 });
    expect(points).toContainEqual({ x: 2, y: 0.5 });
    expect(points).toContainEqual({ x: 0, y: 0.5 });
    // Cap samples lie beyond the endpoints and on their semicircles; chain
    // samples sit on one of the two offset lines.
    for (const point of points) {
      if (point.x > 2 || point.x < 0) {
        const center = point.x > 1 ? { x: 2, y: 0 } : { x: 0, y: 0 };
        const dx = point.x - center.x;
        const dy = point.y - center.y;
        expect(Math.sqrt(dx * dx + dy * dy)).toBeCloseTo(0.5, 9);
      } else {
        expect(Math.abs(Math.abs(point.y) - 0.5)).toBeLessThan(1e-9);
      }
    }
    // Finer tolerance, more cap chords: the input changes the output.
    const fine = ring(
      segment.offset(0.5, { lineCap: "round", tolerance: 0.001 }),
    );
    expect(fine.length).toBeGreaterThan(points.length);
    // The whole ring's area is the 2 × 1 rectangle plus two half discs of
    // radius 0.5 — 2 + π/4 — approached from below as the chords cut the
    // arcs.
    const target = 2 + Math.PI / 4;
    const area = doubleSignedArea(points) / 2;
    expect(area).toBeLessThan(target);
    expect(area).toBeGreaterThan(target - 0.05);
  });

  it("offsets to the other side for a negative distance", () => {
    expect(ring(segment.offset(-0.5))).toEqual([
      { x: 0, y: 0.5 },
      { x: 2, y: 0.5 },
      { x: 2, y: -0.5 },
      { x: 0, y: -0.5 },
    ]);
  });
});

describe("Path.offset — what it returns", () => {
  it("carries the fill rule and leaves the receiver untouched", () => {
    const evenOdd = new Path({ fillRule: "even-odd" })
      .moveTo(0, 0)
      .lineTo(1, 0)
      .close();
    const offset = evenOdd.offset(0.5);
    expect(offset.fillRule).toBe("even-odd");
    expect(evenOdd.commands).toHaveLength(3);
    // Mutating the result cannot reach back into the source path.
    offset.moveTo(9, 9);
    expect(evenOdd.commands).toHaveLength(3);
  });

  it("offsets each subpath independently, in command order", () => {
    const both = unitSquare().moveTo(2, 0).lineTo(3, 0);
    const offset = both.offset(0.5);
    const rings = offset.flatten();
    expect(rings).toHaveLength(2);
    expect(rings[0]).toEqual([
      { x: -1, y: -1 },
      { x: 1, y: -1 },
      { x: 1, y: 1 },
      { x: -1, y: 1 },
    ]);
    // The open subpath's ribbon, closed by its butt caps.
    expect(rings[1]).toEqual([
      { x: 2, y: -0.5 },
      { x: 3, y: -0.5 },
      { x: 3, y: 0.5 },
      { x: 2, y: 0.5 },
    ]);
  });

  it("closes the flattening in place for a zero distance", () => {
    const square = unitSquare();
    const zero = square.offset(0);
    expect(ring(zero)).toEqual(square.flatten()[0]);
    const open = new Path().moveTo(0, 0).lineTo(2, 0).lineTo(2, 2);
    expect(ring(open.offset(0))).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
    ]);
  });
});

describe("Path.offset — what contributes nothing", () => {
  it("drops a subpath with fewer than two distinct points", () => {
    const lone = new Path().moveTo(1, 1);
    expect(lone.offset(0.5).commands).toHaveLength(0);
    const doubled = new Path().moveTo(1, 1).lineTo(1, 1);
    expect(doubled.offset(0.5).commands).toHaveLength(0);
    expect(new Path().offset(0.5).commands).toHaveLength(0);
  });

  it("drops a ring whose offset collapses below three distinct points", () => {
    // A two-point closed ring is an out-and-back; offset zero collapses it.
    const outAndBack = new Path().moveTo(0, 0).lineTo(2, 0).close();
    expect(outAndBack.offset(0).commands).toHaveLength(0);
  });

  it("inverts a ring offset inward past its inradius, as documented", () => {
    // Three quarters inward on a unit square — past the 0.5 inradius, and
    // exact in halves: the erosion is empty, but the per-corner arithmetic
    // still runs and returns the point-reflected trim square — a valid ring
    // of the wrong size, not an error and not a cleaned union. A point
    // reflection preserves orientation, so the traversal even keeps the
    // input's winding: nothing about the result is degenerate enough to
    // warn about, which is why the inverted offset is the caller's to
    // notice.
    const inverted = unitSquare().offset(-0.75);
    expect(ring(inverted)).toEqual([
      { x: 0.25, y: 0.25 },
      { x: -0.25, y: 0.25 },
      { x: -0.25, y: -0.25 },
      { x: 0.25, y: -0.25 },
    ]);
    expect(doubleSignedArea(ring(inverted))).toBeGreaterThan(0);
  });
});

describe("Path.offset — refusals (§85)", () => {
  const square = unitSquare();

  it("refuses a distance, tolerance or miter limit it cannot use", () => {
    expect(() => square.offset(Number.NaN)).toThrow(/distance/);
    expect(() => square.offset(Number.POSITIVE_INFINITY)).toThrow(/distance/);
    expect(() => square.offset(0.5, { tolerance: 0 })).toThrow(/tolerance/);
    expect(() => square.offset(0.5, { tolerance: Number.NaN })).toThrow(
      /tolerance/,
    );
    expect(() => square.offset(0.5, { miterLimit: 0.5 })).toThrow(/miterLimit/);
    expect(() =>
      square.offset(0.5, { miterLimit: Number.POSITIVE_INFINITY }),
    ).toThrow(/miterLimit/);
  });

  it("refuses an offset distance that overflows the coordinate range", () => {
    const far = new Path().moveTo(1e308, 0).lineTo(1e308, 1);
    expect(() => far.offset(1e308)).toThrow(/overflows/);
  });
});

describe("Path.offset — the r187 winding anchor", () => {
  /**
   * r187 `src/extras/ShapeUtils.js`: `isClockWise(pts)` is
   * `ShapeUtils.area(pts) < 0` — clockwise means negative signed area. r187
   * `Shape` has no offset, so this is the convention anchor, not a geometry
   * comparison: whatever else changes, an offset ring's winding is the input
   * ring's, classified by r187's own predicate.
   */
  it("keeps a ring's winding, as r187 ShapeUtils.isClockWise classifies it", () => {
    const grown = unitSquare().offset(0.5);
    const grownPoints = ring(grown).map(
      (point) => new Vector2(point.x, point.y),
    );
    expect(ShapeUtils.isClockWise(grownPoints)).toBe(false);

    const shrunk = clockwiseSquare().offset(0.25);
    expect(ring(shrunk)).toEqual([
      { x: -0.25, y: -0.25 },
      { x: -0.25, y: 0.25 },
      { x: 0.25, y: 0.25 },
      { x: 0.25, y: -0.25 },
    ]);
    const shrunkPoints = ring(shrunk).map(
      (point) => new Vector2(point.x, point.y),
    );
    expect(ShapeUtils.isClockWise(shrunkPoints)).toBe(true);
  });
});
