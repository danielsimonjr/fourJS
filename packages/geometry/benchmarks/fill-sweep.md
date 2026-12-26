# Comparing path fill candidates

After `bun run build`, run `node packages/geometry/benchmarks/fill-sweep.mjs`
or use Bun. The script checks each result against the first fill, counts
logical work separately and reports a median over ten calls after three
warmups. For triangulation see the [indexed ear measurements](ear-filter.md).

## What changes

The arrangement pass needs all intersections of non-horizontal edges.
A sweep ordered by the smaller endpoint y coordinate skips pairs whose
closed y intervals cannot meet. Keeping touching intervals matters for
vertices shared by multiple edges. Restoring the original pair order before
intersecting preserves the ordering of equal-height events.

For fewer than 128 edges the direct scan avoids index setup. For larger
inputs, the sweep stores at most eight pairs per edge on average. It falls
back to the direct scan when that allowance runs out. Storage for this
index grows linearly, even for a dense star. The fallback and other steps
of path filling can still take quadratic time.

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
