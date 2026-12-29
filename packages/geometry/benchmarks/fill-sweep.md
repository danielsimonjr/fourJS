# Comparing path fill candidates

After `bun run build`, run `node packages/geometry/benchmarks/fill-sweep.mjs`
or use Bun. The script checks each result against the first fill, counts
logical work separately and reports a median over ten calls after three
warmups. For triangulation see the [indexed ear measurements](ear-filter.md).

## Earlier sweep at 07bcceb

The arrangement pass needs all intersections of non-horizontal edges.
A sweep ordered by the smaller endpoint y coordinate skips pairs whose
closed y intervals cannot meet. Keeping touching intervals matters for
vertices shared by multiple edges. Restoring the original pair order before
intersecting preserves the ordering of equal-height events.

At that revision the direct scan avoided index setup for fewer than
128 edges. The sweep fell back to the direct scan above eight pairs per edge
on average. The later implementation in `6087dff` stores actual intersections
in typed arrays and uses both coordinate bounds when scanning candidates.

## Observations

The table isolates the sweep against `674e60e`, with the original ear
clipper on both sides. Node 24.22.3 on shared Linux x64 ran the same
paths in alternating order. Each pair agreed on region coordinates,
order and work counts. The timings include all of `fillRings()`.

| Fixture                              | Logical pairs in both | Before (ms) | Sweep (ms) |
| ------------------------------------ | --------------------: | ----------: | ---------: |
| 4,000-vertex bowtie                  |            23,998,000 |       71.40 |      28.46 |
| Two overlapping 1,000-vertex circles |             4,190,312 |       54.18 |      36.35 |
| 200 vertices in step-97 order        |                59,902 |       36.03 |      39.95 |

The dense star took longer in this run and less time in another. A
1,000-vertex bowtie also showed no reliable gain. Use the counts to check
compatibility. Durations vary with host load.

## Repeated corners and dense crossings

A contour can visit corner A, visit B twice, then return to A. The original
pair scan splits at A first. For rings of at least 256 vertices the index
maps each coordinate to its first position. It keeps the smallest first
position among repeats and uses the earliest return to that position.
A 32,769-entry prefix is sufficient under the 2²⁹ work budget. Later vertices
still participate as possible matches for the prefix. For the winning pair
`(i, j)` in a ring of size `n`, the scan costs `i × (2n − i − 1) / 2 + j − i`
logical pairs. The input pays this cost twice, once for preflight and once
for the original first split. Subsequent rings pay once.

Many adjacent bands in a crossing star cover the same horizontal intervals.
A cursor skips earlier cuts ending at or before the next start plus the
snap tolerance. If the first remaining cut covers the entire interval with
the original tolerance, subtraction finishes there. Partial matches and
reversed traversal still use the ordered range index. This saves allocations
without removing intersection events or changing the winding rule.

The comparison against `6087dff` alternated that build with `2af8d43` on
shared Linux x64. Each ran five warmups and nine measured fills. The medians
include the work probe. Region coordinates, order and logical counts matched
within each runtime. A separate instrumented Node build counted calls to
`cuts.meeting` in `emitSpanBoundary`.

| Fixture                              | Vertex pairs | Logical crossing pairs | Cut queries before / after | Node 22.22.3 before / after (ms) | Bun 1.4.2 before / after (ms) |
| ------------------------------------ | -----------: | ---------------------: | -------------------------: | -------------------------------: | ----------------------------: |
| 2,011 vertices with repeated corners |    4,536,548 |              4,044,112 |                      0 / 0 |                     51.27 / 9.28 |                  24.52 / 8.60 |
| 200 vertices in step-97 order        |       19,900 |                 59,902 |                 6,670 / 96 |                    54.34 / 36.31 |                 46.03 / 34.82 |
| 502 vertices in step-249 order       |      125,751 |                125,752 |               53,612 / 250 |                  296.57 / 183.86 |                143.17 / 83.74 |

The 2²⁹ work ceiling still applies. A dense star can have quadratically
many intersections, and repeated splitting can revisit long subrings.
These measurements cover three specific shapes. They provide no upper
bound on elapsed time or peak storage.

## Checking the tighter ear bounds

The two crossing fixtures also call the indexed ear clipper when checking
the resulting regions. The repeated-corner fixture skips it. The table
compares `6087dff`, `2af8d43` and the [64-node bounds](ear-filter.md#bounding-only-potential-blockers)
on shared Linux x64. Each runtime rotated all three builds for six warmups
and 21 timed fills per build. Coordinates, order and work counts matched
within each runtime.

| Fixture                              | Node 22.22.3 median (ms) |  Bun 1.4.2 median (ms) |
| ------------------------------------ | -----------------------: | ---------------------: |
| 2,011 vertices with repeated corners |    51.65 / 11.58 / 14.97 |  47.76 / 11.85 / 11.94 |
| 200 vertices in step-97 order        |    27.28 / 17.58 / 18.85 |  32.65 / 20.03 / 26.18 |
| 502 vertices in step-249 order       | 242.70 / 189.05 / 197.67 | 133.16 / 99.26 / 98.65 |

The fills still took less time than at `6087dff`. Some took longer than at
`2af8d43`, including the repeated-corner case where the changed code never
runs. The standalone ear timings do not predict total fill time.
