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
 * Two squares sharing one vertex stay two regions. Two squares sharing a whole
 * edge cancel that edge (it is walked both ways) and become one rectangle, so
 * an extruder does not build a wall down the middle.
 *
 * ## The oracle
 *
 * Areas and interior points come from the **triangulated output**, never from a
 * ring count: a ring can enclose the right vertices and the wrong region. Every
 * triangle is counter-clockwise, the sum of the signed areas is the region's
 * area, and a point-in-fill sample hits the triangles rather than the rings.
 *
 * The r187 anchors are recorded values: `ShapeUtils.area` for the bowtie's
 * lobes, and `ShapePath.toShapes` for the nesting half. r187's
 * `triangulateShape` is ear-clipping and, like this repository's §52
 * tessellator without this pass, **refuses** a self-crossing outline, so it is
 * not the reference for the crossing case and is not used as one.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  Path,
  extrudeGeometry,
  signedContourArea,
  triangulatePolygon,
  type Point2D,
} from "../src/index.js";
import * as geometryPublicApi from "../src/index.js";
import { GeometryWorkLimitError } from "../src/work-limit.js";
import { scanlineCandidates } from "../src/scanline-candidates.js";
import { measureFillRingsWork } from "../src/fill-work.js";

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

/** The shoelace signed area of a vertex list, independent of `Path`. */
function signedArea(points: readonly (readonly [number, number])[]): number {
  return (
    points.reduce((sum, [x, y], i) => {
      const [nextX, nextY] = points[(i + 1) % points.length];
      return sum + x * nextY - nextX * y;
    }, 0) / 2
  );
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
 * Fixed here rather than derived from a shoelace sum over a vertex list,
 * because the right vertex order is exactly the thing under test: the centre is
 * a regular pentagon of circumradius `r = sin(π/10)/sin(7π/10)` = 0.381966 and
 * side `s = r·2·sin(π/5)`, so its area is `(5/4)·s²·cot(π/5)`. Recomputing that
 * here from the same closed form a shoelace sum gives is the independent check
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
          Math.abs(signedArea(region.outline.map(({ x, y }) => [x, y]))),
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

    // Nonzero is one simple decagon (five tips and five crossings), no hole.
    // Even-odd is five tip triangles. They meet only at vertices, so they are
    // not one decagon with a pentagon hole — that frame would be connected
    // across edges the fill does not have.
    const nonzeroRings = nonzero.fillRings();
    expect(nonzeroRings).toHaveLength(1);
    expect(nonzeroRings[0].holes).toHaveLength(0);
    expect(nonzeroRings[0].outline).toHaveLength(10);
    const evenOddRings = evenOdd.fillRings();
    expect(evenOddRings).toHaveLength(5);
    for (const region of evenOddRings) {
      expect(region.holes).toHaveLength(0);
      expect(region.outline).toHaveLength(3);
    }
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
    // Nonzero unions them into one staircase octagon. Even-odd leaves two L
    // hexagons that touch only at the overlap's corners.
    const nz = nonzero.fillRings();
    expect(nz).toHaveLength(1);
    expect(nz[0].holes).toHaveLength(0);
    expect(nz[0].outline).toHaveLength(8);
    const eo = evenOdd.fillRings();
    expect(eo).toHaveLength(2);
    for (const region of eo) {
      expect(region.holes).toHaveLength(0);
      expect(region.outline).toHaveLength(6);
    }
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
    for (const path of [nonzero, evenOdd]) {
      const regions = path.fillRings();
      expect(regions).toHaveLength(2);
      for (const region of regions) {
        expect(region.holes).toHaveLength(0);
        expect(region.outline).toHaveLength(6);
      }
    }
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
      // The shared edge is traversed both ways and cancels, so the fill is
      // one 1×2 rectangle and an extruder has no wall between the squares.
      const regions = path.fillRings();
      expect(regions, fillRule).toHaveLength(1);
      expect(regions[0].holes).toHaveLength(0);
      expect(regions[0].outline).toHaveLength(4);
    }
  });
});

describe("§51 extruded crossing contours have no internal walls", () => {
  /** A side-wall triangle whose 2D edge has fill on both sides. */
  function internalWallCount(path: Path): number {
    const regions = path.fillRings();
    let walls = 0;
    for (const { outline, holes } of regions) {
      const mesh = extrudeGeometry({
        shape: outline,
        holes,
        depth: 1,
        bevelEnabled: false,
        capped: true,
      });
      const { positions, normals, indices } = mesh;
      if (indices === undefined || normals === undefined) continue;
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i];
        const b = indices[i + 1];
        const c = indices[i + 2];
        const nz =
          Math.abs(normals[a * 3 + 2]) +
          Math.abs(normals[b * 3 + 2]) +
          Math.abs(normals[c * 3 + 2]);
        if (nz > 1e-6) continue;
        const mx = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3;
        const my =
          (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) /
          3;
        const nx = normals[a * 3];
        const ny = normals[a * 3 + 1];
        const eps = 1e-3;
        if (
          covers(path, mx + nx * eps, my + ny * eps) &&
          covers(path, mx - nx * eps, my - ny * eps)
        ) {
          walls += 1;
        }
      }
      mesh.dispose();
    }
    return walls;
  }

  it("extrudes a nonzero pentagram as one shell", () => {
    expect(internalWallCount(contour("nonzero", PENTAGRAM))).toBe(0);
  });

  it("extrudes overlapping squares without a wall through the overlap", () => {
    const path = new Path({ fillRule: "nonzero" });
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
    expect(internalWallCount(path)).toBe(0);
  });
});

