/**
 * `Path.fillRings` complexity and cost by input size (§51 fill rules, §52
 * tessellation input; §92's *"CPU time"* metric, §86's zero-row caveat).
 *
 * ```sh
 * bun run build          # this script imports the built dist, not src
 * node benchmarks/fill-rings.mjs
 * ```
 *
 * ## Why this script exists
 *
 * The fill pass had exactly one scaling guard and it was a wall-clock budget in
 * a unit test — `fillRings` on a convex 2000-gon "within 100 ms". That guard
 * flaked on shared CI runners (#1513, #1515, #1516) because a duration on a
 * shared host measures the host, and it was also measuring the wrong thing: the
 * pass it was meant to protect is the *convexity fast path*, which is about
 * **which loop runs**, not about how long a loop takes.
 *
 * The unit test now asserts on operation counts through the internal
 * `measureFillRingsWork` probe (deterministic, integer, identical on every
 * host). This script is the other half of that split, and the half a wall clock
 * is actually good for: **absolute cost and real scaling on this machine**,
 * recorded for a reader. It asserts on counts, never on time.
 *
 * The internal `fill-work` module is imported by path, not by the package
 * barrel, so this script reaches it the same way the test does. That is
 * deliberate: the probe is not public API and must not become one.
 *
 * ## The two rows per input
 *
 * | row       | input                                                     | expected path |
 * | --------- | --------------------------------------------------------- | ------------- |
 * | `convex`  | a regular n-gon                                            | nesting pass, no crossing scan |
 * | `concave` | a sawtooth star of n vertices, alternating radius 10 and 5 | crossing scan, Θ(n²) |
 * | `star`    | a regular n-gon visited in a coprime step order             | arrangement pass, all edges crossing |
 *
 * The `convex` row's crossing-pair count is **asserted to be zero** — that is
 * the fast path, stated as a count rather than as a duration. The `concave` and
 * `star` rows assert it is non-zero, so the zero above cannot pass vacuously.
 *
 * ## What the timing says, and what it does not
 *
 * The `milliseconds` column is a real wall-clock measurement of this host, and
 * on this host the convex row is **quadratic in wall-clock** even though the
 * crossing scan is skipped — the repeated-vertex pre-pass
 * (`splitInputRingAtRepeatedVertices`) compares every vertex pair before the
 * convexity question is asked. That is recorded here as a finding, not fixed
 * here: it is a separate performance issue and changing it is out of scope for
 * a test-determinism fix. The `vertexPairs` column is the count that explains
 * it, and it is the same for a convex and a concave input of the same size.
 *
 * Nothing in CI runs this script and nothing asserts on any number below.
 */
import { Path } from "@fourjs/geometry";

import {
  MEASUREMENT_NOTE,
  hostLines,
  hostRecord,
  keepAlive,
  keepAliveTotal,
  measure,
  printReport,
  round,
  summarize,
  summaryFields,
  writeResult,
} from "./harness.mjs";

// The internal probe. Not exported from `@fourjs/geometry`'s barrel by design;
// reached by its module path the same way `tests/path-bowtie.test.ts` does.
import { measureFillRingsWork } from "../packages/geometry/dist/fill-work.js";

/** Input sizes. Powers of two so the doubling column is exact. */
const SIZES = [250, 500, 1000, 2000, 4000];

/** Unmeasured fills first, so the reported numbers are steady-state. */
const WARMUP_ITERATIONS = 3;

/** Measured fills per size per row. The concave row is the slow one. */
const MEASURED_ITERATIONS = 10;

/** Decimals for the per-fill millisecond statistics. */
const MS_DIGITS = 3;

/** A regular n-gon of circumradius 10, each vertex radius from `radius`. */
function regularRing(n, radius = (_index) => 10) {
  const path = new Path({ fillRule: "nonzero" });
  for (let i = 0; i < n; i += 1) {
    const angle = (2 * Math.PI * i) / n;
    const r = radius(i);
    if (i === 0) path.moveTo(r * Math.cos(angle), r * Math.sin(angle));
    else path.lineTo(r * Math.cos(angle), r * Math.sin(angle));
  }
  return path.close();
}

