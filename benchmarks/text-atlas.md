# OpenType atlas work and format 13 memory

Keep the current `maximumFieldWork` default of 2³⁴ pairs for compatibility.
A cap of 2²⁸ would reject six of the 29 configurations that fit the existing
texture limits. One of them uses the default density of 16 texels per em.
A 2³¹ cap admits this sample, but the sample excludes other fonts, fallback
chains, custom distance ranges and larger densities. It cannot establish a
safe universal reduction.

For interactive use with uploaded fonts, start with an explicit 2²⁸ cap or
lower, generate off the UI thread, and handle refusal by lowering the density
or splitting the character set. Even this limit can allow seconds of work.
Check the target device and latency budget before choosing it. This is a
per-atlas limit, so bound the number of retries and pages too.

## Reproduction

After `bun install --frozen-lockfile` and `bun run build`, run
`node benchmarks/text-atlas.mjs` from the repository root. Set
`FOURJS_BENCH_DIR` to save the record elsewhere. The
[recorded run](results/text-atlas.json) used Node 24.22.3 on Linux x64,
Intel Xeon Platinum 8370C. The suite also supports `bun run bench text-atlas`.
Compare time and memory within the same runtime and host.

## Work charged to the field budget

The [seven fixtures](../tests/fixtures/fonts/README.md) cover quadratic
TrueType outlines, cubic CFF and CID-keyed CFF. Each row uses the first
specified number of mapped code points in ascending order, excluding C0,
DEL and C1 controls. Small fonts use their entire remaining set. The columns
give exact counts of flattened outline segments multiplied by texels per
cell. The atlas uses the default distance range and gutter.

| Fixture          | Characters | 16 texels/em |            32 |          64 |         128 |
| ---------------- | ---------: | -----------: | ------------: | ----------: | ----------: |
| Noto Sans        |        256 |   31,450,650 |   108,307,325 | 790,427,016 |        size |
| Noto Sans        |        512 |   91,937,538 |   326,115,139 |        size |        size |
| Noto Sans Arabic |        256 |  182,045,214 |   690,838,248 |        size |        size |
| Noto Sans Arabic |        512 |  450,275,532 | 1,693,893,668 |        size |        size |
| DejaVu shaping   |         22 |    1,802,321 |     6,712,092 |  47,347,864 | 364,005,212 |
| Noto geometry    |          5 |      598,400 |     1,995,200 |  14,704,740 | 112,658,000 |
| Cubic test       |          1 |        4,560 |        15,200 |     105,984 |     788,480 |
| Noto Sans CFF    |          8 |      681,120 |     2,292,760 |  16,999,974 | 129,506,475 |
| Noto Sans JP CID |          8 |    1,229,280 |     4,241,016 |  30,804,544 | 235,653,000 |

“Size” means the power-of-two texture failed the 4,096-texel side or 2²²-texel
area check before the field budget ran. Increasing the field budget cannot
help those seven cases. Increasing density enlarges the cell and can also
increase the number of curve subdivisions. Character counts alone are a poor
predictor of cost.

The benchmark requests a one-step budget to read the exact factors from
the builder's refusal diagnostic before field allocation. For the ten cases
at or below 2²² pairs, it also builds the atlas at the exact limit and checks
byte equality against the default build. Three further builds follow one
warmup. The median for eight Noto Sans JP characters at 16 texels/em was
14.3 ms. Timings include parsing and exclude file I/O. Larger rows measure
the budget only. Tests check inclusive limits without timing thresholds.

## Format 13 character maps

Both runs parse the same synthetic TrueType font with one range mapping
all 1,114,112 code points to a square. Both create a typeface, verify every
character lookup and check paths for BMP and supplementary characters.
The expanded control also materializes a JavaScript `Map` of code point to
glyph ID and uses it for the lookup pass.

| Representation   | Median peak RSS over three fresh processes |
| ---------------- | -----------------------------------------: |
| Compact ranges   |                                   47.9 MiB |
| Expanded control |                                  163.9 MiB |

Keep range storage for ordered groups. The roughly 116 MiB difference
measures the cost of materializing that extra map in this workload. RSS
includes the runtime and allocation peaks. The control does not reconstruct
the old parser or measure the dense fallback for overlapping ranges.