describe("§51 crossing contours — the r187 reference", () => {
  it("agrees with r187 ShapeUtils.area on the pieces of every fixture", () => {
    // r187's ear-clipping triangulateShape refuses a self-crossing outline, so
    // the crossing fixture is compared piece by piece. Its `ShapeUtils.area` is
    // 0.25 for each of the two lobes a bowtie splits into, and the triangles of
    // the bowtie's fill carry exactly their sum.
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
    // exactly what this repository's nesting pass does. The areas below are
    // those of its shapes less their holes, for the two cases a nest can hold: a
    // same-direction inner ring and an opposite-direction one.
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
    expect(filledArea(nativeSame)).toBeCloseTo(64, 9);
    expect(filledArea(nativeOpposite)).toBeCloseTo(48, 9);
    // The nesting pass's own answer for the same-direction inner ring is no
    // hole under nonzero and one under even-odd, which is what `toShapes` says.
    expect(nativeSame.fillRings()[0].holes).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Challenger pass (#1413b) — adversarial cases against the arrangement pass.
//
// The oracle for every expected area below is an independent **scanline**
// integration (`scanlineFillArea`): event lines at every vertex y and every
// pairwise edge-crossing y, the painted x-intervals read off the winding
// between crossings, trapezoid-summed. It shares no code with the arrangement
// pass — no piece classification, no stitching, no per-face probe — so a
// stitch, probe, or paint defect cannot hide behind the oracle.
// ---------------------------------------------------------------------------

/** Rings as the oracle takes them. */
type OracleRing = readonly (readonly [number, number])[];

/**
 * Exact filled area of `rings` under `rule`, by y-banded scanline integration.
 *
 * Within a band bounded by consecutive event ys no two edges cross, so every
 * edge contributes at most one crossing x per sample line; the winding between
 * sorted crossings is exact, and the band's painted width is linear in y, so
 * the trapezoid sum is the area up to floating-point rounding (~1e-12 here).
 */
function scanlineFillArea(
  rings: readonly OracleRing[],
  rule: "nonzero" | "even-odd",
): number {
  const ys: number[] = [];
  const edges: {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    dir: number;
  }[] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 1) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % ring.length];
      ys.push(ay);
      // A horizontal edge never meets a sample line; the half-open rule below
      // counts each non-horizontal edge exactly once per line it spans.
      if (ay !== by) {
        edges.push({ ax, ay, bx, by, dir: by > ay ? 1 : -1 });
      }
    }
  }
  for (let i = 0; i < edges.length; i += 1) {
    for (let j = i + 1; j < edges.length; j += 1) {
      const e1 = edges[i];
      const e2 = edges[j];
      const rX = e1.bx - e1.ax;
      const rY = e1.by - e1.ay;
      const sX = e2.bx - e2.ax;
      const sY = e2.by - e2.ay;
      const den = rX * sY - rY * sX;
      if (den === 0) continue;
      const t = ((e2.ax - e1.ax) * sY - (e2.ay - e1.ay) * sX) / den;
      const u = ((e2.ax - e1.ax) * rY - (e2.ay - e1.ay) * rX) / den;
      if (t > 0 && t < 1 && u > 0 && u < 1) {
        ys.push(e1.ay + t * rY);
      }
    }
  }
  const bands = [...new Set(ys)].sort((a, b) => a - b);
  let area = 0;
  for (let k = 0; k + 1 < bands.length; k += 1) {
    const y = (bands[k] + bands[k + 1]) / 2;
    const height = bands[k + 1] - bands[k];
    if (height === 0) continue;
    const hits: { x: number; d: number }[] = [];
    for (const e of edges) {
      if (e.ay <= y ? e.by > y : e.by <= y) {
        hits.push({
          x: e.ax + ((y - e.ay) * (e.bx - e.ax)) / (e.by - e.ay),
          d: e.dir,
        });
      }
    }
    hits.sort((a, b) => a.x - b.x || a.d - b.d);
    let winding = 0;
    let painted = false;
    let paintedFrom = 0;
    for (const hit of hits) {
      winding += hit.d;
      const now = rule === "even-odd" ? (winding & 1) !== 0 : winding !== 0;
      if (now !== painted) {
        if (now) {
          paintedFrom = hit.x;
        } else {
          area += (hit.x - paintedFrom) * height;
        }
        painted = now;
      }
    }
  }
  return area;
}

/** Builds one path from `contours`, each a closed subpath, under `fillRule`. */
function contours(
  fillRule: "nonzero" | "even-odd",
  ...rings: readonly OracleRing[]
): Path {
  const path = new Path({ fillRule });
  for (const ring of rings) {
    addContour(path, ring);
  }
  return path;
}

/**
 * Triangulated area under an oracle assertion: the fill must triangulate
 * (no refusal), every triangle must be finite and counter-clockwise (checked
 * inside {@link filledArea}), and the area must match the scanline oracle.
 */
function expectOracleArea(
  path: Path,
  rings: readonly OracleRing[],
  label: string,
): void {
  for (const rule of ["nonzero", "even-odd"] as const) {
    const want = scanlineFillArea(rings, rule);
    expect(
      filledArea(contours(rule, ...rings)),
      `${label} [${rule}]`,
    ).toBeCloseTo(want, 6);
  }
}

describe("challenger — non-crossing outputs are unchanged from main (#1413b target 1)", () => {
  // Pinned from main @ 421c5fb45, before the arrangement pass existed. A
  // concave or holed path whose edges never meet must take the same nesting
  // route and produce the same regions it always did.
  it("pins the concave L-shape's grouping and area", () => {
    const ring: OracleRing = [
      [0, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [1, 2],
      [0, 2],
    ];
    for (const fillRule of ["nonzero", "even-odd"] as const) {
      const regions = contours(fillRule, ring).fillRings();
      expect(regions, fillRule).toHaveLength(1);
      expect(regions[0].outline.map((p) => [p.x, p.y])).toEqual([
        [0, 0],
        [2, 0],
        [2, 1],
        [1, 1],
        [1, 2],
        [0, 2],
      ]);
      expect(regions[0].holes, fillRule).toHaveLength(0);
      expect(filledArea(contours(fillRule, ring)), fillRule).toBeCloseTo(3, 9);
    }
  });

  it("pins the concave path with a hole's grouping and area", () => {
    const outer: OracleRing = [
      [-3, -3],
      [3, -3],
      [3, 3],
      [-3, 3],
    ];
    const hole: OracleRing = [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ];
    for (const fillRule of ["nonzero", "even-odd"] as const) {
      const regions = contours(fillRule, outer, hole).fillRings();
      expect(regions, fillRule).toHaveLength(1);
      expect(regions[0].outline.map((p) => [p.x, p.y])).toEqual([
        [-3, -3],
        [3, -3],
        [3, 3],
        [-3, 3],
      ]);
      expect(regions[0].holes, fillRule).toHaveLength(1);
      expect(regions[0].holes[0].map((p) => [p.x, p.y])).toEqual([
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ]);
      expect(filledArea(contours(fillRule, outer, hole)), fillRule).toBeCloseTo(
        32,
        9,
      );
    }
  });
});

describe("challenger — holes under both rules (#1413b target 2)", () => {
  it("cuts a reversed inner square out under both rules", () => {
    const outer: OracleRing = [
      [-4, -4],
      [4, -4],
      [4, 4],
      [-4, 4],
    ];
    const hole: OracleRing = [
      [2, -2],
      [-2, -2],
      [-2, 2],
      [2, 2],
    ];
    for (const fillRule of ["nonzero", "even-odd"] as const) {
      const regions = contours(fillRule, outer, hole).fillRings();
      expect(regions, fillRule).toHaveLength(1);
      expect(regions[0].holes, fillRule).toHaveLength(1);
      expect(filledArea(contours(fillRule, outer, hole)), fillRule).toBeCloseTo(
        48,
        9,
      );
    }
  });

  it("fills a same-direction inner square under nonzero and holes it under even-odd", () => {
    const outer: OracleRing = [
      [-4, -4],
      [4, -4],
      [4, 4],
      [-4, 4],
    ];
    const inner: OracleRing = [
      [-2, -2],
      [2, -2],
      [2, 2],
      [-2, 2],
    ];
    // The overlap winds +2: painted by nonzero (the inner ring contributes no
    // boundary), cleared by even-odd (the inner ring is a hole).
    const nonzeroRegions = contours("nonzero", outer, inner).fillRings();
    expect(nonzeroRegions).toHaveLength(1);
    expect(nonzeroRegions[0].holes).toHaveLength(0);
    expect(filledArea(contours("nonzero", outer, inner))).toBeCloseTo(64, 9);
    const evenOddRegions = contours("even-odd", outer, inner).fillRings();
    expect(evenOddRegions).toHaveLength(1);
    expect(evenOddRegions[0].holes).toHaveLength(1);
    expect(filledArea(contours("even-odd", outer, inner))).toBeCloseTo(48, 9);
  });
});

describe("challenger — degenerate and touching configurations (#1413b target 3)", () => {
  it("fills two squares overlapping along part of an edge, same direction", () => {
    // The shared run is traversed twice in the same direction; the overlap
    // winds +2, so even-odd clears it (1.5 − 0.5) while nonzero keeps it.
    expectOracleArea(
      contours(
        "nonzero",
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        [
          [0.5, 0],
          [1.5, 0],
          [1.5, 1],
          [0.5, 1],
        ],
      ),
      [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        [
          [0.5, 0],
          [1.5, 0],
          [1.5, 1],
          [0.5, 1],
        ],
      ],
      "same-direction collinear overlap",
    );
  });

  it("fills two squares overlapping along part of an edge, opposite directions", () => {
    // The overlap winds 0: empty under both rules, 0.5 + 0.5 survives.
    expectOracleArea(
      contours(
        "nonzero",
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        [
          [1.5, 0],
          [0.5, 0],
          [0.5, 1],
          [1.5, 1],
        ],
      ),
      [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        [
          [1.5, 0],
          [0.5, 0],
          [0.5, 1],
          [1.5, 1],
        ],
      ],
      "opposite-direction collinear overlap",
    );
  });

  it("keeps a vertex lying exactly on another ring's edge two regions", () => {
    // A triangle whose apex touches the square's bottom edge at (2, 0): the
    // edge must be split there, and both regions must survive intact.
    expectOracleArea(
      contours(
        "nonzero",
        [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 4],
        ],
        [
          [1, -2],
          [3, -2],
          [2, 0],
        ],
      ),
      [
        [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 4],
        ],
        [
          [1, -2],
          [3, -2],
          [2, 0],
        ],
      ],
      "vertex on foreign edge",
    );
  });

  it("keeps a vertex lying exactly on its own ring's edge one region", () => {
    // (1, 0) sits strictly inside the ring's own bottom edge — a self-touch
    // the arrangement must split, leaving the square minus the spike's cut.
    expectOracleArea(
      contours("nonzero", [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
        [1, 0],
      ]),
      [
        [
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 2],
          [1, 0],
        ],
      ],
      "self vertex on own edge",
    );
  });

  it("fills a ring carrying a zero-length edge", () => {
    // `Path.flatten` drops the consecutive duplicate before grouping; the fill
    // answer must still be the unit square under either rule.
    expectOracleArea(
      contours("nonzero", [
        [0, 0],
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]),
      [
        [
          [0, 0],
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      ],
      "zero-length edge",
    );
  });

  it("fills a contour that traverses a square twice — winding 2", () => {
    // The retraced square winds 2 about its interior: nonzero paints it
    // (area 1), even-odd does not (area 0). `decomposeRetracedLaps` collapses
    // the retrace to one convex lap with weight 2, so the crossing scan never
    // runs (`pairChecks` stays 0) and nesting handles the weight.
    const ring: OracleRing = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    expect(filledArea(contours("nonzero", ring))).toBeCloseTo(1, 6);
    expect(filledArea(contours("even-odd", ring))).toBeCloseTo(0, 6);
  });

  it("fills two squares sharing a vertex as one contour — a repeated vertex", () => {
    // The single contour revisits (1, 1); both squares wind 1, so the fill is
    // two regions of total area 2 under either rule, and the output must be
    // simple enough for the tessellator to accept.
    const ring: OracleRing = [
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
      [2, 2],
      [1, 2],
      [1, 1],
      [0, 1],
    ];
    expect(filledArea(contours("nonzero", ring))).toBeCloseTo(2, 6);
    expect(filledArea(contours("even-odd", ring))).toBeCloseTo(2, 6);
  });

  it("fills two near-parallel quads whose edges cross with a 1e-9 denominator", () => {
    // A's bottom edge (0,0)→(4,1e-9) and B's top edge (0,6e-9)→(4,0.5e-9)
    // cross at x ≈ 3.69 with den ≈ −2.6e-8: the crossing is ill-conditioned,
    // and each edge computes it from its own direction, so the two split
    // points can differ in their last bits. The arrangement must still keep
    // both quads: the union is 16 minus a wedge of area ~1.1e-8.
    const a: OracleRing = [
      [0, 0],
      [4, 1e-9],
      [4, 2],
      [0, 2],
    ];
    const b: OracleRing = [
      [0, 6e-9],
      [4, 0.5e-9],
      [4, -2],
      [0, -2],
    ];
    for (const fillRule of ["nonzero", "even-odd"] as const) {
      expect(filledArea(contours(fillRule, a, b)), fillRule).toBeCloseTo(16, 6);
    }
  });
});

