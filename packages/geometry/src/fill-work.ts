/**
 * Operation counting for {@link Path.fillRings} — internal test instrumentation
 * for the fill pipeline's complexity, never part of the public API.
 *
 * ## Why this exists
 *
 * The scaling guards in `tests/path-bowtie.test.ts` used to be wall-clock
 * budgets (`fillRings` on a 2000-gon "within 100 ms"). A shared CI runner is not
 * a repeatable instrument: the same code measured 110 ms on one run and 165 ms
 * on another while nothing about the algorithm had changed (#1513, #1515,
 * #1516). What those budgets were really guarding is a **complexity** property
 * of the fill pass, not a duration:
 *
 * - a convex ring must **skip** the pairwise self-scan in `contoursCross`, which
 *   is the Θ(n²) work the convex fast path exists for; and
 * - the work that does happen must not grow faster than the input.
 *
 * These counters measure exactly those two things, so the tests can assert on
 * integers that are identical on every host instead of on a clock.
 *
 * ## What is counted, and where
 *
 * | counter       | incremented at                                                       | growth |
 * | ------------- | -------------------------------------------------------------------- | ------ |
 * | `points`        | every flattened command and every ring point measured                 | Θ(n)   |
 * | `vertexPairs`   | logical vertex pairs charged by the repeated-vertex pre-pass            | Θ(n²) for simple rings |
 * | `retraceChecks` | every lap-size trial and point compare in `decomposeRetracedLaps`      | Θ(n²) per input ring |
 * | `ringPairChecks`| every ring–ring bounds overlap candidate in `overlappingRingPairs`     | Θ(r²) in ring count r |
 * | `corners`       | every corner `isRingConvex` examines                                  | Θ(n)   |
 * | `pairChecks`    | logical candidate pairs in `contoursCross` or `scanlineTiles`        | 0 on the convex fast path, Θ(n²) once the scan runs |
 * | `predicates`    | every orientation/intersection predicate evaluated                    | Θ(n) when the fast path holds |
 * | `bandEdges`     | every active edge visited while a y-band's winding is recomputed       | 0 unless the arrangement runs |
 * | `tileOps`       | hot loops in `dissolvePaintedTiles` and `tileRingsFromSegments`        | 0 unless the arrangement runs |
 *
 * `points` + `corners` + `predicates` is the work a convex ring is allowed to
 * do, and it must stay linear. `pairChecks` is the quadratic self-scan; a
 * convex ring with no overlapping neighbour reports **zero** of it. The two
 * are deliberately separate signals because they fail differently: losing the
 * fast path moves `pairChecks` off zero, while a regression *inside* the work
 * that always runs moves `predicates`.
 *
 * `vertexPairs` tracks the compatibility budget. A successful uniqueness
 * index charges all pairs in one step and records its size in `indexedVertices`.
 *
 * ## Cost when nothing is measuring
 *
 * Every tick is one comparison against a module-level probe that is `undefined`
 * in production and in any test that does not call
 * {@link measureFillRingsWork}. No allocation, no writes, one perfectly
 * predicted branch per counted site. The counters are deliberately **not**
 * exported from the package barrel (`index.ts`): nothing outside this package
 * may depend on them.
 *
 * The probe is module-level mutable state for the same reason
 * `@fourjs/math`'s allocation counter is: it is diagnostic, no simulation code
 * reads it, and it is not part of any determinism checksum (§33).
 */

import { GeometryWorkLimitError } from "./work-limit.js";

/** How much work one {@link measureFillRingsWork} call observed. */
export interface FillRingsWork {
  /** Flattened commands plus ring points measured. Linear in the input size. */
  points: number;
  /** Original pair budget, including bulk charges for unique vertices. */
  vertexPairs: number;
  /** Vertices proven distinct by an index instead of a pairwise scan. */
  indexedVertices: number;
  /** Lap-size trials and point compares in `decomposeRetracedLaps`. Θ(n²) per ring. */
  retraceChecks: number;
  /**
   * Ring–ring bounds overlap candidates in `overlappingRingPairs`. Θ(r²) in the
   * number of rings r (sweep-stopped, but still counted at every visit).
   */
  ringPairChecks: number;
  /** Corners examined by the convexity test. Linear in the ring size. */
  corners: number;
  /**
   * Logical candidate pairs charged by the crossing scan (`contoursCross`) or the
   * arrangement's crossing sweep (`scanlineTiles`). This is the Θ(n²) work the
   * convex fast path exists to skip.
   */
  pairChecks: number;
  /**
   * Orientation and intersection predicates evaluated: `strictlyInside`,
   * `properCrossing`, `collinearSegmentsOverlap` and one `windingNumber` step
   * per edge. Linear while the convex fast path holds.
   */
  predicates: number;
  /** Active edges visited while one y-band's winding was recomputed. */
  bandEdges: number;
  /**
   * Steps through `dissolvePaintedTiles` (cancel/stitch/nest) and
   * `tileRingsFromSegments` segment walks. Zero unless the arrangement runs.
   */
  tileOps: number;
}

