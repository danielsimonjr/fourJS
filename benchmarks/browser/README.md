# Browser frame and pick benchmarks

These opt-in [§86 workloads](../../docs/SPECIFICATION.md#86-performance-targets)
run a production Vite build of fourJS in Chromium through Playwright. They complement
the isolated CPU measurements and the separate [150 kB gzip check](../../.size-limit.json)
for the minimal 2D example. The harness bundle includes both backends and all scenarios.

From the repository root with Node 24, Bun and Playwright Chromium installed:

```sh
bun install --frozen-lockfile
bun run build
bunx playwright install chromium
node node_modules/typescript/bin/tsc -p benchmarks/browser
BENCH_BROWSER_OUTPUT=/tmp/check.json node benchmarks/browser/run.ts --smoke
BENCH_BROWSER_OUTPUT=/tmp/scale.json node benchmarks/browser/run.ts --smoke --target-size
```

Smoke mode requests SwiftShader, runs two warmups and four measured frames,
and caps populations at 200 unless passed `--target-size`. The texture stays
1024 × 1024. Headless Chromium on Linux can lack a WebGPU swap-chain backing,
so WebGPU smoke renders into a real offscreen GPU target. This checks commands,
readback and workload correctness. It cannot establish desktop frame rates.
Each scenario runs in a fresh page. The runner writes JSON after each one,
including capability skips and failures, and exits nonzero on a failed check.
WebGL2 skips GPU particle integration because that scenario uses WebGPU compute.

## Owner hardware run

Keep the window visible and focused on a fixed-refresh display. Close other GPU
workloads, record power mode, refresh rate, GPU and driver, and verify the adapter
identity in the results. A fallback adapter does not qualify as hardware evidence.
Run without smoke flags for a headed browser, canvas presentation on both backends,
30 warmups and 120 measured frames. Use distinct output paths per run. The default
is `browser-results.json` in the current directory. Positional names select a subset.

```sh
BENCH_BROWSER_OUTPUT=desktop.json node benchmarks/browser/run.ts
BENCH_BROWSER_OUTPUT=picks.json node benchmarks/browser/run.ts pick
```

Attach repeated baseline and candidate runs with the same settings to
[#1414](https://github.com/danielsimonjr/fourJS/issues/1414). Alternate run order,
record commit IDs and report spread and skipped capabilities. Use a frame trace
to attribute long frames before changing code. Timing differences are advisory.

| Case                       | Target and checks                                                                                                                                         |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sprites, shapes            | 100k shared-texture sprites and 50k rectangles with §65 batching enabled                                                                                  |
| meshes                     | 100k visible lit planes sharing geometry and material, requiring instanced draws                                                                          |
| ui                         | 5k retained buttons plus layout containers, flex layout and face rendering                                                                                |
| glyphs                     | 20k glyphs alternating A/B every frame, rebuilding atlas geometry                                                                                         |
| cpuParticles, gpuParticles | 25k CPU and 100k GPU integrated particles with deterministic spawn and live-count checks                                                                  |
| bodies, mixed              | 5k moving Box2D bodies, then a 500-body scene with a separate timeline-driven marker. Gravity enabled, sleeping disabled. Motion is checked after the run |
| idle, sparse               | 10k static rectangles versus 1% moving each frame, tracking upload calls on both paths                                                                    |
| texture                    | Rewrite and upload a 1024² RGBA texture each frame. Require an actual texture upload call                                                                 |
| pick                       | Update ID pass, dispatch one center pick, await completion and verify the exact node ID every frame                                                       |

## Profile and compare

The production build sets `__FOUR_DEV__` to `false`. Use separate output files for each run.

- Add `--profile` to record a Chromium CPU profile beside the JSON file for each case. Profiling disables minification.
- Add `--prepared` to compile static sprites, shapes, meshes and the idle scene before warmup. Each case records `prepareMs`. The runner compares every output byte with a separate draw of the source scene.
- Add `--rapier` to compare the 2D Rapier adapter with the default Box2D adapter. Both use the same body count, gravity, timestep and sleeping policy.
- Add `--throughput` to disable Chromium frame pacing and GPU vertical synchronization. This measures callback throughput. Use the default headed run to check display pacing. GPU submissions can overlap.

## Reading the record

- `samples` contains per-frame CPU update, transform resolution, render submission
  and frame interval in milliseconds. Simulation advances by exactly 1/60 s per
  frame. Wall time never determines the next state. The canvas is 960 × 540.
- Frame intervals include callback scheduling and backpressure. `missed60HzSlots`
  estimates missed refreshes by rounding each interval to the nearest number of
  60 Hz slots and counting slots beyond one. It is not a compositor presentation
  counter. Raw samples permit other refresh rates. p95 requires 20 frames and
  p99 requires 100.
- `gpuMs` reports changes to the renderer’s last asynchronously completed timer
  result. The WebGL timer discards disjoint queries. Null denotes unavailable,
  pending or unchanged readings. Identical successive durations are indistinguishable.
  A reading may describe an earlier frame and excludes work outside the timed
  render pass, including separate particle compute and picking.
- Renderer statistics count submitted draws, triangles and instances. Each frame
  checks the expected triangle count. A separate untimed render must produce
  nonblack pixels. `uploadCalls` records WebGL buffer, uniform and texture methods
  or WebGPU queue writes for idle, sparse and texture cases. Compare method counts
  separately because uniform updates and geometry transfers have different costs.
  The idle check allows one WebGPU uniform write and requires no geometry
  transfers after warmup. Sparse frames must upload changed geometry.
- Pick dispatch and completion times start after the ID update. Extra frames count
  animation callbacks during the pending request. The overall interval includes
  both the update and the wait.