describe("challenger — property: seeded self-intersecting polygons vs the scanline oracle (#1413b target 4)", () => {
  it("matches the oracle on 200 seeded random self-crossing polygons", () => {
    // Deterministic LCG so a failure names an exact polygon. Vertices are
    // distinct integer-grid points; polygons with collinear overlapping edges
    // are resampled — that configuration has its own targeted tests above.
    let state = 0x2f6e2b1;
    const next = (): number => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const collinearOverlap = (
      ring: readonly (readonly [number, number])[],
    ): boolean => {
      const n = ring.length;
      for (let i = 0; i < n; i += 1) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[(i + 1) % n];
        for (let j = i + 2; j < n; j += 1) {
          if (i === 0 && j === n - 1) continue;
          const [cx, cy] = ring[j];
          const [dx, dy] = ring[(j + 1) % n];
          if (
            (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) === 0 &&
            (bx - ax) * (dy - ay) - (by - ay) * (dx - ax) === 0
          ) {
            const dotC = (cx - ax) * (bx - ax) + (cy - ay) * (by - ay);
            const dotD = (dx - ax) * (bx - ax) + (dy - ay) * (by - ay);
            const len = (bx - ax) ** 2 + (by - ay) ** 2;
            if (
              (dotC > 0 && dotC < len) ||
              (dotD > 0 && dotD < len) ||
              (dotC <= 0 && dotD >= len)
            ) {
              return true;
            }
          }
        }
      }
      return false;
    };
    let failures = 0;
    const firstFailure: string[] = [];
    for (let trial = 0; trial < 200; trial += 1) {
      const count = 5 + Math.floor(next() * 8);
      const coords = new Set<string>();
      while (coords.size < count) {
        coords.add(`${Math.floor(next() * 12)},${Math.floor(next() * 12)}`);
      }
      const ring = [...coords].map((key) => {
        const [x, y] = key.split(",").map(Number);
        return [x, y] as [number, number];
      });
      if (collinearOverlap(ring)) {
        trial -= 1;
        continue;
      }
      const fillRule = trial % 2 === 0 ? "nonzero" : "even-odd";
      const want = scanlineFillArea([ring], fillRule);
      let got = 0;
      try {
        got = filledArea(contours(fillRule, ring));
      } catch (error) {
        failures += 1;
        if (firstFailure.length < 5) {
          firstFailure.push(
            `trial ${String(trial)} (${fillRule}) refused: ${String((error as Error).message).slice(0, 120)} points ${JSON.stringify(ring)}`,
          );
        }
        continue;
      }
      if (Math.abs(got - want) > 1e-6) {
        failures += 1;
        if (firstFailure.length < 5) {
          firstFailure.push(
            `trial ${String(trial)} (${fillRule}) area ${String(got)} vs oracle ${String(want)} points ${JSON.stringify(ring)}`,
          );
        }
      }
    }
    expect(
      failures,
      `${String(failures)} of 200 seeded polygons disagree with the scanline oracle`,
    ).toBe(0);
    expect(firstFailure).toHaveLength(0);
  });
});

