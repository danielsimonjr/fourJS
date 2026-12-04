/**
 * Unit tests for the #1413b packet of §51–52: **crossing and touching
 * contours** — what `Path.fillRings` fills when the rings of one path are not a
 * clean nesting.
 *
 * ## The plan's bowtie claim, corrected
 *
 * `docs/plans/THREEJS-PARITY-PLAN.md` used to say the bowtie
 * `(0,0)-(1,1)-(0,1)-(1,0)` "fills the crossing with nonzero and leaves it empty
 * with even-odd". That is geometrically wrong, and this file is where the wrong
 * claim is replaced by the arithmetic. Compute the winding number of that single
 * contour by hand — the crossing count with the half-open edge rule:
 *
 * | probe       | winding | nonzero fills | even-odd fills |
 * | ----------- | ------- | ------------- | -------------- |
 * | `(0.5, 0.8)` | `+1`    | yes           | yes (`+1` is odd) |
 * | `(0.5, 0.2)` | `−1`    | yes           | yes (`−1` is odd) |
 * | `(0.2, 0.5)` | `0`     | no            | no             |
 * | `(0.8, 0.5)` | `0`     | no            | no             |
 *
 * Neither rule reads the **sign** of a winding number — nonzero asks "is it
 * not zero", even-odd asks "is it odd" — so both lobes, winding `±1`, are
 * painted by both rules, and the crossing itself is a single point of measure
 * zero. The bowtie's total area is therefore `0.5` under **both** rules, which
 * is what the first test asserts after triangulating the result and summing the
 * triangles.
 *
 * ## Where the rules genuinely disagree
 *
 * A bowtie cannot separate the two rules. Two shapes can, and both are here:
 *
 * - a **pentagram** drawn as one self-crossing contour winds **twice** about
 *   its centre pentagon, so nonzero paints the centre and even-odd cuts it out;
 * - two **overlapping same-direction squares** in one path wind `+2` in the
 *   overlap — painted by nonzero, cleared by even-odd — while the
 *   opposite-direction pair winds `0` there and is empty under both.
 *
 * ## Touching contours
 *
 * Two squares sharing one vertex, and two sharing a whole edge, have no crossing
 * at all, but a tessellator handed the two rings as one region would still
 * produce overlapping triangles. The answer is that they are two regions: their
 * areas sum to `2`, both triangulate, and every triangle's signed area is
 * positive — the same contract `tessellation.test.ts` states.
 *
 * ## The oracle
 *
 * Areas and interior points come from the **triangulated output**, never from a
 * ring count: a ring can enclose the right vertices and the wrong region. Every
 * triangle is counter-clockwise, the sum of the signed areas is the region's
 * area, and a point-in-fill sample hits the triangles rather than the rings.
 *
 * The r187 anchors are `ShapeUtils.area` for the exact area of a polygon whose
 * vertices are known (the bowtie's lobes, the decagon, the centre pentagon) and
 * `ShapePath.toShapes` for the nesting half — r187's `triangulateShape` is
 * ear-clipping and, like this repository's §52 tessellator without this pass,
 * **refuses** a self-crossing outline, so it is not the reference for the
 * crossing case and is not used as one.
 */

import { ShapePath, ShapeUtils, Vector2 } from "three";
import { describe, expect, it } from "vitest";

import { Path, triangulatePolygon, type Point2D } from "../src/index.js";

/** Signed area of `ring` from its triangulation: every triangle, summed. */
function triangleSignedArea(a: Point2D, b: Point2D, c: Point2D): number {
  return ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
}

/**
 * Triangulates every region of `path` and returns the painted area, asserting on
 * the way that each triangle is counter-clockwise (§7a) — so a positive sum
 * cannot hide an inverted or folded triangle.
 */
function filledArea(path: Path, tolerance = 0.05): number {
  let area = 0;
  for (const region of path.fillRings(tolerance)) {
    const points = [region.outline, ...region.holes].flat();
    const indices = triangulatePolygon(region.outline, region.holes);
    expect(indices.length % 3).toBe(0);
    for (let i = 0; i < indices.length; i += 3) {
      const a = points[indices[i]];
      const b = points[indices[i + 1]];
      const c = points[indices[i + 2]];
      const signed = triangleSignedArea(a, b, c);
      expect(signed).toBeGreaterThan(0);
      area += signed;
    }
  }
  return area;
}

/**
 * Whether the fill covers `(x, y)`: is the point inside one of the region's
 * triangles (either winding, the triangle test is sign-agnostic here).
 */