/** The counters ticks write into, or `undefined` when nobody is measuring. */
let active: FillRingsWork | undefined;

/**
 * The most work one fill may do before it is refused (§85). A simple ring of
 * about 32,000 points stays below it. Steps of the scanline pass for crossing
 * contours cost more time each, so they count {@link SCANLINE_STEP_WORK} times.
 */
export const MAXIMUM_FILL_WORK = 2 ** 29;

const SCANLINE_STEP_WORK = 64;

let spent = 0;

/** Starts the count of one fill. */
export function resetFillWork(): void {
  spent = 0;
}

function spend(amount: number): void {
  spent += amount;
  if (spent > MAXIMUM_FILL_WORK) {
    throw new GeometryWorkLimitError(
      "The path has too many points or crossings to fill within the work limit (§85).",
    );
  }
}

/** One command was flattened, or one ring point was measured. */
export function countFillPoint(): void {
  if (active !== undefined) active.points += 1;
}

/** Preserve the existing work limit when a single index rules out all pairs. */
export function countIndexedRing(size: number): void {
  const pairs = (size * (size - 1)) / 2;
  spend(pairs);
  if (active !== undefined) {
    active.vertexPairs += pairs;
    active.indexedVertices += size;
  }
}

/** Charge the ordered search through the first repeated vertex, or all pairs. */
export function countFillVertexPair(count: number): void {
  if (active !== undefined) {
    active.vertexPairs += Math.min(
      count,
      Math.max(0, MAXIMUM_FILL_WORK - spent),
    );
  }
  spend(count);
}

/** One lap-size trial or point compare in `decomposeRetracedLaps`. */
export function countFillRetraceCheck(): void {
  spend(1);
  if (active !== undefined) active.retraceChecks += 1;
}

/** One ring–ring bounds overlap candidate in `overlappingRingPairs`. */
export function countFillRingPairCheck(): void {
  spend(1);
  if (active !== undefined) active.ringPairChecks += 1;
}

/** One corner was examined by the convexity test. */
export function countFillCorner(): void {
  spend(1);
  if (active !== undefined) active.corners += 1;
}

/** Charge one candidate pair, or a disjoint block ruled out by its bounds. */
export function countFillPairCheck(count = 1): void {
  if (active !== undefined) {
    // A probe that catches a work-limit error sees the same accepted prefix
    // as if each pair had been charged separately.
    active.pairChecks += Math.min(
      count,
      Math.max(0, MAXIMUM_FILL_WORK - spent),
    );
  }
  spend(count);
}

/** One geometric predicate was evaluated. */
export function countFillPredicate(): void {
  spend(1);
  if (active !== undefined) active.predicates += 1;
}

/** One active edge was visited while a y-band's winding was recomputed. */
export function countFillBandEdge(): void {
  spend(SCANLINE_STEP_WORK);
  if (active !== undefined) active.bandEdges += 1;
}

/** One hot-loop step in the arrangement dissolve / tile-rebuild tail. */
export function countFillTileOp(): void {
  spend(SCANLINE_STEP_WORK);
  if (active !== undefined) active.tileOps += 1;
}

/**
 * Runs `run` with the fill probes armed and reports what it counted.
 *
 * The probe is process-wide and not reentrant: a nested call would attribute
 * one fill's work to another, so it throws rather than reporting a number that
 * is quietly wrong. The probe is disarmed even when `run` throws, so a failing
 * assertion cannot leave the counters armed for the next test.
 *
 * Test instrumentation only — see the module header.
 */
export function measureFillRingsWork<T>(run: () => T): {
  readonly result: T;
  readonly work: FillRingsWork;
} {
  if (active !== undefined) {
    throw new Error(
      "measureFillRingsWork: a fill-work probe is already armed; measure one fill at a time.",
    );
  }
  const work: FillRingsWork = {
    points: 0,
    vertexPairs: 0,
    indexedVertices: 0,
    retraceChecks: 0,
    ringPairChecks: 0,
    corners: 0,
    pairChecks: 0,
    predicates: 0,
    bandEdges: 0,
    tileOps: 0,
  };
  active = work;
  try {
    return { result: run(), work };
  } finally {
    active = undefined;
  }
}