/**
 * A regular `n`-gon of circumradius 10, each vertex's radius chosen by
 * `radius` — `() => 10` is a convex ring, `i % 2 === 0 ? 10 : 5` a concave
 * sawtooth of the same vertex count.
 */
function regularRing(
  n: number,
  radius: (i: number) => number = () => 10,
): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < n; i += 1) {
    const angle = (2 * Math.PI * i) / n;
    points.push([radius(i) * Math.cos(angle), radius(i) * Math.sin(angle)]);
  }
  return points;
}

describe("large contour sweeps", () => {
  it("preserves crossing, shared-edge and point contact areas under both fill rules", () => {
    // A disjoint contour moves each pair past the 256-vertex sweep threshold.
    const ring = regularRing(256);
    const area = filledArea(contour("nonzero", ring));
    const square: [number, number][] = [
      [20, 0],
      [24, 0],
      [24, 4],
      [20, 4],
    ];
    for (const rule of ["nonzero", "even-odd"] as const) {
      const path = () => addContour(contour(rule, ring), square);
      const crossing = addContour(path(), [
        [22, 2],
        [26, 2],
        [26, 6],
        [22, 6],
      ]);
      expect(filledArea(crossing) - area).toBeCloseTo(
        rule === "nonzero" ? 28 : 24,
        7,
      );
      const edge = addContour(path(), [
        [21, 4],
        [23, 4],
        [23, 6],
        [21, 6],
      ]);
      expect(filledArea(edge) - area).toBeCloseTo(20, 7);
      const tip = addContour(path(), [
        [22, 4],
        [23, 6],
        [21, 6],
      ]);
      expect(filledArea(tip) - area).toBeCloseTo(18, 7);
    }
  });
});