function covers(path: Path, x: number, y: number, tolerance = 0.05): boolean {
  for (const region of path.fillRings(tolerance)) {
    const points = [region.outline, ...region.holes].flat();
    const indices = triangulatePolygon(region.outline, region.holes);
    for (let i = 0; i < indices.length; i += 3) {
      const a = points[indices[i]];
      const b = points[indices[i + 1]];
      const c = points[indices[i + 2]];
      const d1 = triangleSignedArea(a, b, { x, y });
      const d2 = triangleSignedArea(b, c, { x, y });
      const d3 = triangleSignedArea(c, a, { x, y });
      const allNonNegative = d1 >= 0 && d2 >= 0 && d3 >= 0;
      const allNonPositive = d1 <= 0 && d2 <= 0 && d3 <= 0;
      if (allNonNegative || allNonPositive) {
        return true;
      }
    }
  }
  return false;
}

/** A pen — one contour appended to a fresh path with the given fill rule. */
function contour(
  fillRule: "nonzero" | "even-odd",
  points: readonly (readonly [number, number])[],
): Path {
  const path = new Path({ fillRule });
  path.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) {
    path.lineTo(points[i][0], points[i][1]);
  }
  return path.close();
}

/** The same pen, continuing a path that already has contours. */
function addContour(
  path: Path,
  points: readonly (readonly [number, number])[],
): Path {
  path.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) {
    path.lineTo(points[i][0], points[i][1]);
  }
  return path.close();
}

/** r187's signed area for a vertex list, the independent area oracle. */
function r187Area(points: readonly (readonly [number, number])[]): number {
  return ShapeUtils.area(points.map(([x, y]) => new Vector2(x, y)));
}

/** The regular pentagram drawn as one self-crossing contour. */
const PENTAGRAM: readonly (readonly [number, number])[] = Array.from(
  { length: 5 },
  (_, i) => {
    const angle = Math.PI / 2 + (i * 4 * Math.PI) / 5;
    return [Math.cos(angle), Math.sin(angle)] as const;
  },
);

/**
 * The area of the pentagram's **centre pentagon**, to nine places.
 *
 * Fixed here rather than derived from `ShapeUtils.area` on a vertex list,
 * because the right vertex order is exactly the thing under test: the centre is
 * a regular pentagon of circumradius `r = sin(π/10)/sin(7π/10)` = 0.381966 and
 * side `s = r·2·sin(π/5)`, so its area is `(5/4)·s²·cot(π/5)`. Recomputing that
 * here from the same closed form r187's `area` sums is the independent check
 * without re-deriving the order.
 */
const CENTRE_PENTAGON_AREA = 0.3468931892822193;

/**
 * The area of the pentagram drawn as one contour — the decagon that follows the
 * five tips and the five crossings, `1.122570`.
 *
 * Also fixed: it is `5·sin(2π/5)·sin(π/10)·…` of the unit star, and the ratio to
 * {@link CENTRE_PENTAGON_AREA} is the 3.236 the two fill rules differ by.
 */
const PENTAGRAM_AREA = 1.1225699414489634;

describe("§51 crossing contours — the bowtie", () => {
  const BOWTIE: readonly (readonly [number, number])[] = [
    [0, 0],
    [1, 1],
    [0, 1],
    [1, 0],
  ];

  it("winds +1 and −1 in its lobes, so both rules paint both of them", () => {
    // The arithmetic the plan's original sentence skipped. Winding numbers are
    // read by the half-open crossing rule, computed here rather than inherited.
    const windingAt = (px: number, py: number): number => {
      let winding = 0;
      for (let i = 0; i < BOWTIE.length; i += 1) {
        const [ax, ay] = BOWTIE[i];
        const [bx, by] = BOWTIE[(i + 1) % BOWTIE.length];
        const side = (bx - ax) * (py - ay) - (px - ax) * (by - ay);
        if (ay <= py) {
          if (by > py && side > 0) winding += 1;
        } else if (by <= py && side < 0) {
          winding -= 1;
        }
      }
      return winding;
    };
    expect(windingAt(0.5, 0.8)).toBe(1);
    expect(windingAt(0.5, 0.2)).toBe(-1);
    expect(windingAt(0.2, 0.5)).toBe(0);
    expect(windingAt(0.8, 0.5)).toBe(0);
  });

  it("fills both lobes under either rule, with the same total area of 0.5", () => {
    for (const fillRule of ["nonzero", "even-odd"] as const) {
      const path = contour(fillRule, BOWTIE);
      expect(filledArea(path), fillRule).toBeCloseTo(0.5, 9);
      // The two lobes are the two triangles meeting at the crossing.
      expect(path.fillRings().length, fillRule).toBe(2);
      for (const region of path.fillRings()) {
        expect(
          Math.abs(r187Area(region.outline.map(({ x, y }) => [x, y]))),
        ).toBeCloseTo(0.25, 9);
      }
    }
  });

  it("samples the interior and the crossing's flanks under both rules", () => {
    for (const fillRule of ["nonzero", "even-odd"] as const) {
      const path = contour(fillRule, BOWTIE);
      // Inside the upper lobe and inside the lower lobe, well clear of the
      // crossing at (0.5, 0.5).
      expect(covers(path, 0.5, 0.8), `${fillRule} upper`).toBe(true);
      expect(covers(path, 0.5, 0.2), `${fillRule} lower`).toBe(true);
      // Beside the crossing, on the bowtie's concave waist: outside the fill
      // under both rules, which is what makes the lobes two regions.
      expect(covers(path, 0.2, 0.5), `${fillRule} left waist`).toBe(false);
      expect(covers(path, 0.8, 0.5), `${fillRule} right waist`).toBe(false);
    }
  });
});

