# Cross-package test suites

Run the [setup commands](../CONTRIBUTING.md#2-commands) first. Unit tests
live in `packages/<name>/tests/`. From the repository root, list available
packages, run one package or pass a file relative to the package after `--`.

```sh
bun run test --list
bun run test --package=scene
bun run test --package=diagnostics -- tests/checksum.test.ts
```

The suites below exercise several packages together. Before running browser
tests, build the [example sites](../examples/README.md#build-and-preview) with
`bun run examples:build` and install Chromium with `bunx playwright install chromium`
if needed.

| directory                            | runner                                      | committed coverage                                           |
| ------------------------------------ | ------------------------------------------- | ------------------------------------------------------------ |
| [`determinism/`](determinism/)       | `bun run test:suites`                       | Replay suites and [reference checksums](determinism/golden/) |
| [`integration/`](integration/)       | `bun run test:suites`                       | Cross-package scenarios                                      |
| [`browser/`](browser/)               | `bun run test:browser` (project `chromium`) | Chromium rendering and interaction                           |
| [`browser/webgpu/`](browser/webgpu/) | `bun run test:browser` (project `webgpu`)   | WebGPU rendering                                             |
| [`visual/`](visual/)                 | `bun run test:browser` (project `visual`)   | Pixel comparisons with committed PNG references              |

See the [content limit samples](content-limits.md) for controller, particle, animation and traversal checks.

Run `node tools/test-catalog.mjs` for the current file totals. Add `--list` to see the Git-tracked suites, browser specs and reference files in each group. Ignored local snapshots do not contribute to the totals.

## `determinism/` — §33, §92

The original phase suites each pin their output to a committed checksum in
`determinism/golden/phase<N>.json`. Later suites cover paths, strokes,
camera rigs, glTF and other features. Examples include:

| suite                              | golden    | what it pins                           |
| ---------------------------------- | --------- | -------------------------------------- |
| `phase1-headless-stepping.test.ts` | `phase1`  | fixed-step scheduling with no renderer |
| `phase2-motion.test.ts`            | `phase2`  | §11–§14 motion integration             |
| `phase4-animation.test.ts`         | `phase4`  | §15–§17 tweens, timelines, mixing      |
| `phase5-physics.test.ts`           | `phase5`  | the Rapier adapter's stepping          |
| `phase6-joints.test.ts`            | `phase6`  | §28 joints and motors                  |
| `phase7-blending.test.ts`          | `phase7`  | §19 animation-physics blending         |
| `phase9-particles.test.ts`         | `phase9`  | §36 seeded particle simulation         |
| `phase10-replay.test.ts`           | `phase10` | §34 snapshot/replay stability          |
| `solver-determinism.test.ts`       | (none)    | per-adapter in-process determinism     |

The tier is §33's `same-runtime`, not `cross-platform`: a suite replays its scenario more
than once — in-process, and in a freshly spawned `node` process with no test environment —
and compares every run against the committed hash. Cross-platform determinism is not tested
and is not claimed.

## `integration/` — §92

These suites exercise behavior across package boundaries. Shared scenario builders live
in `integration/helpers/`. For per-draw WebGL values, pass
`{ snapshotUploads: true }` to `createRecordingGl`. By default, historical
call-order tests retain references to the original arrays. The WebGPU
recorder copies view contents at call time, including the byte range
of a `DataView`. See [upload tests](integration/recording-uploads.test.ts).

| suite                                | what it crosses                                                                                                                                    |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `physics-rapier.test.ts`             | `@fourjs/physics` ↔ the Rapier adapter, both dimensions                                                                                            |
| `box2d-conformance.test.ts`          | `@fourjs/physics` ↔ the Box2D adapter (2D): rest, restitution, friction `sqrt`, motor hard cap, sensors, sleep, snapshot from quiescence           |
| `physics-solvers.test.ts`            | solver conformance: the same invariant scenarios on every adapter (`rapier`, `physjs`), skipping what a capability record rules out                |
| `physics-joints.test.ts`             | joints and motors across scene + physics                                                                                                           |
| `physics-blending.test.ts`           | §19 animation → kinematic → physics → interpolated render                                                                                          |
| `physics-replay.test.ts`             | §34 snapshot, restore and replay across packages                                                                                                   |
| `motion-advanced.test.ts`            | §13–§14 trajectories and path following                                                                                                            |
| `scene-roundtrip.test.ts`            | §79 serialization round-trips of a populated scene                                                                                                 |
| `examples-build-coverage.test.ts`    | repository hygiene, not engine behaviour: every example `playwright.config.ts` previews must be one `bun run examples:build` builds                |
| `interpolated-skin-palettes.test.ts` | §43 palettes: two-bone `Skeleton.update(..., worldOf)` matches `buildInterpolatedRenderList`; not a lerp of `jointMatrices`                        |
| `skinned-gpu-picking.test.ts`        | WebGL §71 skinned id pass: both registration seams, `SkinnedIdProgram` + live `jointMatrices`, unskinned control unchanged                         |
| `render-graph-transient.test.ts`     | §63 transient targets through a real renderer: lifetimes, first-fit slot aliasing, usage transitions, byte-identical transcript without transients |

The [scene depth test](integration/scene-depth.test.ts) and its
[Chromium counterpart](browser/scene-depth.spec.ts) use the same chain of one
scene, 510 groups and one drawable. On Node 24.22.3 and in both a Chromium
156 window and a dedicated worker, transform resolution visited all 512 nodes.
Direct and interpolated render lists each contained one item at world x = 511
before saving and after independent JSON and binary round trips. This checks
the supported depth through render-list collection. It does not measure GPU
output or establish a stack limit for other runtimes.

## `browser/` — §92's browser tier

The `chromium` project runs the browser specs outside the `webgpu/` subdirectory.
Most drive the **built** example
sites (`bun run examples:build` first — see `playwright.config.ts` for the
site/port/spec map). A handful — batching, culling, stencil, the README Quick
start snippet — bundle an inline fixture and inject it into the first site's
origin, so they need no extra `webServer`. The assertions are thresholds —
canvas is not blank, frame pacing is smooth, pointer and keyboard reach the
scene — because SwiftShader does not rasterise like a GPU.

Full CI runs four Playwright lanes on two x64 runners. Each runner discovers the Chromium, visual and WebGPU tests once. The first runner executes lanes 1 and 3 in sequence, and the second executes lanes 2 and 4. Lanes 1 and 2 each use one Playwright worker and handle timing-sensitive, visual and unmeasured suites. Lanes 3 and 4 each use two workers. Each lane writes to its own output directory to preserve failure traces.

The scheduler keeps each entry file together and estimates its duration using the hosted mean milliseconds per test in `tools/ci/browser-file-timings.json`. New files use the median recorded mean. Measured functional files go to the lane with the earliest projected finish. Each file keeps its Playwright order and serial hooks. Run `node tools/ci/browser-shard.mjs 1 --list` to inspect one lane, or `node tools/ci/browser-shard.mjs 1,3` to run the first runner’s pair. To refresh the estimates, divide each file’s summed hosted test durations by its number of timed tests. Shared fixture declarations count toward the entry file that registers them.

## `visual/` — §92's visual-regression tier, seeded 2026-08-04

Visual specs compare against committed PNG goldens under their
`*.spec.ts-snapshots/` directories. They run in their own Playwright
project (`visual`) so that the comparison is SwiftShader-to-SwiftShader, which
is what makes a pixel match legitimate here; the `chromium` project's
no-golden-images doctrine does not apply to it. Refresh with
`npx playwright test --project visual --update-snapshots` after reviewing the
diff.

Only pages that are **static at rest** can join this suite. Animated example
sites cannot.

## Coverage and limits

- [Static comparison scenes](visual/categories.spec.ts) have separate Canvas 2D,
  SVG, WebGL 2 and WebGPU references. Each covers fill, stroke, joins, caps
  and transparency. The GPU cases add a lit mesh behind the translucent
  rectangle, stencil clipping and a diagnostic cross and line. Readback freezes
  the GPU output before the browser recycles the presentation image. Playwright
  allows a perceptual difference threshold of 0.15 and a changed area of 0.1%.
  [Text](visual/text.spec.ts) and [UI](visual/ui-demo.spec.ts) have dedicated
  WebGL references. These fixtures exercise selected scenes on Chromium.
- [glTF integration](integration/gltf-scene.test.ts) connects loading to the
  rendered scene. The [accessibility mirror](integration/ui-a11y-mirror.test.ts)
  checks DOM semantics. Physical screen-reader and device behavior still need
  separate observation.
- Determinism assertions target the same runtime. Benchmark timings are
  recorded separately. See [the benchmark suite](../benchmarks/README.md).
