# fourJS — Project Overview

Start with the [quick start](../../README.md#quick-start-93) to run a scene.
Use the [package map](#package-map) to find its implementation,
or run `bun run find-api Mesh` with any public name. See [import spellings](API.md#import-spellings)
when switching between this checkout and an installed release.

## Why it exists, in one paragraph

A 2D diagram and a 3D model can share one clock, scene graph and event
system. In the [motor example](../../examples/flagship/motor-digital-twin/),
a simulation drives the shaft, readouts and charts. Each transform has one
owner, so animation and physics can hand off control predictably. See
[transform authority](../guides/transform-authority.md) and [frame order](DATAFLOW.md).

## The four pillars

Four coequal architectural pillars (§3) over one shared scene graph:

| Pillar      | Responsibility                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------ |
| **Scene**   | Hierarchy, transforms, visibility, grouping, ownership                                                             |
| **Render**  | Logical scene state → pixels, behind a backend-independent renderer interface (§61)                                |
| **Motion**  | Deterministic change through time: velocity/acceleration, trajectories, kinematic control, steering, interpolation |
| **Physics** | Forces, mass, collisions, constraints, joints, fields — a stable API (§20) above pluggable solver adapters (§37)   |

The recurring distinction: _animation_ specifies how something **should** move,
_kinematics_ moves objects directly, _dynamics_ derives motion from forces —
all supported, with controlled blending between them (§19) governed by a
single transform-authority model (§42).

## Key capabilities

| Area                       | Description                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unified scene graph        | `Node` / `Group` / `Scene` with full-3D transforms (§6–7); 2D nodes simply use `z = 0` — one hierarchy serves 2D, 3D, UI, physics bodies                                        |
| Component model            | `node.addComponent(...)`, one component per type, `typeName`-keyed; `RigidBody`, colliders, and `MotionComponent` are components (§6a)                                          |
| Eventing                   | One typed `EventEmitter` for nodes and the application; input propagates capture → target → bubble; physics events dispatch after each fixed step (§6b)                         |
| Fixed-step simulation      | Accumulator clamped at `maximumSubSteps`, dropped time surfaced via `TimeState.droppedTime`, rendering interpolates by `interpolationAlpha` (§9–10, §43)                        |
| Motion                     | `MotionComponent`, five §38 integrators, eight §13 trajectories, `KinematicController`, steering/flocking, `PIDController`, `SpringDamper`, two-bone analytic IK                |
| Animation                  | `Tween` / `Timeline` / `AnimationClip` / `AnimationTrack` / `AnimationMixer`, 34-key easing registry, property bindings, deterministic evaluation (§14–17)                      |
| Physics                    | `PhysicsWorld` with `"2d"` / `"3d"` dimensions and parallel semantics (§21); bodies, colliders, materials, forces, collision events, queries — all solver-independent           |
| Solver adapters            | `PhysicsSolverAdapter` (§37) supports Rapier and PhysJS in 2D and 3D, plus Box2D in 2D. The adapter capability table governs available operations.                              |
| Joints                     | Fixed, hinge, slider, rope, spring, spherical shipped with live limits/motors (§28); distance and gear use post-solve projection                                                |
| Physics-animation blending | The `"blended"` §42 authority selects the §19 pipeline; per-body weights, in-place kinematic↔dynamic retyping, velocity inheritance                                             |
| Particles                  | SoA `Float32Array` pools, §27 force fields, instanced-quad rendering at 6 GL calls/frame; 100k particles measured and recorded (§36, §112)                                      |
| Rendering                  | `NullRenderer`, WebGL 2, WebGPU, Canvas 2D and SVG implement the §61 seam. The GPU backends support render targets, effects and shadows.                                        |
| Lighting                   | Ambient, hemisphere, directional, point, spot and rectangular lights, image-based lighting and opt-in clustered lights. Directional, point and spot lights support shadow maps. |
| Text                       | Bitmap, SDF and MSDF atlases. Optional native shaping, bidi paragraphs, font fallback, rich spans and path layout.                                                              |
| Input & picking            | §71 ray/AABB/oriented-box picking, §72 pointer + keyboard propagation with capture keys, `DragManager` world-delta handoff                                                      |
| UI                         | Retained-mode widgets with layout, keyboard navigation, the `WidgetSkin` seam and an optional DOM accessibility mirror.                                                         |
| Assets                     | `AssetManager` with coalescing refcounted cache; text/JSON/binary/image loaders; glTF 2.0 core (`createGltfLoader` / `instantiateGltf`)                                         |
| Serialization              | `SceneDocument` v1 with canonical validation, component-serializer registry, §80 migrations; byte-identical round trips (§79)                                                   |
| Determinism & replay       | Same-runtime tier (§33): `SeededRandom`, float checksums, §34 snapshot envelopes, `ReplayRecorder` / `ReplayPlayer` with bit-identical replay proof                             |
| Diagnostics                | Checksums, replay and debug draw, including joint anchors and applied forces (§84, §113).                                                                                       |

## Quick architecture overview

```
┌─────────────────────────────────────────────────────────────────┐
│           Application code (examples, demos, your app)          │
└───────────────────────────────┬─────────────────────────────────┘
                                │ `fourJS` umbrella — Application (§45)
                                │ + one subpath per workspace package
┌───────────────────────────────┴─────────────────────────────────┐
│  Pillar APIs (solver- and backend-independent)                  │
│    scene · motion · animation · physics · render                │
│    + geometry, materials, input, text, ui, assets,              │
│      particles, serialization, diagnostics                      │
├─────────────────────────────────────────────────────────────────┤
│  Seams                                                          │
│    PhysicsSolverAdapter (§37)     Renderer (§61)                │
│      ├ physics-rapier  (shipped)    ├ render-webgl   (shipped)  │
│      ├ physics-box2d   (2D)         ├ render-webgpu  (shipped)  │
│      └ physics-physjs  (2D/3D)      ├ render-canvas  (shipped)  │
│                                     └ render-svg     (shipped)  │
├─────────────────────────────────────────────────────────────────┤
│  Foundation                                                     │
│    core — events, components, errors, disposal, RNG, JSON       │
│    math — Vector2/3/4, Matrix3/4, Quaternion, ColorRGBA         │
└─────────────────────────────────────────────────────────────────┘
```

The full dependency analysis (every file, import, and export) is autogenerated
into `docs/Architecture/DEPENDENCY_GRAPH.md`; the layering rules and the
frozen dependency matrix behind it are explained in
[ARCHITECTURE.md](./ARCHITECTURE.md).

## Where shared rules live

| Task                                              | Implementation                                                                                                                                                                      | Tests                                                                                                                                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Map viewports to pixels for rendering and picking | [Viewport edges](../../packages/render/src/viewport-pixels.ts)                                                                                                                      | [Odd sizes and shared edges](../../packages/render/tests/viewport-pixels.test.ts)                                                           |
| Load and release assets                           | [Cache](../../packages/assets/src/asset-manager.ts), [transport](../../packages/assets/src/asset-transport.ts), [dependency graph](../../packages/assets/src/asset-dependencies.ts) | [Transport](../../packages/assets/tests/asset-transport.test.ts), [graph ownership](../../packages/assets/tests/asset-dependencies.test.ts) |
| Check simulation state on replay                  | [Number encoding](../../packages/core/src/checksum.ts), [rigid-body order](../../packages/physics/src/world-checksum.ts)                                                            | [Encoding](../../packages/core/tests/checksum.test.ts), [determinism](../../tests/determinism/checksum.test.ts)                             |
| Expose a feature across packages                  | [Umbrella exports by feature](../../packages/fourjs/README.md#find-an-implementation)                                                                                               | [Consumer declarations](../../packages/fourjs/tests/compat-types.test.mjs)                                                                  |

## Package map

Select a package name for its README, **Source** for its public entry point or
**Tests** for its unit tests. Waves group packages by their workspace dependencies.
See [direct imports](COMPONENTS.md#package-dependencies) for the dependency order.

| Package                                                     | Wave | Responsibility                                                                             | Implementation                                                                                       |
| ----------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| [`core`](../../packages/core/README.md)                     | 1    | Events, components, units, plugins, disposal, errors, seeded randomness and JSON utilities | [Source](../../packages/core/src/index.ts) · [Tests](../../packages/core/tests/)                     |
| [`math`](../../packages/math/README.md)                     | 1    | Vectors, matrices, quaternions, colors and math conventions (§7b)                          | [Source](../../packages/math/src/index.ts) · [Tests](../../packages/math/tests/)                     |
| [`wasm-kernels`](../../packages/wasm-kernels/README.md)     | 1    | Tree-shakeable AssemblyScript → WebAssembly SIMD micro-modules with pure-JS fallbacks      | [Source](../../packages/wasm-kernels/src/index.ts) · [Tests](../../packages/wasm-kernels/tests/)     |
| [`scene`](../../packages/scene/README.md)                   | 2    | Nodes, layers, transform authority (§42), cameras, lights, viewports and pose buffers      | [Source](../../packages/scene/src/index.ts) · [Tests](../../packages/scene/tests/)                   |
| [`geometry`](../../packages/geometry/README.md)             | 2    | 2D paths and tessellation, 3D primitives and `BufferGeometry`                              | [Source](../../packages/geometry/src/index.ts) · [Tests](../../packages/geometry/tests/)             |
| [`materials`](../../packages/materials/README.md)           | 2    | Material families, paints, shaders and node materials                                      | [Source](../../packages/materials/src/index.ts) · [Tests](../../packages/materials/tests/)           |
| [`assets`](../../packages/assets/README.md)                 | 2    | Asset cache, loaders, images and glTF (§76, §78)                                           | [Source](../../packages/assets/src/index.ts) · [Tests](../../packages/assets/tests/)                 |
| [`motion`](../../packages/motion/README.md)                 | 3    | Scheduler, systems, integration, camera controls, steering, trajectories, PID and IK       | [Source](../../packages/motion/src/index.ts) · [Tests](../../packages/motion/tests/)                 |
| [`input`](../../packages/input/README.md)                   | 3    | Keyboard, pointer and gamepad input, event propagation, picking and dragging               | [Source](../../packages/input/src/index.ts) · [Tests](../../packages/input/tests/)                   |
| [`serialization`](../../packages/serialization/README.md)   | 3    | Scene documents, `.four.json` and `.four` formats, validation and migrations               | [Source](../../packages/serialization/src/index.ts) · [Tests](../../packages/serialization/tests/)   |
| [`diagnostics`](../../packages/diagnostics/README.md)       | 3    | Statistics, validation, debug drawing, checksums and replay                                | [Source](../../packages/diagnostics/src/index.ts) · [Tests](../../packages/diagnostics/tests/)       |
| [`particles`](../../packages/particles/README.md)           | 3    | Emitters, particle pools and force fields (§27, §36)                                       | [Source](../../packages/particles/src/index.ts) · [Tests](../../packages/particles/tests/)           |
| [`text`](../../packages/text/README.md)                     | 3    | Glyph atlases, layout, shaping and optional native integration                             | [Source](../../packages/text/src/index.ts) · [Tests](../../packages/text/tests/)                     |
| [`render`](../../packages/render/README.md)                 | 3    | Renderer interface (§61), render graph, lists, sprites, textures and lights                | [Source](../../packages/render/src/index.ts) · [Tests](../../packages/render/tests/)                 |
| [`animation`](../../packages/animation/README.md)           | 4    | Tweens, timelines, clips, tracks, mixers, state machines and blending                      | [Source](../../packages/animation/src/index.ts) · [Tests](../../packages/animation/tests/)           |
| [`physics`](../../packages/physics/README.md)               | 4    | Stable API for worlds, bodies, joints, queries, events, snapshots and solver adapters      | [Source](../../packages/physics/src/index.ts) · [Tests](../../packages/physics/tests/)               |
| [`render-webgl`](../../packages/render-webgl/README.md)     | 4    | WebGL 2 backend, pipelines and caches                                                      | [Source](../../packages/render-webgl/src/index.ts) · [Tests](../../packages/render-webgl/tests/)     |
| [`render-webgpu`](../../packages/render-webgpu/README.md)   | 4    | WebGPU backend, pipelines and compute                                                      | [Source](../../packages/render-webgpu/src/index.ts) · [Tests](../../packages/render-webgpu/tests/)   |
| [`render-canvas`](../../packages/render-canvas/README.md)   | 4    | Canvas 2D backend                                                                          | [Source](../../packages/render-canvas/src/index.ts) · [Tests](../../packages/render-canvas/tests/)   |
| [`render-svg`](../../packages/render-svg/README.md)         | 4    | SVG backend                                                                                | [Source](../../packages/render-svg/src/index.ts) · [Tests](../../packages/render-svg/tests/)         |
| [`ui`](../../packages/ui/README.md)                         | 4    | Widgets, layout, keyboard navigation and accessibility mirror                              | [Source](../../packages/ui/src/index.ts) · [Tests](../../packages/ui/tests/)                         |
| [`physics-rapier`](../../packages/physics-rapier/README.md) | 5    | Rapier 2D + 3D solver adapters (§102)                                                      | [Source](../../packages/physics-rapier/src/index.ts) · [Tests](../../packages/physics-rapier/tests/) |
| [`physics-box2d`](../../packages/physics-box2d/README.md)   | 5    | Box2D solver adapter for 2D                                                                | [Source](../../packages/physics-box2d/src/index.ts) · [Tests](../../packages/physics-box2d/tests/)   |
| [`physics-soft`](../../packages/physics-soft/README.md)     | 5    | Ropes, cloth and pressure bodies (§35)                                                     | [Source](../../packages/physics-soft/src/index.ts) · [Tests](../../packages/physics-soft/tests/)     |
| [`physics-physjs`](../../packages/physics-physjs/README.md) | 5    | PhysJS adapters for both dimensions (RFC 0010)                                             | [Source](../../packages/physics-physjs/src/index.ts) · [Tests](../../packages/physics-physjs/tests/) |
| [`fourJS`](../../packages/fourjs/README.md)                 | 6    | Umbrella exports, `Application` (§45) and Three.js compatibility entry points              | [Source](../../packages/fourjs/src/index.ts) · [Tests](../../packages/fourjs/tests/)                 |

`physics-soft` provides a separate simulation system for deformable bodies.
Choose a rigid-body solver through the [adapter contract](../guides/custom-solver-adapters.md).

## Conventions everything assumes

- **Right-handed, Y-up world — in 2D and 3D alike** (§7a). 2D gravity is
  negative Y. Front faces are CCW.
- **Radians** in all APIs; **all engine times are seconds** — tween and
  timeline durations included, never milliseconds.
- Math types are **mutable**; in-place methods return `this`; hot paths take
  `out` parameters; no steady-state per-frame allocation (§7b).
- Simulation advances in **fixed steps**; rendering runs at its own rate and
  interpolates between the previous and current simulation state (§10, §43).
- **Exactly one system owns a node's transform** at a time (§42); conflicts
  warn in development, never silently overwrite.
- Units are explicit (§40): default meter/kilogram/second/radian, but the
  1 unit = 1 meter assumption is never hard-coded.
- Imports use the umbrella package's subpaths, exactly as the examples do:

  ```ts
  import { Application } from "fourJS/application";
  import { Group, OrthographicCamera } from "fourJS/scene";
  import { Vector3 } from "fourJS/math";
  ```

## Current implementation status

The [MVP audit](../AUDIT-120.md) records evidence and limits for the
[implementation plan](../plans/IMPLEMENTATION_PLAN.md). Check [backend and solver support](../COMPATIBILITY.md)
and [Three.js r187 coverage](../R187-PARITY-STATUS.md) separately.

## Repository reports

These reports are generated locally and ignored by Git. Run `bun run docs:map`, `bun run graph` and `bun run graph:query` to create them.

Use the generated file inventory (`docs/Architecture/repo-tools/FILE_INVENTORY.md`) to locate a source file and see how the graph classifies the file.
Follow the dependency graph (`docs/Architecture/repo-tools/DEPENDENCY_GRAPH.md`) for imports and the layers (`docs/Architecture/repo-tools/dependency-layers.json`) for entry points.
Check names against package export surfaces (`docs/Architecture/repo-tools/package-export-surfaces.json`) and the package manifest.
Use the test import report (`docs/Architecture/repo-tools/TEST_COVERAGE.md`) to find tests that load an implementation.
Run `bun run coverage` for execution coverage.

1. Install `@danielsimonjr/repo-tools@2.17.0` on the command path.
2. Run `bun run tools:deps:full` from the repository root.
3. Run `repo-tools check . --docs=docs/Architecture` to compare the verification tables with a fresh graph.
4. Run `repo-tools docs check .` to check source comments.

`tools:deps` and `tools:deps:full` include tests. The scripts run `repo-tools map` and format the reports with Prettier.
Review duplicate names (`docs/Architecture/repo-tools/duplicate-symbols.md`) and unused export candidates (`docs/Architecture/repo-tools/unused-analysis.md`) in context.
A build script can load a file that has no static importer.

The local CI tools use a separate graph format for browser safety and the duplicate baseline.
To refresh those snapshots, run `bun run graph`
and `bun run graph:query`. Check results with `bun run graph:check`,
`bun run graph:duplicates` and `bun run graph:test`. Review
unused candidates (`docs/Architecture/unused-analysis.md`) against subpath exports and source
references before removing anything.

## Related documentation

- [Documentation index](../README.md) — choose a task or find a command
- [ARCHITECTURE.md](./ARCHITECTURE.md) — in-depth technical architecture: the
  frozen dependency matrix, the seams, determinism, the fixed-step loop
- [COMPONENTS.md](./COMPONENTS.md) — package-by-package breakdown
- [DATAFLOW.md](./DATAFLOW.md) — data-flow patterns through a frame
- [API.md](./API.md) — public API reference
- `docs/Architecture/DEPENDENCY_GRAPH.md` — autogenerated dependency analysis
- [TEST_COVERAGE.md](./TEST_COVERAGE.md) — historical execution coverage
- [../SPECIFICATION.md](../SPECIFICATION.md) — the working specification (§1–120 + lettered sections + appendices)
- [../POSITIONING.md](../POSITIONING.md) — why the project exists
- [../guides/README.md](../guides/README.md) — guides by task and Three.js r187 comparisons

## Verification

The graph includes tools, examples and tests. Run `bun run check-docs` to verify the package and guide catalogs.

| Claim                | Value     | Source                             |
| -------------------- | --------- | ---------------------------------- |
| totalTypeScriptFiles | generated | `repo-tools/dependency-graph.json` |
| entryRoots           | generated | `repo-tools/dependency-graph.json` |