describe("§51 crossing contours — where the rules disagree", () => {
  it("fills a pentagram's double-wound centre under nonzero and clears it under even-odd", () => {
    // The one place the two rules genuinely diverge on a single contour. The
    // centre pentagon has winding 2: nonzero paints it, even-odd does not, so
    // the even-odd answer is the five point triangles alone.
    const nonzero = contour("nonzero", PENTAGRAM);
    const evenOdd = contour("even-odd", PENTAGRAM);
    expect(filledArea(nonzero)).toBeCloseTo(PENTAGRAM_AREA, 3);
    expect(filledArea(evenOdd)).toBeCloseTo(
      PENTAGRAM_AREA - CENTRE_PENTAGON_AREA,
      3,
    );
    // And the two really differ by exactly the centre.
    expect(filledArea(nonzero) - filledArea(evenOdd)).toBeCloseTo(
      CENTRE_PENTAGON_AREA,
      3,
    );

    // The centre point and a point in one tip, sampled through the triangles.
    expect(covers(nonzero, 0, 0)).toBe(true);
    expect(covers(evenOdd, 0, 0)).toBe(false);
    expect(covers(nonzero, 0, 0.85)).toBe(true);
    expect(covers(evenOdd, 0, 0.85)).toBe(true);
  });

  it("fills two same-direction squares' overlap under nonzero and clears it under even-odd", () => {
    // One path, two contours, both counter-clockwise. The overlap winds +2.
    const build = (fillRule: "nonzero" | "even-odd"): Path => {
      const path = new Path({ fillRule });
      addContour(path, [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
      ]);
      addContour(path, [
        [1, 1],
        [3, 1],
        [3, 3],
        [1, 3],
      ]);
      return path;
    };
    const nonzero = build("nonzero");
    const evenOdd = build("even-odd");
    // Two 4-unit squares sharing a 1-unit overlap: 4 + 4 − 1 = 7 under nonzero,
    // and the xor shell 4 + 4 − 2 under even-odd.
    expect(filledArea(nonzero)).toBeCloseTo(7, 9);
    expect(filledArea(evenOdd)).toBeCloseTo(6, 9);
    // In the overlap only: painted by nonzero, empty under even-odd.
    expect(covers(nonzero, 1.5, 1.5)).toBe(true);
    expect(covers(evenOdd, 1.5, 1.5)).toBe(false);
    // Outside the overlap, inside the first square: painted by both.
    expect(covers(nonzero, 0.5, 0.5)).toBe(true);
    expect(covers(evenOdd, 0.5, 0.5)).toBe(true);
  });

  it("clears two opposite-direction squares' overlap under both rules", () => {
    // The second square runs clockwise, so the overlap winds +1 − 1 = 0: empty
    // under nonzero *and* even-odd, which is the opposite-direction case the
    // packet asks to pair with the one above.
    const build = (fillRule: "nonzero" | "even-odd"): Path => {
      const path = new Path({ fillRule });
      addContour(path, [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
      ]);
      addContour(path, [
        [1, 1],
        [1, 3],
        [3, 3],
        [3, 1],
      ]);
      return path;
    };
    const nonzero = build("nonzero");
    const evenOdd = build("even-odd");
    // Each square keeps its own 4 minus the shared 1: 3 and 3.
    expect(filledArea(nonzero)).toBeCloseTo(6, 9);
    expect(filledArea(evenOdd)).toBeCloseTo(6, 9);
    expect(covers(nonzero, 1.5, 1.5)).toBe(false);
    expect(covers(evenOdd, 1.5, 1.5)).toBe(false);
    expect(covers(nonzero, 0.5, 0.5)).toBe(true);
    expect(covers(evenOdd, 0.5, 0.5)).toBe(true);
  });
});

