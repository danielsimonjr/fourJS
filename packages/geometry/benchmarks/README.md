# UV overlap checks

Run `bun run build` in the repository root, then run
`node packages/geometry/benchmarks/uv-overlap.mjs` and
`bun packages/geometry/benchmarks/uv-overlap.mjs`. Each case checks for
strict interior overlap before timing seven samples after two warmups.
Fixture construction and the separate counting pass are outside the timer.

The baseline at `20fb7c6` used a square grid. A visit counted each earlier
triangle encountered in a grid cell, even if another cell already contained
the same pair. The sweep counts a visit for each pair of overlapping intervals
on the selected axis. Both versions count a candidate when the separating
axis test runs. The old counts were collected immediately before the
`seen.has(other)` check and immediately after `seen.add(other)`, respectively.

| Fixture               | Faces | Grid visits | Sweep visits | Grid candidates | Sweep candidates |
| --------------------- | ----: | ----------: | -----------: | --------------: | ---------------: |
| 16 × 16 squares       |   512 |       7,804 |       16,051 |           3,976 |            2,821 |
| 512 horizontal strips | 1,024 |   4,359,300 |        2,555 |         132,096 |            2,045 |
| 128 diagonal strips   |   256 |   8,355,856 |          635 |          32,640 |              635 |

Median time in milliseconds on a shared Linux x64 Xeon Platinum 8370C.
Use the deterministic counts in `tests/uv-overlap.test.ts` for regression
checks. Timing varies with runtime warmup and host load.

| Fixture               | Node 24.22.3 grid | Node sweep | Bun 1.4.2 grid | Bun sweep |
| --------------------- | ----------------: | ---------: | -------------: | --------: |
| 16 × 16 squares       |              9.10 |       3.24 |           7.40 |      1.31 |
| 512 horizontal strips |            140.67 |       7.72 |         252.71 |      3.87 |
| 128 diagonal strips   |            187.21 |       0.50 |          68.42 |      0.37 |

On the square grid the sweep visits more pairs but rejects more before the
intersection test. A dense chart with all intervals overlapping can still
require every pair. Each pair is visited at most once, and temporary storage
scales linearly with chart size. The chart limits remain 8,192 faces for
lightmaps and 2,048 for normal maps.