/** The same polygon visited in step-`step` order, so its edges cross. */
function starRing(n, step) {
  const raw = [];
  for (let i = 0; i < n; i += 1) {
    const angle = (2 * Math.PI * i) / n;
    raw.push([10 * Math.cos(angle), 10 * Math.sin(angle)]);
  }
  const path = new Path({ fillRule: "nonzero" });
  for (let i = 0; i < n; i += 1) {
    const [x, y] = raw[(i * step) % n];
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  return path.close();
}

/**
 * The rows, each with the input its size builds and the assertion its counts
 * must satisfy. `step` is coprime with every size used, so the star visits
 * every vertex exactly once.
 */
const ROWS = [
  {
    row: "convex",
    what: "regular n-gon — the convexity fast path, crossing scan skipped",
    build: (n) => regularRing(n),
    expectCrossing: (work) => work.pairChecks === 0,
  },
  {
    row: "concave",
    what: "n-vertex sawtooth, radius 10 / 5 — not convex, self-scan runs",
    build: (n) => regularRing(n, (i) => (i % 2 === 0 ? 10 : 5)),
    expectCrossing: (work) => work.pairChecks > 0,
  },
  {
    row: "star",
    what: "regular n-gon in step-97 order — every edge crosses many others",
    build: (n) => starRing(n, 97),
    expectCrossing: (work) => work.pairChecks > 0 && work.bandEdges > 0,
  },
];

/**
 * Measures one row at one size: untimed counts, then timed fills.
 *
 * The counts come from a single untimed fill, because the counters are exact
 * and identical on every iteration — timing them would only add noise.
 */
function measureRow(spec, n) {
  const path = spec.build(n);
  const counted = measureFillRingsWork(() => path.fillRings());
  if (!spec.expectCrossing(counted.work)) {
    throw new Error(
      `fill-rings invalid (${spec.row}, n=${String(n)}): crossing counts ${JSON.stringify(counted.work)}`,
    );
  }
  if (counted.result.length === 0) {
    throw new Error(
      `fill-rings invalid (${spec.row}, n=${String(n)}): the fill produced no regions`,
    );
  }
  const { measured } = measure(
    () => {
      keepAlive(path.fillRings().length);
    },
    {
      warmupIterations: WARMUP_ITERATIONS,
      measuredIterations: MEASURED_ITERATIONS,
    },
  );
  const summary = summarize(measured);
  return {
    row: spec.row,
    what: spec.what,
    vertices: n,
    regions: counted.result.length,
    ...counted.work,
    ...summaryFields(summary, "Fill", MS_DIGITS),
    fillsPerSecond: round(1000 / summary.medianMs, 1),
  };
}

// --- the run -----------------------------------------------------------------

const rows = [];
for (const spec of ROWS) {
  for (const n of SIZES) {
    rows.push(measureRow(spec, n));
  }
}

/** `large / small` for one numeric field of two rows, or `null` on a zero base. */
function growth(small, large, field) {
  if (small[field] === 0) return null;
  return round(large[field] / small[field], 2);
}

/** The doubling summary: first and last size of each row. */
const scaling = ROWS.map((spec) => {
  const first = rows.find((row) => row.row === spec.row);
  const last = [...rows].reverse().find((row) => row.row === spec.row);
  return {
    row: spec.row,
    fromVertices: first.vertices,
    toVertices: last.vertices,
    sizeRatio: round(last.vertices / first.vertices, 2),
    medianMsGrowth: growth(first, last, "medianMsPerFill"),
    pairChecksGrowth: growth(first, last, "pairChecks"),
    vertexPairsGrowth: growth(first, last, "vertexPairs"),
  };
});

// --- the record --------------------------------------------------------------

const host = hostRecord();
const record = {
  _note: MEASUREMENT_NOTE,
  benchmark: "fill-rings",
  specification:
    "§51 (fill rules), §52 (tessellation input), §92 (CPU time); issue #1516",
  recordedAt: new Date().toISOString(),
  entryPoint: "Path.fillRings() from @fourjs/geometry",
  probeNote:
    "Counts come from the internal `fill-work` probe, reached by module path. It is not exported from the package barrel and is not public API.",
  assertNote:
    "The convex row asserts pairChecks === 0 (the fast path, as a count); the concave and star rows assert pairChecks > 0 so that zero cannot pass vacuously. Nothing here asserts on a duration.",
  prePassNote:
    "vertexPairs is the repeated-vertex pre-pass, Θ(n²) for every input including a convex ring. On this host it dominates the convex row's wall-clock, which is why that row is not linear in milliseconds even though its crossing scan is skipped.",
  iterations: {
    warmup: WARMUP_ITERATIONS,
    measured: MEASURED_ITERATIONS,
  },
  rows,
  scaling,
  keepAliveTotal: round(keepAliveTotal(), 6),
  ...host,
  hostCaveat:
    "CI container, shared host; the millisecond columns vary run to run by tens of percent. The count columns do not — they are exact, and they are what the unit test asserts on. §86 has no path-fill row, so no number here is a target verdict.",
};

const path = writeResult("fill-rings", record);

// --- the report --------------------------------------------------------------

const rowWidth = Math.max(...rows.map((entry) => entry.row.length));
printReport([
  "fourJS — Path.fillRings complexity and cost (§51, §52, §92; issue #1516)",
  `  per size                 ${MEASURED_ITERATIONS} measured fills, ${WARMUP_ITERATIONS} warm-up`,
  "",
  `  ${"row".padEnd(rowWidth)}  vertices  regions   pairChecks  vertexPairs  bandEdges   median ms   fills/s`,
  ...rows.map((entry) =>
    [
      `  ${entry.row.padEnd(rowWidth)}`,
      String(entry.vertices).padStart(10),
      String(entry.regions).padStart(8),
      String(entry.pairChecks).padStart(12),
      String(entry.vertexPairs).padStart(12),
      String(entry.bandEdges).padStart(10),
      entry.medianMsPerFill.toFixed(MS_DIGITS).padStart(11),
      entry.fillsPerSecond.toFixed(1).padStart(10),
    ].join(""),
  ),
  "",
  ...scaling.map(
    (entry) =>
      `  ${entry.row.padEnd(rowWidth)}  ×${String(entry.sizeRatio)} vertices → median ms ×${String(entry.medianMsGrowth)}, pair checks ${entry.pairChecksGrowth === null ? "n/a (zero at both sizes)" : `×${String(entry.pairChecksGrowth)}`}, vertex pairs ×${String(entry.vertexPairsGrowth)}`,
  ),
  "",
  "  asserted per row        convex: pairChecks === 0 (the fast path, as a count)",
  "                          concave, star: pairChecks > 0",
  "  not asserted            every millisecond above — recorded, never gated",
  "  pre-pass note           vertexPairs is Θ(n²) for any input, convex included: it explains why",
  "                          the convex row is not linear in wall-clock even though its scan is skipped",
  `  keep-alive fold         ${round(keepAliveTotal(), 6)} (proof the fills ran; not a checksum)`,
  "",
  ...hostLines(
    host,
    "shared CI container; the count columns are exact, the millisecond columns are not.",
  ),
  "",
  `  written                 ${path}`,
]);
