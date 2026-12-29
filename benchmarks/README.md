# Benchmarks

Use the 21 isolated workloads below to locate CPU, memory and data-transfer costs. Then check the effect in an integrated browser scene. [§86](../docs/SPECIFICATION.md#86-performance-targets) describes engineering targets on suitable hardware. [§92](../docs/SPECIFICATION.md#92-testing-strategy) lists the measurements. A shared runner can check correctness and identify promising investigations. It cannot certify a desktop frame rate.

## Run the suite

From the repository root, build the packages before measuring their public distribution files.

```sh
bun install --frozen-lockfile
bun run build
bun run bench --list
FOURJS_BENCH_DIR="$PWD/measurements" bun run bench
FOURJS_BENCH_DIR="$PWD/subset" bun run bench ui-layout text-layout
```

Use a new directory for each run. Without an override the scripts write into the tracked **historical** [results](results/) directory. Its [suite manifest](results/suite.json) represents three scripts selected from the 15 registered at that time. Other committed files may have different dates and hosts. The [original measurement notes](https://github.com/danielsimonjr/fourJS/blob/2b365e63ddb37b199a29ff9edf52acc8f1702023/benchmarks/README.md) explain those samples. See [#1707](https://github.com/danielsimonjr/fourJS/issues/1707) for the audit, complete run and resolution evidence.

The [runner](run-all.mjs) starts each workload in a separate process using the invoking runtime. Running `node benchmarks/run-all.mjs` selects Node. In a direct invocation such as `node benchmarks/fill-rings.mjs`, the script writes its record without a suite manifest. Always use the runner for comparisons.

- A child gets an isolated output directory. The parent checks the expected filename, run ID, workload, fresh timestamp and measurements before publishing. Read only records listed by the matching suite. Never combine results by globbing old output.
- The manifest records the actual runtime, flags, host, revision, build and lockfile hashes, workload identities, selected scripts and failures. Wall seconds include startup, setup and warmup. Use the per-workload JSON for timing.
- Child processes inherit the measurement switches `--expose-gc`, `--jitless` and `--no-opt` when supplied on the runtime command line. Text atlas comparisons also check the font bytes and per-row sample counts.
- Set `FOURJS_BENCH_TIMEOUT_MS` to change the ten-minute limit per child. A failed measurement makes the suite exit nonzero. Check the partial manifest for diagnostics. Selection errors exit with code 2.
- The [harness](harness.mjs) calls optional preparation before timing each synchronous iteration. Warmups and measurements are separate. Asynchronous loading and picking also time completion explicitly. Simulation time uses fixed steps. Timing never drives simulation.
- Durations are in milliseconds. Nearest-rank p95 requires at least 20 observations and p99 requires 100. A missing tail is unavailable, never zero. Set `FOURJS_BENCH_SAMPLES=1` to keep synchronous `measure` samples in `rawSamplesMs` in invocation order. Inspect workload-specific fields for asynchronous timings.

## Workload inventory

| Script                                               | What to compare                                                                                                                                          | Interpretation                                                                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| [asset-loading.mjs](asset-loading.mjs)               | JSON, cached and shared loads, binary decode, texture staging, load/dispose cycles                                                                       | In-memory fixtures exclude network latency. Sampled heap, RSS, external memory and GC depend on runtime support.                  |
| [soft-body-step.mjs](soft-body-step.mjs)             | Cloth steps at 100, 1,000 and 4,000 particles                                                                                                            | Compare replay checksums at each size.                                                                                            |
| [raster-upload.mjs](raster-upload.mjs)               | Full upload versus 5%, 50% and 100% regions                                                                                                              | Observed payload bytes on a counting WebGL context.                                                                               |
| [shader-uniform-block.mjs](shader-uniform-block.mjs) | Individual uniforms and std140 blocks with stable and changed values                                                                                     | Inspect calls and payload together.                                                                                               |
| [text-shaping-init.mjs](text-shaping-init.mjs)       | Fresh-process startup, timed native engine construction, font registration and shaping                                                                   | Compare each language separately. Warm construction uses batches of 256 engines.                                                  |
| [text-atlas.mjs](text-atlas.mjs)                     | OpenType atlas work by font and resolution, format 13 peak RSS                                                                                           | Compare [field counts and limits](text-atlas.md) before selecting an application budget.                                          |
| [path-planning.mjs](path-planning.mjs)               | Open and serpentine grids of 65,536 nodes                                                                                                                | Verify path costs. Ten queries do not support p95.                                                                                |
| [math-ops.mjs](math-ops.mjs)                         | Operation batches and construction counts                                                                                                                | The allocation contract covers math objects, not total heap activity.                                                             |
| [scene-propagation.mjs](scene-propagation.mjs)       | Transform resolution by depth and dirty fraction                                                                                                         | Verify visited and recomputed nodes, including clean traversals.                                                                  |
| [physics-step.mjs](physics-step.mjs)                 | Piled and freefall worlds, solver step, synchronization and dispatch                                                                                     | Compare like solvers and body counts. Event counts differ from manifold counts.                                                   |
| [animation-sampling.mjs](animation-sampling.mjs)     | Keyframe density, interpolation and mixed track populations                                                                                              | Validate output state as well as advances per second.                                                                             |
| [particles-100k.mjs](particles-100k.mjs)             | CPU integration, fields, spawn and death churn                                                                                                           | Distinguish 25k baseline and 100k stress workloads from GPU compute.                                                              |
| [ui-layout.mjs](ui-layout.mjs)                       | Cold, incremental and warm layout through 5,000 widgets                                                                                                  | Compare cache state, changed labels and state writes separately.                                                                  |
| [text-layout.mjs](text-layout.mjs)                   | Glyph layout and changing indexed geometry                                                                                                               | These scenarios overlap. Adding their durations double-counts work.                                                               |
| [geometry-updates.mjs](geometry-updates.mjs)         | Static and dirty geometry streams                                                                                                                        | Validate bytes and calls across passes. Mutation is outside the timed region.                                                     |
| [render-batching.mjs](render-batching.mjs)           | Prepared list, grouping, vertex baking and total CPU preparation                                                                                         | Check ordered output and draw counts before attributing speedups.                                                                 |
| [view-culling.mjs](view-culling.mjs)                 | Per-view derivation, rebuild and direct frustum work                                                                                                     | A difference of independent medians is only an estimate.                                                                          |
| [skinning-resolve.mjs](skinning-resolve.mjs)         | Controller, resolve and palette work on multiple rigs                                                                                                    | Use measured populations and p95. A one-rig extrapolation is only a search hint.                                                  |
| [pick-latency.mjs](pick-latency.mjs)                 | ID pass, dispatch and completed readback including delayed and queued fences                                                                             | The WebGL double validates returned IDs and frame identity. Browser measurements count displayed frame opportunities.             |
| [fill-rings.mjs](fill-rings.mjs)                     | Convex, concave and crossing paths by input size                                                                                                         | Verify regions and crossing checks. Use operation counts to investigate algorithmic scaling.                                      |
| [editor-performance.mjs](editor-performance.mjs)     | 100k PieceTree lookups, 1,000 typing/undo/redo edits, 40-line viewport render, Monarch initial/incremental tokenization, plain/regex find, 5k Myers diff | Verify line counts, round-trip undo/redo, 40 visible lines, 1-line incremental convergence, exact match counts and 25 diff hunks. |

### Native text shaping

Run `FOURJS_BENCH_DIR="$PWD/native" bun run bench text-shaping-init` after building. The [historical record](results/text-shaping-init.json) measured HarfBuzz WebAssembly initialization and five sequential instances. The current workload measures the TypeScript `NativeShapingEngine`. Keep the two series separate because they initialize different code and use different sampling methods.

- `fresh` times one constructor in each of five new processes after imports. Process startup, file reads and disposal are outside the clock.
- `sameProcess` warms up for 10 batches, then records 100 batches of 256 constructors. The summary and `milliseconds` divide each duration by 256 to reduce timer noise. Optional `rawSamplesMs` retains whole batch durations.
- Each language uses a pinned Noto font. Registration times 30 calls to `addFont` after five warmups, removing each font outside the timer. A separate registration and initial correctness check populate the layout plan. Warm shaping repeats the same query 1,000 times after 100 warmups and checks the final glyphs and positions against the initial result. Compare Latin, Greek, Cyrillic and Arabic separately.

### Physics selections

```sh
PHYSICS_SOLVER=rapier FOURJS_BENCH_DIR="$PWD/rapier" bun run bench physics-step
PHYSICS_SOLVER=physjs PHYSICS_BODY_COUNTS=10,100 FOURJS_BENCH_DIR="$PWD/physjs" bun run bench physics-step
PHYSICS_SOLVER=box2d PHYSICS_BODY_COUNTS=10,100 FOURJS_BENCH_DIR="$PWD/box2d" bun run bench physics-step
```

The default Rapier 3D record is `physics-step.json`. PhysJS 3D and Box2D 2D use `physics-step-physjs.json` and `physics-step-box2d.json`. Positive body counts must be unique. A subset omitting 5,000 bodies does not measure the §86 baseline. Piled and freefall behavior also differ in motion and contact resolution. Use instrumented phases to investigate costs, accounting for timer overhead.

## Compare two builds

Use identical workload definitions, dependencies, runtime, flags and host. Build both worktrees first. Both runners must support isolated output. The following example runs three pairs in alternating order in fresh processes.

```sh
node tools/ci/benchmark-pairs.mjs ../baseline . ./pairs 3 render-batching view-culling
node tools/ci/benchmark-trends.mjs ./pairs/1-candidate ./pairs/1-baseline
```

Read `sequence.json` for order and build identity. `comparison.json` contains ranges and medians across independent processes, within-pair changes and omitted metrics. A positive delta means a larger value. More bytes per second can be good while more milliseconds per frame can be bad. A zero baseline has no percentage. Check repeated direction, spread and profiler traces before attributing a change to code. Recheck correctness, peak memory and integrated frames after optimization.

[CI trends](../.github/workflows/benchmark-trends.yml) run on main pushes and manual dispatch. Download the **measurements** artifact from a [successful run](https://github.com/danielsimonjr/fourJS/actions/workflows/benchmark-trends.yml) within 30 days. The reporter looks back up to five successful main pushes for a compatible baseline. Read warnings for missing rows and unmatched workload definitions. Without a compatible baseline it reports absolute values. Shared-runner timing changes do not fail CI.

## Integrated frames and verification

For integrated rendering, use the [browser guide](browser/README.md) for the Chromium cases and capability skips. Software smoke runs check execution and visible output. Keep physical device evidence in [#1414](https://github.com/danielsimonjr/fourJS/issues/1414). The minimal 2D application has an independent [150 kB gzip budget](../.size-limit.json) checked by `bun run examples:build && bun run size`.

After building, run `bun run typecheck:benchmarks` and `node --test tools/ci/benchmark*.test.mjs`. New workloads need a SUITE entry, an inventory row, a record with a unique identity and explicit units, and a deterministic correctness check. Keep helpers under `benchmarks/lib/`.