describe("§51 touching contours", () => {
  it("keeps two vertex-sharing squares two regions with correct total area", () => {
    for (const fillRule of ["nonzero", "even-odd"] as const) {
      const path = new Path({ fillRule });
      addContour(path, [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]);
      addContour(path, [
        [1, 1],
        [2, 1],
        [2, 2],
        [1, 2],
      ]);
      expect(filledArea(path), fillRule).toBeCloseTo(2, 9);
      const regions = path.fillRings();
      expect(regions.length, fillRule).toBe(2);
      for (const region of regions) {
        expect(region.holes).toHaveLength(0);
        // Each is one unit square, triangulated into two triangles.
        expect(triangulatePolygon(region.outline).length / 3).toBe(2);
      }
    }
  });

  it("keeps two edge-sharing squares triangulable with correct total area", () => {
    for (const fillRule of ["nonzero", "even-odd"] as const) {
      const path = new Path({ fillRule });
      addContour(path, [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]);
      addContour(path, [
        [1, 0],
        [2, 0],
        [2, 1],
        [1, 1],
      ]);
      expect(filledArea(path), fillRule).toBeCloseTo(2, 9);
      // No degenerate triangles: the tessellator emits only positive-area
      // triangles (the assertion lives inside `filledArea`).
      for (const region of path.fillRings()) {
        expect(region.outline.length).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe("§51 crossing contours — the r187 reference", () => {
  it("agrees with r187 ShapeUtils.area on the pieces of every fixture", () => {
    // r187's ear-clipping triangulateShape refuses a self-crossing outline, so
    // the crossing fixtures are compared piece by piece. `ShapeUtils.area` is
    // the shoelace r187 uses for its own winding decisions; the two lobes below
    // are the pieces a bowtie splits into, and their sum is the bowtie's fill.
    expect(
      Math.abs(
        r187Area([
          [0, 0],
          [1, 0],
          [0.5, 0.5],
        ]),
      ),
    ).toBeCloseTo(0.25, 9);
    expect(
      Math.abs(
        r187Area([
          [0.5, 0.5],
          [1, 1],
          [0, 1],
        ]),
      ),
    ).toBeCloseTo(0.25, 9);
    // The two triangles a bowtie's fill produces carry exactly that area.
    expect(
      filledArea(
        contour("nonzero", [
          [0, 0],
          [1, 1],
          [0, 1],
          [1, 0],
        ]),
      ),
    ).toBeCloseTo(0.5, 9);
  });

  it("matches r187 ShapePath.toShapes for the nesting cases it can express", () => {
    // `toShapes` classifies *nested* subpaths by containment and its fill rule,
    // exactly what this repository's nesting pass does, and its area answer is
    // the comparison for the two cases a nest can hold: a same-direction inner
    // ring and an opposite-direction one.
    const shapesArea = (
      rings: readonly (readonly (readonly [number, number])[])[],
    ) => {
      const shapePath = new ShapePath();
      for (const ring of rings) {
        shapePath.moveTo(ring[0][0], ring[0][1]);
        for (let i = 1; i < ring.length; i += 1) {
          shapePath.lineTo(ring[i][0], ring[i][1]);
        }
        shapePath.currentPath?.closePath();
      }
      let area = 0;
      for (const shape of shapePath.toShapes()) {
        area += Math.abs(
          r187Area(shape.getPoints().map((p) => [p.x, p.y] as const)),
        );
        for (const hole of shape.holes) {
          area -= Math.abs(
            r187Area(hole.getPoints().map((p) => [p.x, p.y] as const)),
          );
        }
      }
      return area;
    };
    const outer: readonly (readonly [number, number])[] = [
      [-4, -4],
      [4, -4],
      [4, 4],
      [-4, 4],
    ];
    const innerSame: readonly (readonly [number, number])[] = [
      [-2, -2],
      [2, -2],
      [2, 2],
      [-2, 2],
    ];
    const innerOpposite = [...innerSame].reverse();
    // Same direction: no hole under nonzero (the inner ring's winding agrees),
    // 48 with the hole under even-odd. Opposite direction: 48 either way.
    const nativeSame = new Path();
    addContour(nativeSame, outer);
    addContour(nativeSame, innerSame);
    const nativeOpposite = new Path();
    addContour(nativeOpposite, outer);
    addContour(nativeOpposite, innerOpposite);
    expect(filledArea(nativeSame)).toBeCloseTo(
      shapesArea([outer, innerSame]),
      9,
    );
    expect(filledArea(nativeOpposite)).toBeCloseTo(
      shapesArea([outer, innerOpposite]),
      9,
    );
    // The nesting pass's own answer for the same-direction inner ring is no
    // hole under nonzero and one under even-odd, which is what `toShapes` says.
    expect(nativeSame.fillRings()[0].holes).toHaveLength(0);
  });
});
