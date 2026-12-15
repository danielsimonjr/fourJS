# Performance, process and package requirements

References use the repository paths in [the specification](../SPECIFICATION.md). A package name followed by a file means its source directory under `packages/`. Test filenames refer to the corresponding package tests or the explicitly named suite. Performance values below are targets. On 2026-12-15 the owner deferred [physical measurements](../R187-PARITY-STATUS.md#physical-device-evidence) until suitable hardware is available ([#1414](https://github.com/danielsimonjr/fourJS/issues/1414)).

### 86. Performance Targets

| Requirement                                            | Evidence and remaining measurement                                                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 100,000 batched sprites at 60 FPS                      | `benchmarks/render-batching.mjs` measures CPU batch construction. Record FPS on hardware.                                                                           |
| 50,000 simple shapes at 60 FPS                         | The rectangle workload in the same script exercises grouping and splitting. Measure GPU submission and FPS on device.                                               |
| 100,000 visible mesh instances where GPU limits permit | `render/tests/batch-instanced.test.ts` checks the instanced path. Visible count and sustained throughput need the target GPU.                                       |
| 5,000 retained nodes                                   | `benchmarks/ui-layout.mjs` measures layout. Physical rendering is unverified.                                                                                       |
| 20,000 animated glyphs                                 | `benchmarks/text-layout.mjs` measures layout and geometry. Physical submission is unverified.                                                                       |
| 25,000 CPU particles                                   | `benchmarks/particles-100k.mjs` exercises the pool at scale. Interpret host throughput separately from end-to-end frames.                                           |
| 100,000+ GPU particles                                 | `tests/browser/webgpu/webgpu-gpu-particles.spec.ts` checks compute behavior. See §112 for the device test.                                                          |
| 5,000 active simple bodies                             | `benchmarks/physics-step.mjs` includes 5,000 bodies. The solver step is one part of a frame.                                                                        |
| Near-zero idle work                                    | `benchmarks/scene-propagation.mjs` and `tests/integration/render-batching.test.ts` cover clean transforms and reuse. A static scene can still have a running clock. |
| Minimal 2D payload ≤150 kB gzip                        | `tools/size-budgets.mjs` and `bun run size` enforce the built payload and narrower example budgets.                                                                 |

### 87. Spatial Indexing and Culling

- Scene ownership remains parent and child links in `scene/node.ts`. A spatial hierarchy does not replace those links.
- Examples of specialized structures include `motion/spatial-hash.ts`, [BVH queries](../../tests/integration/bvh.test.ts), the solver broad phase and `render/tests/view-list.test.ts` for view-specific culling. The dynamic tree, quadtree and octree are alternatives in the specification. It does not require every index for every subsystem.

### 88. Threading and Workers

- Main thread input, simulation and rendering share the application loop in `examples/first-2d-scene/main.ts`.
- Worker rendering transfers the surface. DOM and input forwarding remain with the host. `input/worker-canvas-input.ts` and [offscreen tests](../../tests/browser/offscreen.spec.ts) check forwarding, resizing and teardown. Direct WebGPU presentation on physical hardware remains unverified.
- Split mode exchanges simulation state through shared or transferred buffers. `core/tests/split-simulation.test.ts` exercises transport selection when isolation or shared storage is unavailable. The [deployment guide](../guides/workers-and-cross-origin-isolation.md) covers COOP and COEP.

### 89. Error Model

- `core/errors.ts` implements `FourError` with a code and optional context and cause. `core/tests/errors.test.ts` checks the error contract. The named codes in §89 are examples.
- Device or context loss and renderer fallback use diagnostics and recovery paths. See `tests/integration/renderer-context-loss.test.ts` and `backend-selection.test.ts`. Invalid input can still fail the affected operation.

### 90. Versioning and Compatibility

- Changesets records patch fixes, minor additive features and major breaks. The [versioning policy](../COMPATIBILITY.md#6-package-versioning-90) and release workflow govern publishing.
- [Compatibility tables](../COMPATIBILITY.md) §§1–5 cover browser/runtime support, backend feature tiers, solver adapters, scene/replay format versions and plugin API versions. `bun run check-compat` checks generated content.

### 91. Coding Standards and Toolchain

- `tsconfig.base.json` enables strict checking including implicit any rejection and NodeNext resolution. The workspace package manifests declare ESM, exports and side-effect policy. Bun uses the committed lockfile.
- TypeDoc and `typedoc.json` generate the API from declarations and public comments. Documentation CI checks affected declarations. Generated docs alone cannot certify prose accuracy.
- `tools/lint.mjs`, `.oxlintrc.json`, Prettier and the architecture checks enforce source and package rules. `tools/apply-publish-names.test.mjs` checks publish-time rewriting. Example bundles exercise subpaths and tree shaking.
- Vitest, Playwright, the benchmark harness and Vite supply the different test and build paths. GitHub Actions runs them according to workflow scope. Changesets and package changelogs track release notes. The alternate Bun test runner is optional.

### 92. Testing Strategy

| Requirement                                                   | Evidence                                                                                                                                                                                                 |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vector, matrix and quaternion units                           | `math/tests/vectors.test.ts`, `matrices.test.ts`, `quaternion.test.ts`                                                                                                                                   |
| Transforms and hierarchy                                      | `scene/tests/node.test.ts` and `tests/determinism/phase1-headless-stepping.test.ts`                                                                                                                      |
| Clock and scheduling                                          | `motion/tests/scheduler.test.ts`                                                                                                                                                                         |
| Animation interpolation                                       | `animation/tests/tween.test.ts` and `tests/determinism/phase4-animation.test.ts`                                                                                                                         |
| Geometry and path operations                                  | `geometry/tests/primitives-3d.test.ts` and `path-bowtie.test.ts`                                                                                                                                         |
| Serialization                                                 | `serialization/tests/runtime-sections.test.ts` checks static and optional records                                                                                                                        |
| Physics descriptors and normalization                         | `physics/tests/descriptors.test.ts`, Rapier `conversions2d.test.ts` and `conversions3d.test.ts`                                                                                                          |
| Scene plus renderer                                           | `tests/integration/shape-rendering.test.ts`                                                                                                                                                              |
| Fixed-step physics and interpolation                          | `tests/integration/application-physics.test.ts` and `physics-blending.test.ts`                                                                                                                           |
| 2D and 3D picking                                             | `tests/integration/analytic-picking.test.ts` and `pixel-picking.test.ts`                                                                                                                                 |
| Asset loading plus materials                                  | `tests/integration/gltf-scene.test.ts`                                                                                                                                                                   |
| Animation to physics transition                               | `tests/determinism/phase7-blending.test.ts`                                                                                                                                                              |
| UI focus and accessibility bridge                             | `tests/browser/ui.spec.ts` and `tests/integration/ui-a11y-mirror.test.ts`                                                                                                                                |
| Renderer loss and restoration                                 | `tests/browser/context-loss.spec.ts` plus renderer package device tests                                                                                                                                  |
| Fills, strokes, joins and caps                                | [Visual fixture](../../tests/browser/fixtures/visual-categories.ts) draws a filled circle and an open path with round joins and caps                                                                     |
| Transparency, lighting, mixed order, clipping, debug overlays | The translucent foreground overlaps the GPU lit box. A second circle crosses a stencil mask. A diagnostic cross and line use the debug buffer.                                                           |
| Text layout                                                   | `tests/visual/text.spec.ts` checks two lines of centered bitmap glyphs                                                                                                                                   |
| Separate perceptual references                                | [Four backend tests](../../tests/visual/categories.spec.ts) compare each renderer to its own Linux reference. Canvas and SVG use a flat comparison surface. No cross-backend pixel identity requirement. |
| Input replay, snapshot continuation and checksum stability    | `tests/determinism/phase10-replay.test.ts` and `rollback.test.ts` run headlessly within the same-runtime tier                                                                                            |
| CPU, GPU and simulation time, draw calls, contacts and memory | `diagnostics/stats.ts` and `tests/integration/frame-statistics.test.ts`. Unavailable device timing remains unknown.                                                                                      |
| Allocations and loading throughput                            | `benchmarks/math-ops.mjs` counts allocations. `asset-loading.mjs` checks fresh responses, decoded rows and release for 30 timed loads. It excludes network latency.                                      |

### 93. Documentation Plan

- Installation and quick start live in the root README. `examples/` contains the first 2D, 3D, animated, physics and mixed entry points. `tests/integration/examples-build-coverage.test.ts` checks build coverage. Three entries intentionally reuse working scenes.
- The [guide index](../guides/README.md) maps all thirteen prose subjects. Its first group covers hierarchy and transforms, coordinate conversion, materials and render graph. The next covers authority, fixed steps, collision filtering and units with numerical stability.
- Deployment and performance guides cover cross-origin isolation, worker fallback and optimization. The extension guides cover custom shaders and solver adapters. The engineering dashboard and digital twin guides link the applications.
- `bun run docs` generates API documentation. The [example index](../../examples/README.md) and package and browser fixtures provide runnable examples. Standalone sites cover workflows rather than every optional switch.

### 94. Release Strategy

[ROADMAP.md](../../ROADMAP.md#releases-94) records scope. This is a proposed sequence. No version was published as part of this review.

| Milestone | Check                                                                                                                                        |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.1       | §§104–106 cover math, scene, time and WebGL                                                                                                  |
| 0.2       | §106a covers shapes, sprites, text and picking                                                                                               |
| 0.3       | The §118 demo combines meshes, lights and materials. `tests/integration/shadows.test.ts` covers shadows.                                     |
| 0.4       | §§105 and 107 cover motion paths, tweens and timelines                                                                                       |
| 0.5       | §108 covers adapters, bodies, colliders, forces and events                                                                                   |
| 0.6       | §§109, 110 and 113 cover joints, motors, blending and replay                                                                                 |
| 0.7       | §113a covers assets, glTF, serialization, UI and accessibility                                                                               |
| 0.8       | §§63, 82, 88 and 112 cover render graph, WebGPU compute and workers                                                                          |
| 0.9       | Optimization, conformance and production trials are continuing release activities. The benchmark suite records results without timing gates. |
| 1.0       | API and scene-format stability are future maintainer commitments. See §90 for version policy and §93 for current docs.                       |

### 95. Governance

The lead-maintainer model and delegation by subsystem are optional. [RFC procedure](../rfcs/README.md) and [template](../rfcs/0000-template.md) record context, decision, alternatives, consequences, compatibility, prototype or benchmark where practical, and approval. The owner accepted RFC 0012 on 2026-12-15 under [#1638](https://github.com/danielsimonjr/fourJS/issues/1638).
