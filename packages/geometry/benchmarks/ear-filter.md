# Ear clipping on concave outlines

The ear clipper still visits the linked ring in order, starting after the
candidate ear and stopping at the first blocker. The diagonal from the third
corner to the first is now the first edge tested for containment. A point on
the far side fails immediately, before reading either of its neighbors.
Boundary points still participate in the reflex and bridge checks.

A spatial index that returns blockers in another order would also have to
recover the number of live vertices up to the first blocker in ring order.
That number determines when the work limit is reached. The diagonal filter
used the original orientation expressions without an index at `674e60e`.
Both the ring walk and the separate simplicity check remain quadratic.

## Deterministic work

Compared with `49ee242`, the triangle index arrays matched element for element.
Orientation calls count every invocation of `orient` inside `clipEars`, including
calls from its helpers. Counts came from a separate instrumented build with
the orientation counter reset on entry to `clipEars`. Charged work includes
ring validation. The 2²⁹ limit is unchanged.

| Outline           | Original orientations | Filtered orientations | Ring probes in both | Charged work in both |
| ----------------- | --------------------: | --------------------: | ------------------: | -------------------: |
| 2,048-vertex star |             3,065,045 |             2,463,152 |           2,092,035 |            4,188,163 |
| 2,050-vertex comb |             5,497,366 |             3,664,414 |           2,096,131 |            4,196,356 |

## Measurements

After `bun run build`, run `node packages/geometry/benchmarks/ear-filter.mjs`
and `bun packages/geometry/benchmarks/ear-filter.mjs` from the repository
root. The script times the whole public call including validation and index
allocation. For the baseline, use the compiled `tessellation.js` from
`49ee242` with `export { triangulationWork };` appended to expose its internal
counter to the same script.

Median milliseconds over nine samples after five warmups on a shared Linux
x64 Xeon Platinum 8370C host are shown below. Host load varied considerably
between trials, particularly for the comb. Use the operation counts above
for comparisons across hosts.

| Runtime      | Star original | Star filtered | Comb original | Comb filtered |
| ------------ | ------------: | ------------: | ------------: | ------------: |
| Node 24.22.3 |         52.86 |         42.09 |        105.94 |         46.66 |
| Bun 1.4.2    |         33.68 |         28.21 |        106.32 |         78.68 |

## Indexed ear probes

For merged rings of at least 256 nodes, the clipper groups up to 32
consecutive nodes into a block. Removing a node updates its block's live
endpoints and count in constant time. The original bounds stay conservative.
The extra storage is linear in the number of merged nodes.

At `07bcceb` the walk skipped a complete live block only when an edge of the candidate ear
strictly excluded the entire block. For each directed edge the original
orientation expression is monotone in each coordinate. Its maximum over
the block's bounding box occurs at the corner selected by the signs of
the edge components. A negative maximum excludes every probe. Otherwise
the walk can still test the other edges or visit probes in order. Partial
blocks are always walked individually. This keeps the first blocker and
charges the same number of probes, even on the ear that exceeds the limit.
The worst case remains quadratic for a full pass of successful clips.
Bounds spanning much of the ring may exclude few blocks.

The following medians compare `674e60e` with the block index on Linux x64
using the star and comb above. For this comparison the two versions ran
in alternating order in one process with TypeScript types stripped, five
warmups and nine timed calls each. Counts include block rejection tests.

| Outline | Indexed orientations | Charged work in both | Node 24.22.3 before / after (ms) | Bun 1.4.2 before / after (ms) |
| ------- | -------------------: | -------------------: | -------------------------------: | ----------------------------: |
| Star    |              571,735 |            4,188,163 |                    37.46 / 30.40 |                 25.00 / 20.43 |
| Comb    |              641,034 |            4,196,356 |                    43.54 / 34.43 |                 62.52 / 55.96 |

## Caching the live turns

A convex vertex cannot block an ear. Each node now caches whether it is
reflex or collinear, and each block counts these potential blockers.
Clipping changes the neighbours of exactly two live nodes. Recomputing
their turns keeps the counts current, including turns that become collinear.
An empty blocker count lets the walk skip a full block even when its box
overlaps the triangle. The remaining candidates still pass the inclusive
triangle and bridge checks in their original order. Logical probe charges
include skipped nodes.

The notch fixture has 2,049 points at `(x, x²)` for integer `x` from 0 to
2,048. Raising the middle point by 1,024 puts it on a candidate diagonal.
The new test uses a smaller instance with two notch depths to check which
clip first changes that point's turn.

Against `6087dff`, the comparison alternated builds on shared Linux x64 and
checked every index and the logical work total. Each build ran seven warmups
and 31 timed calls. The table gives medians for the complete triangulation.
A separate Node build counted orientation calls after entering `clipEars`.

| Outline | Orientations before / after | Charged work in both | Node 22.22.3 before / after (ms) | Bun 1.4.2 before / after (ms) |
| ------- | --------------------------: | -------------------: | -------------------------------: | ----------------------------: |
| Star    |           571,735 / 160,464 |            4,188,163 |                    17.95 / 17.65 |                 15.59 / 17.63 |
| Comb    |           641,034 / 621,124 |            4,196,356 |                     8.70 / 10.35 |                   7.06 / 7.83 |
| Notch   |             354,724 / 7,352 |            4,192,258 |                      8.31 / 4.66 |                   6.38 / 3.94 |

Caching helped most on the notch. The comb retains many reflex or collinear
vertices and took longer on both runtimes. The star also slowed on Bun.
Fewer orientation calls do not guarantee shorter elapsed time. A ring
with blockers in every overlapping block can still require a quadratic walk.