describe("challenger — complexity of the fill pipeline (#1413b target 5, #1516)", () => {
  // These guards used to be wall-clock budgets ("convex 2000-gon within
  // 100 ms"). A shared CI runner is not a repeatable instrument — the same code
  // measured 110 ms on one run and 165 ms on another (#1513, #1515, #1516) —
  // so they now assert on the operation counts the budgets were really about,
  // read from the internal `measureFillRingsWork` probe. Counts are integers,
  // identical on every host, with no timing in the assertion.

  it("keeps endpoint contacts in input order when sweeping shuffled intervals", () => {
    // A permutation of 128 consecutive unit intervals. Reverse alternate
    // edges and include a long span so one row needs a full column sort.
    const edges = Array.from({ length: 128 }, (_, i) => {
      const y = (i * 37) % 128;
      return i % 2 ? { ay: y + 1, by: y } : { ay: y, by: y + 1 };
    });
    edges.unshift({ ay: 125, by: 2 });
    const low = (i: number) => Math.min(edges[i].ay, edges[i].by);
    const high = (i: number) => Math.max(edges[i].ay, edges[i].by);
    const indices = edges.map((_, i) => i);
    const expected = indices.map((i) =>
      indices.filter((j) => j > i && high(i) >= low(j) && high(j) >= low(i)),
    );
    const byLower = indices.slice().sort((i, j) => low(i) - low(j) || i - j);
    expect(scanlineCandidates(edges, byLower)).toEqual(expected);
  });

  it("uses the direct scan for small or densely overlapping sets", () => {
    const edges = Array.from({ length: 128 }, () => ({ ay: 0, by: 1 }));
    const indices = edges.map((_, i) => i);
    expect(
      scanlineCandidates(edges.slice(0, 3), indices.slice(0, 3)),
    ).toBeUndefined();
    expect(scanlineCandidates(edges, indices)).toBeUndefined();
  });

  it("retains overlapping spans, gaps and logical charges in a dense integer star", () => {
    const points: OracleRing = [
      [10, 0],
      [9, 4],
      [7, 7],
      [4, 9],
      [0, 10],
      [-4, 9],
      [-7, 7],
      [-9, 4],
      [-10, 0],
      [-9, -4],
      [-7, -7],
      [-4, -9],
      [0, -10],
      [4, -9],
      [7, -7],
      [9, -4],
    ];
    const ring = points.map((_, i) => points[(7 * i) % points.length]);
    for (const rule of ["nonzero", "even-odd"] as const) {
      const path = contours(rule, ring);
      const { result, work } = measureFillRingsWork(() => path.fillRings());
      expect(filledArea(path)).toBeCloseTo(scanlineFillArea([ring], rule), 6);
      // Counts recorded at 6087dff, before skipping covered spans.
      expect(work.pairChecks).toBe(378);
      expect(result).toHaveLength(rule === "nonzero" ? 1 : 49);
      expect(work.bandEdges).toBe(rule === "nonzero" ? 160 : 720);
      expect(work.tileOps).toBe(rule === "nonzero" ? 127 : 1959);
    }
  });

  it("fills a 200-vertex self-crossing star through the arrangement pass", () => {
    // A regular 200-gon visited in step-97 order: every edge crosses many
    // others, so the arrangement runs at full size rather than the nesting pass.
    const raw = regularRing(200);
    const ring = raw.map((_, i): [number, number] => raw[(i * 97) % 200]);
    const path = contours("nonzero", ring);
    const { result: regions, work } = measureFillRingsWork(() =>
      path.fillRings(),
    );
    const area = filledArea(path);
    // The oracle is the same scanline integration; the star's fill must be
    // right as well as bounded — a dropped piece would show here.
    expect(area).toBeCloseTo(scanlineFillArea([ring], "nonzero"), 6);
    expect(regions).toHaveLength(1);
    // The arrangement pass is the crossing one: it compares edge pairs and
    // recomputes a band's winding. A star that took the nesting fast path would
    // report zero of both and be wrong about the fill.
    expect(work.pairChecks).toBeGreaterThan(0);
    expect(work.bandEdges).toBeGreaterThan(0);
    expect(work.tileOps).toBeGreaterThan(0);
    // One ring of 200 vertices: flattening and the convexity test are linear,
    // so the input-size counters stay inside a linear constant of `n`. A
    // quadratic pass at this size would be 4·10⁴, far past the bound.
    expect(work.points).toBeLessThanOrEqual(8 * 200);
    expect(work.corners).toBeLessThanOrEqual(8 * 200);
    expect(work.predicates).toBeLessThanOrEqual(8 * 200);
  });

  it("keeps the convex fast path — no quadratic crossing scan", () => {
    // The convex fast path exists to skip `contoursCross`'s pairwise self-scan.
    // That scan is Θ(n²) over one ring's own edges, so at n and 4n it would grow
    // by ~16×; nothing about it is linear.
    const small = measureFillRingsWork(() =>
      contours("nonzero", regularRing(500)).fillRings(),
    );
    const large = measureFillRingsWork(() =>
      contours("nonzero", regularRing(2000)).fillRings(),
    );
    expect(small.result).toHaveLength(1);
    expect(large.result).toHaveLength(1);

    // Exactly zero: a convex ring with no overlapping neighbour never enters
    // the crossing scan at all. Any regression that drops the fast path — or
    // that makes `isRingConvex` mis-reject a regular polygon — turns this
    // non-zero. (Proved by mutation: see the PR body.)
    expect(small.work.pairChecks).toBe(0);
    expect(large.work.pairChecks).toBe(0);
    // ...and the arrangement's y-band sweep must not run either, which is what
    // separates "skipped the scan" from "entered the arrangement cheaply".
    expect(small.work.bandEdges).toBe(0);
    expect(large.work.bandEdges).toBe(0);

    // The convexity test and the winding probes are linear per ring: 4× the
    // vertices → exactly 4× the count (500 + 500 → 2000 + 2000). Counts are
    // deterministic, so the ratio is pinned at 4, not a slack window. Bound
    // 4.5× is the ceiling that still fails a sparse quadratic (one tick per
    // 512 pairs on this pair of sizes lands ≈ 6.3×) while true linear is 4×.
    const linearSmall = small.work.corners + small.work.predicates;
    const linearLarge = large.work.corners + large.work.predicates;
    expect(small.work.corners).toBe(500);
    expect(large.work.corners).toBe(2000);
    expect(small.work.predicates).toBe(500);
    expect(large.work.predicates).toBe(2000);
    expect(linearLarge).toBe(linearSmall * 4);
    expect(linearLarge / linearSmall).toBeLessThanOrEqual(4.5);
    // Flattening is linear too, and is counted separately from the ring probes.
    expect(large.work.points).toBeLessThanOrEqual(4 * 2000 + 8);
    const flattenSmall = small.work.points;
    expect(large.work.points / flattenSmall).toBeLessThanOrEqual(4.5);
  });

  it.each([64, 65, 129, 130, 131])(
    "keeps the closing crossing and pair order at %i vertices",
    (n) => {
      // The only crossing is between x = 6 and the closing edge (10,2)→(0,0).
      // Its last block starts entirely on x = 10, so it must include vertex
      // zero in its bounds even if only one edge remains in the block.
      const path = new Path()
        .moveTo(0, 0)
        .lineTo(6, 0)
        .lineTo(6, 4)
        .lineTo(10, 4);
      for (let i = 1; i <= n - 4; i++) path.lineTo(10, 4 - (2 * i) / (n - 4));
      path.close();
      const { result, work } = measureFillRingsWork(() => path.fillRings());
      expect(
        result.map(({ outline }) => outline.map(({ x, y }) => [x, y])),
      ).toEqual([
        [
          [6, 1.2],
          [10, 2],
          [10, 4],
          [6, 4],
        ],
        [
          [6, 1.2],
          [0, 0],
          [6, 0],
        ],
      ]);
      // n² vertex checks, then two edge rows up to the first hit. The
      // arrangement compares the n−2 non-horizontal edges pairwise.
      expect(work.pairChecks).toBe(
        n * n + (n - 1) + (n - 2) + ((n - 2) * (n - 3)) / 2,
      );
      expect(work.predicates).toBe(8);
    },
  );

  it("charges all pairs across differently sized nested contours", () => {
    const outer = regularRing(257);
    const inner = regularRing(67, () => 3);
    const { result, work } = measureFillRingsWork(() =>
      contours("even-odd", outer, inner).fillRings(),
    );
    expect(result).toHaveLength(1);
    expect(result[0].outline).toHaveLength(outer.length);
    expect(result[0].holes[0]).toHaveLength(inner.length);
    // Both vertex and edge passes, in both directions. Convex rings skip themselves.
    expect(work.pairChecks).toBe(4 * outer.length * inner.length);
    expect(work.bandEdges).toBe(0);
  });

  it("pays the quadratic crossing scan for a same-size concave ring", () => {
    // The complement of the test above, so the convex check cannot be vacuous:
    // the sawtooth is *not* convex, so `contoursCross` runs and compares the
    // ring's own edge pairs. If the convexity test started accepting every ring
    // — the failure the old wall-clock ratio caught — this count would collapse
    // to zero alongside the convex one and this test would fail.
    const { work } = measureFillRingsWork(() =>
      contours(
        "nonzero",
        regularRing(2000, (i) => (i % 2 === 0 ? 10 : 5)),
      ).fillRings(),
    );
    // One ring pays for all n² point–edge pairs and n·(n−1)/2 edge pairs.
    expect(work.pairChecks).toBe(2000 ** 2 + (2000 * 1999) / 2);
    // And its corner loop returns early on the first turn reversal, so the
    // convexity test itself is *not* what makes this input expensive.
    expect(work.corners).toBeLessThan(10);
  });

  it("scans a concave ring quadratically and a convex one not at all", () => {
    // The n → 4n growth the wall-clock budget used to stand in for, in the
    // deterministic form: the concave crossing scan is Θ(n²) — 16× from n to 4n
    // — while the convex fast path stays off it entirely. A ratio bound of 8
    // passes linear-or-n·log n (≈4–4.4× here) and fails a quadratic outright.
    const concaveRatio = (): number => {
      const small = measureFillRingsWork(() =>
        contours(
          "nonzero",
          regularRing(250, (i) => (i % 2 === 0 ? 10 : 5)),
        ).fillRings(),
      ).work.pairChecks;
      const large = measureFillRingsWork(() =>
        contours(
          "nonzero",
          regularRing(1000, (i) => (i % 2 === 0 ? 10 : 5)),
        ).fillRings(),
      ).work.pairChecks;
      return large / small;
    };
    // 4n multiplies the pair count by about 16: (4n)(4n−1) / (n)(n−1).
    expect(concaveRatio()).toBeGreaterThan(8);

    const convexPairs = (n: number): number =>
      measureFillRingsWork(() =>
        contours("nonzero", regularRing(n)).fillRings(),
      ).work.pairChecks;
    expect(convexPairs(250)).toBe(0);
    expect(convexPairs(1000)).toBe(0);
  });

  it("does clearly more work on a same-size concave ring than on a convex one", () => {
    // The `concaveMs > convexMs * 3` discrimination the original guard carried,
    // in operations. It is stated twice, against two honest totals, because the
    // two answer different questions:
    //
    // 1. `ringWork` — the work the convex fast path governs. A convex ring pays
    //    one corner and one winding probe per vertex and **zero** crossing
    //    pairs; a concave ring pays the Θ(n²) scan. This is the ratio the old
    //    guard was reaching for, and it is enormous because zero is a floor.
    // 2. `total` — everything `fillRings` does, including the repeated-vertex
    //    pre-pass both inputs share. That is what a wall clock actually
    //    measured, so this ratio is the like-for-like replacement for
    //    `concaveMs / convexMs > 3`, and it clears 3 with the real shared cost
    //    included rather than by ignoring it.
    const n = 2000;
    const convex = measureFillRingsWork(() =>
      contours("nonzero", regularRing(n)).fillRings(),
    ).work;
    const concave = measureFillRingsWork(() =>
      contours(
        "nonzero",
        regularRing(n, (i) => (i % 2 === 0 ? 10 : 5)),
      ).fillRings(),
    ).work;

    // The convex fast path's governed work: linear, and off the scan entirely.
    const convexRingWork =
      convex.corners + convex.pairChecks + convex.predicates;
    const concaveRingWork =
      concave.corners + concave.pairChecks + concave.predicates;
    expect(convex.pairChecks).toBe(0);
    expect(concave.pairChecks).toBeGreaterThan(1_000_000);
    // Far past the original 3× — the scan is 1 500× the fast path's own work.
    expect(concaveRingWork / convexRingWork).toBeGreaterThan(3);
    expect(concaveRingWork / convexRingWork).toBeGreaterThan(100);

    // Like-for-like with the old millisecond ratio: every counted operation of
    // both fills, the shared pre-pass included, still clears 3×.
    const convexTotal =
      convex.points +
      convex.vertexPairs +
      convex.retraceChecks +
      convex.ringPairChecks +
      convex.corners +
      convex.pairChecks +
      convex.predicates +
      convex.bandEdges +
      convex.tileOps;
    const concaveTotal =
      concave.points +
      concave.vertexPairs +
      concave.retraceChecks +
      concave.ringPairChecks +
      concave.corners +
      concave.pairChecks +
      concave.predicates +
      concave.bandEdges +
      concave.tileOps;
    expect(concaveTotal).toBeGreaterThan(convexTotal * 3);

    // Both fills produce one region from the same ring, so the extra work is
    // the crossing scan and not a different answer: neither entered the y-band
    // arrangement, and each area is the one the scanline oracle integrates.
    expect(convex.bandEdges).toBe(0);
    expect(concave.bandEdges).toBe(0);
    const convexRing = regularRing(n);
    expect(filledArea(contours("nonzero", convexRing))).toBeCloseTo(
      scanlineFillArea([convexRing], "nonzero"),
      6,
    );
    expect(
      filledArea(
        contours(
          "nonzero",
          regularRing(n, (i) => (i % 2 === 0 ? 10 : 5)),
        ),
      ),
    ).toBeCloseTo(
      scanlineFillArea(
        [regularRing(n, (i) => (i % 2 === 0 ? 10 : 5))],
        "nonzero",
      ),
      6,
    );
  });

  it("arms one probe at a time and disarms it after a throw", () => {
    // The probe is process-wide, so a nested measurement would attribute one
    // fill's work to another. It refuses instead, and it disarms even when the
    // measured call throws — otherwise a failing assertion would leave every
    // later test counting against a discarded record.
    expect(() =>
      measureFillRingsWork(() =>
        measureFillRingsWork(() => contours("nonzero", regularRing(8))),
      ),
    ).toThrow(/already armed/u);

    expect(() =>
      measureFillRingsWork(() => {
        throw new Error("measured fill failed");
      }),
    ).toThrow(/measured fill failed/u);

    // A fresh measurement still works, and counts only its own fill.
    const { result, work } = measureFillRingsWork(() =>
      contours("nonzero", regularRing(8)).fillRings(),
    );
    expect(result).toHaveLength(1);
    expect(work.corners).toBe(8);
    expect(work.pairChecks).toBe(0);
  });

  it("replaces the wall-clock budgets this file used to carry", () => {
    // The defect #1516 fixed was a wall-clock budget; this scan is the guard
    // against reintroducing one anywhere in this file. The needles are
    // assembled from pieces so the assertion cannot match its own source.
    const source = readFileSync(
      new URL("./path-bowtie.test.ts", import.meta.url),
      "utf8",
    );
    const banned = [
      "performanc" + "e.now",
      "Date.no" + "w",
      "hrtim" + "e",
      "process.hrtim" + "e",
    ];
    for (const needle of banned) {
      expect(source.includes(needle), `banned timing API: ${needle}`).toBe(
        false,
      );
    }
  });
});

describe("challenger — the fill-work probe itself (#1516)", () => {
  it("counts a repeated measurement identically and never accumulates", () => {
    const first = measureFillRingsWork(() =>
      contours("nonzero", regularRing(500)).fillRings(),
    ).work;
    const second = measureFillRingsWork(() =>
      contours("nonzero", regularRing(500)).fillRings(),
    ).work;
    // The PR's core claim: the counters are integers, identical on every run.
    // A counter that accumulated across measurements, or that memoized its way
    // to a cheaper second fill, would show here first.
    expect(second).toEqual(first);
    expect(second.pairChecks).toBe(0);
    expect(second.corners).toBe(500);
  });

  it("keeps the outer probe armed and correct across a nested refusal", () => {
    // The nested refusal throws *before* arming, so the outer measurement must
    // survive it with its record intact — not disarmed, not reset to zero.
    const { work } = measureFillRingsWork(() => {
      expect(() =>
        measureFillRingsWork(() => contours("nonzero", regularRing(8))),
      ).toThrow(/already armed/u);
      return contours("nonzero", regularRing(16)).fillRings();
    });
    expect(work.corners).toBe(16);
    expect(work.pairChecks).toBe(0);
  });

  it("starts every measurement from zero even when the previous one threw mid-count", () => {
    // A throw *after* the counters have ticked is the case the `finally` exists
    // for: the aborted record must be discarded, not merged into the next one.
    expect(() =>
      measureFillRingsWork(() => {
        contours("nonzero", regularRing(64)).fillRings();
        throw new Error("measured fill aborted after counting");
      }),
    ).toThrow(/aborted after counting/u);
    const { work } = measureFillRingsWork(() =>
      contours("nonzero", regularRing(8)).fillRings(),
    );
    expect(work.corners).toBe(8);
    expect(work.pairChecks).toBe(0);
  });

  it("stays behind the package barrel and out of the exports map", () => {
    // The probe is internal test instrumentation; nothing outside the package
    // may reach it. The barrel must not re-export it and the package manifest
    // must not expose a deep path to it.
    const exported = Object.keys(geometryPublicApi);
    expect(exported).not.toContain("measureFillRingsWork");
    expect(exported.filter((name) => name.startsWith("countFill"))).toEqual([]);
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { exports: Record<string, unknown> };
    expect(JSON.stringify(manifest.exports)).not.toContain("fill-work");
  });

  it("keeps the original split for indexed-size rings that revisit a signed zero", () => {
    const ring: [number, number][] = [];
    for (const sign of [1, -1]) {
      for (let i = 0; i < 128; i += 1) ring.push([sign * i, 0]);
      ring.push([sign * 127, sign], [0, sign]);
    }
    ring.push(...ring.splice(0, 129));
    const { result, work } = measureFillRingsWork(() =>
      contours("nonzero", ring).fillRings(),
    );
    expect(result).toHaveLength(2);
    expect(work.indexedVertices).toBe(0);
    expect(work.vertexPairs).toBe(2 * (259 + 130) + 130 * 129);
    ring.push(...ring.splice(0, 130));
    expect(contours("nonzero", ring).fillRings()).toHaveLength(2);
  });

  it("splits by first occurrence when a nested corner is revisited sooner", () => {
    // Three rectangles sharing successive corners. Vertex 514 repeats at
    // 518, but the original pair walk reaches (256, 520) before (514, 518).
    const ring: [number, number][] = [];
    for (let x = 0; x <= 256; x += 1) ring.push([x, 0]);
    for (let y = 1; y <= 257; y += 1) ring.push([256, -y]);
    ring.push(
      [257, -257],
      [257, -258],
      [258, -258],
      [258, -257],
      [257, -257],
      [257, 0],
      [256, 0],
      [256, 1],
      [0, 1],
    );
    for (const rule of ["nonzero", "even-odd"] as const) {
      const { result, work } = measureFillRingsWork(() =>
        contours(rule, ring).fillRings(),
      );
      expect(result.map(({ outline }) => [outline.length, outline[0]])).toEqual(
        [
          [259, { x: 0, y: 0 }],
          [260, { x: 256, y: 0 }],
          [4, { x: 257, y: -257 }],
        ],
      );
      // Both preflight passes and the searches in each nested subring.
      expect(work.vertexPairs).toBe(304_304);
    }
  });

  it("retains the fill limit when distinct pairs are charged together", () => {
    const path = contours("nonzero", regularRing(32_768));
    expect(() => path.fillRings()).toThrow(GeometryWorkLimitError);
  });

  it("indexes distinct vertices once and preserves the simple ring pair charge", () => {
    const n = 500;
    const exact = (n * (n - 1)) / 2;
    const convex = measureFillRingsWork(() =>
      contours("nonzero", regularRing(n)).fillRings(),
    ).work;
    const concave = measureFillRingsWork(() =>
      contours(
        "nonzero",
        regularRing(n, (i) => (i % 2 === 0 ? 10 : 5)),
      ).fillRings(),
    ).work;
    expect(convex.indexedVertices).toBe(n);
    expect(concave.indexedVertices).toBe(n);
    expect(convex.vertexPairs).toBe(exact);
    expect(concave.vertexPairs).toBe(exact);
  });

  it("windows the convex ring's linear counters absolutely, not only as a ratio", () => {
    // The growth test above bounds `corners + predicates` at 4.5× from n to 4n.
    // A sparse quadratic tick (one per 512 vertex pairs) lands ≈ 5.3× and fails
    // that bound; the absolute window below pins the governed linear counters
    // directly. The
    // absolute window closes it: one corner and one winding probe per vertex
    // is the whole convex fast path today; twice that is still linear, more
    // is not.
    const n = 2000;
    const { work } = measureFillRingsWork(() =>
      contours("nonzero", regularRing(n)).fillRings(),
    );
    expect(work.corners).toBeGreaterThanOrEqual(n);
    expect(work.corners).toBeLessThanOrEqual(2 * n);
    expect(work.predicates).toBeGreaterThanOrEqual(n);
    expect(work.predicates).toBeLessThanOrEqual(2 * n);
    expect(work.points).toBeLessThanOrEqual(4 * n);
    expect(work.pairChecks).toBe(0);
  });

  it("gives a clockwise convex ring the fast path and a clockwise concave ring the scan", () => {
    // The fast path must not quietly depend on the authored winding: a convex
    // ring traced clockwise has turning number −1 and still cannot cross
    // itself, and a concave one owes the pairwise scan in either direction.
    const clockwise = (n: number): [number, number][] =>
      [...regularRing(n)].reverse();
    const clockwiseSawtooth = (n: number): [number, number][] =>
      [...regularRing(n, (i) => (i % 2 === 0 ? 10 : 5))].reverse();
    const convex = measureFillRingsWork(() =>
      contours("nonzero", clockwise(500)).fillRings(),
    );
    expect(convex.result).toHaveLength(1);
    expect(convex.work.pairChecks).toBe(0);
    expect(convex.work.bandEdges).toBe(0);
    expect(convex.work.corners).toBe(500);
    const concave = measureFillRingsWork(() =>
      contours("nonzero", clockwiseSawtooth(500)).fillRings(),
    );
    expect(concave.work.pairChecks).toBeGreaterThan(0);
    // And the orientation change must not change the answer.
    expect(filledArea(contours("nonzero", clockwise(500)))).toBeCloseTo(
      scanlineFillArea([clockwise(500)], "nonzero"),
      6,
    );
    expect(filledArea(contours("nonzero", clockwiseSawtooth(500)))).toBeCloseTo(
      scanlineFillArea([clockwiseSawtooth(500)], "nonzero"),
      6,
    );
  });

  it("pays the inter-ring scan for nested convex rings and none for disjoint ones", () => {
    // The `convex` skip in `contoursCross` is per ring *and self only*: a
    // convex ring still compares its edges against other rings whose bounds
    // overlap, because two convex rings can cross each other. A regression
    // that skipped every pair touched by a convex ring would misroute real
    // crossings to the nesting pass — this count is what catches it.
    const nested = measureFillRingsWork(() =>
      contours(
        "nonzero",
        [
          [-4, -4],
          [4, -4],
          [4, 4],
          [-4, 4],
        ],
        [
          [-2, -2],
          [2, -2],
          [2, 2],
          [-2, 2],
        ],
      ).fillRings(),
    );
    expect(nested.result).toHaveLength(1);
    expect(nested.work.pairChecks).toBeGreaterThan(0);
    expect(nested.work.bandEdges).toBe(0);
    const disjoint = measureFillRingsWork(() =>
      contours(
        "nonzero",
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        [
          [5, 5],
          [6, 5],
          [6, 6],
          [5, 6],
        ],
      ).fillRings(),
    );
    expect(disjoint.result).toHaveLength(2);
    expect(disjoint.work.pairChecks).toBe(0);
    expect(disjoint.work.bandEdges).toBe(0);
  });

  it("pins retrace decomposition ticks on a convex ring", () => {
    // `decomposeRetracedLaps` runs on every ring before convexity is known.
    // These exact counts catch an extra ticked loop in that function (mutation-
    // proven: an unticked Θ(n²) injection there still evades counts, which is
    // why every loop in the function increments `retraceChecks`).
    const at = (n: number): number =>
      measureFillRingsWork(() =>
        contours("nonzero", regularRing(n)).fillRings(),
      ).work.retraceChecks;
    expect(at(500)).toBe(261);
    expect(at(2000)).toBe(1019);
    expect(at(2000) / at(500)).toBeLessThanOrEqual(4.5);
  });

  it("counts recursive repeated-vertex scans on a shared-corner contour", () => {
    const ring: OracleRing = [
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
      [2, 2],
      [1, 2],
      [1, 1],
      [0, 1],
    ];
    const { work } = measureFillRingsWork(() =>
      contours("nonzero", ring).fillRings(),
    );
    // First pairwise scan finds [1,1] at indices 2 and 6 after 17 compares
    // (7+6+4), then the pending walk repeats that 17 on the same ring and
    // pays 6+6 on the two 4-vertex pieces: 17+17+6+6 = 46.
    expect(work.vertexPairs).toBe(46);
  });

  it("grows ringPairChecks with the square of the ring count", () => {
    const manyDisjoint = (count: number): Path => {
      const rings: OracleRing[] = [];
      for (let i = 0; i < count; i += 1) {
        const x = (i % 10) * 5;
        const y = Math.floor(i / 10) * 5;
        rings.push([
          [x, y],
          [x + 1, y],
          [x + 1, y + 1],
          [x, y + 1],
        ]);
      }
      return contours("nonzero", ...rings);
    };
    const ten = measureFillRingsWork(() => manyDisjoint(10).fillRings()).work;
    const forty = measureFillRingsWork(() => manyDisjoint(40).fillRings()).work;
    expect(ten.ringPairChecks).toBe(64);
    expect(forty.ringPairChecks).toBe(916);
    expect(forty.ringPairChecks / ten.ringPairChecks).toBeGreaterThan(8);
  });

  it("ticks dissolve and tile rebuild on a crossing star", () => {
    const raw = regularRing(200);
    const ring = raw.map((_, i): [number, number] => raw[(i * 97) % 200]);
    const { work } = measureFillRingsWork(() =>
      contours("nonzero", ring).fillRings(),
    );
    expect(work.bandEdges).toBeGreaterThan(0);
    expect(work.tileOps).toBeGreaterThan(1000);
  });

  it("restores the 3× concave-vs-convex discrimination at a second size", () => {
    // The like-for-like replacement for `concaveMs > convexMs * 3` is asserted
    // at n = 2000 above; a second size keeps the restored ratio from being a
    // single-point coincidence tuned to one input.
    for (const n of [500, 1000]) {
      const convex = measureFillRingsWork(() =>
        contours("nonzero", regularRing(n)).fillRings(),
      ).work;
      const concave = measureFillRingsWork(() =>
        contours(
          "nonzero",
          regularRing(n, (i) => (i % 2 === 0 ? 10 : 5)),
        ).fillRings(),
      ).work;
      const total = (w: typeof convex): number =>
        w.points +
        w.vertexPairs +
        w.retraceChecks +
        w.ringPairChecks +
        w.corners +
        w.pairChecks +
        w.predicates +
        w.bandEdges +
        w.tileOps;
      expect(concave.pairChecks, `n = ${n}`).toBeGreaterThan(0);
      expect(convex.pairChecks, `n = ${n}`).toBe(0);
      expect(total(concave) / total(convex), `n = ${n}`).toBeGreaterThan(3);
    }
  });
});

it("retains translated rings and holes through winding classification and triangulation", () => {
  for (const x of [1e8, -1e8]) {
    const square = (a: number, b: number): OracleRing => [
      [x + a, x + a],
      [x + b, x + a],
      [x + b, x + b],
      [x + a, x + b],
    ];
    const outer = square(0, 3);
    const inner = square(1, 2);
    const points = inner.map(([x, y]) => ({ x, y }));
    expect(signedContourArea(points)).toBe(1);
    expect(signedContourArea(points.reverse())).toBe(-1);
    expect(filledArea(contours("nonzero", inner))).toBe(1);
    expect(filledArea(contours("nonzero", outer, inner))).toBe(9);
    expect(filledArea(contours("nonzero", outer, [...inner].reverse()))).toBe(
      8,
    );
    expect(filledArea(contours("even-odd", outer, inner))).toBe(8);
  }
});
