# fourJS — Project Overview

_"One scene. Every dimension. Everything moves."_

A unified TypeScript framework combining 2D, 2.5D, and 3D graphics with
animation, motion systems, and physics in a **single shared scene model**: 2D
shapes, 3D meshes, text, UI, rigid bodies, joints, and particle emitters all
live in one scene graph with one clock, one transform-authority model, one
event system, and one set of conventions. Deterministic fixed-step simulation
with snapshots and replay is a first-class requirement, not an afterthought.

Workspace packages are `@fourjs/*`-scoped (umbrella: `fourJS`); they publish as
**`@danielsimonjr/fourjs`** (umbrella) and **`@danielsimonjr/fourjs-<name>`**
(sub-packages). The in-repo release line is **0.1.0** (`CHANGELOG.md`,
2026-09-13). Consumers import the umbrella subpaths (`fourJS/…`); workspace
names stay `@fourjs/*`.

Section references like "§42" mean [`docs/SPECIFICATION.md`](../SPECIFICATION.md)
numbering — the working reference whose current revision is whatever tops the
amendments table at its top. The outward-facing why-exist case is
[`docs/POSITIONING.md`](../POSITIONING.md).

## Why it exists, in one paragraph

An interactive 2D/3D web app today is an integration project: three.js for 3D,
Pixi or Canvas for 2D, Rapier or Matter for physics, GSAP for animation, DOM
for UI — five libraries, five scene models, five clocks, five coordinate
conventions. The glue is where projects bleed: render meshes chasing physics
bodies a frame late, tweens fighting physics for the same transform,
milliseconds in one API and seconds in another, and no story for determinism
or replay. fourJS's bet is that **the integration itself is the product**.
The first audience is engineering/simulation web apps and digital twins (which
need determinism, replay, explicit units, and mixed 2D diagrams + 3D models),
then interactive-content developers, then games.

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
| Text                       | Bitmap, SDF and MSDF atlases. Optional HarfBuzz shaping, bidi paragraphs, font fallback, rich spans and path layout.                                                            |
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
into [DEPENDENCY_GRAPH.md](./DEPENDENCY_GRAPH.md); the layering rules and the
frozen dependency matrix behind it are explained in
[ARCHITECTURE.md](./ARCHITECTURE.md).

## Package map (25 packages)

The 24 scoped packages support the `fourJS` umbrella. Waves group packages by their workspace dependencies. See [Components](COMPONENTS.md#package-dependencies) for direct imports.

| Package          | Wave | Responsibility                                                                                                                                             | Status                    |
| ---------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `core`           | 1    | Eventing (§6b), component model (§6a), `FourError` (§89), disposal (§83), `SeededRandom`, JSON utilities                                                   | Shipped                   |
| `math`           | 1    | Vector2/3/4, Matrix3/4, Quaternion, `ColorRGBA`, math conventions (§7b)                                                                                    | Shipped                   |
| `scene`          | 2    | Node/Group/Scene, transforms, cameras + viewports (§47–48), directional/hemisphere/point/spot lights, transform authority (§42), `PoseBuffer`/`PoseTarget` | Shipped                   |
| `geometry`       | 2    | `BufferGeometry` + 2D primitives + eleven §53 3D primitives (box, plane, and the nine revolution/sweep builders)                                           | Shipped                   |
| `materials`      | 2    | `UnlitMaterial`, `LitMaterial`, `SpriteMaterial`, `StandardMaterial`, `NodeMaterial` (§57–§60)                                                             | Shipped                   |
| `assets`         | 2    | `AssetManager`, built-in loaders, `ImageAsset`, glTF 2.0 core (§76, §78)                                                                                   | Shipped                   |
| `motion`         | 3    | Clock/`TimeState`, §10 scheduler, §39 system registry, `MotionComponent`, integrators, trajectories, kinematics, steering, PID, IK                         | Shipped                   |
| `input`          | 3    | Pointer input, propagation, picking, dragging (§71–72)                                                                                                     | Shipped                   |
| `serialization`  | 3    | `SceneDocument`, validation, migrations (§79–80)                                                                                                           | Shipped                   |
| `diagnostics`    | 3    | Checksums, replay recorder/player, debug draw, solver stats (§33–34, §84)                                                                                  | Shipped                   |
| `particles`      | 3    | Emitters, SoA pools, §27 force fields (§36)                                                                                                                | Shipped                   |
| `text`           | 3    | Bitmap font, glyph atlas, layout (§56 MVP); opt-in HarfBuzz shaping (`@fourjs/text/harfbuzz`)                                                              | Shipped                   |
| `render`         | 3    | §61 `Renderer` interface, render lists, sprites, textures, light collection                                                                                | Shipped                   |
| `animation`      | 4    | Tweens, easing, timelines, clips/tracks, mixer, animation system (Part III)                                                                                | Shipped                   |
| `physics`        | 4    | The stable physics API: world, bodies, colliders, joints, queries, adapter contract (§101)                                                                 | Shipped                   |
| `render-webgl`   | 4    | WebGL 2 backend: structural GL seam, caches (§62)                                                                                                          | Shipped                   |
| `render-webgpu`  | 4    | WebGPU backend — unlit/sprite/lit/standard, clips, shadows, compute, node materials (§62)                                                                  | Shipped (R-1, 2026-08-29) |
| `render-canvas`  | 4    | Canvas 2D backend                                                                                                                                          | Shipped                   |
| `render-svg`     | 4    | SVG backend                                                                                                                                                | Shipped                   |
| `ui`             | 4    | Retained-mode widgets, layout, keyboard traversal, `WidgetSkin` seam (§73–75)                                                                              | Shipped                   |
| `physics-rapier` | 5    | Rapier 2D + 3D solver adapters (§102)                                                                                                                      | Shipped                   |
| `physics-box2d`  | 5    | Box2D solver adapter                                                                                                                                       | Shipped                   |
| `physics-soft`   | 5    | Soft bodies / deformables (§35, not a solver adapter)                                                                                                      | Shipped                   |
| `physics-physjs` | 5    | PhysJS adapters for both dimensions (RFC 0010)                                                                                                             | Shipped                   |
| `fourJS`         | 6    | Umbrella: the §45 `Application` composition root + one namespace/subpath per package                                                                       | Shipped                   |

[`physics-soft`](../../packages/physics-soft/README.md) provides deformable bodies and a simulation system. Rigid-body solver registration is separate.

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

All thirteen phases of the implementation plan (§103–§113a, executed via
[`docs/plans/IMPLEMENTATION_PLAN.md`](../plans/IMPLEMENTATION_PLAN.md)) are
closed, and the §120 MVP audit stands at **43/43 items shipped-or-MVP**. Test
and payload counts live in [`COMPATIBILITY.md`](../COMPATIBILITY.md) and the
coverage gates — they are not restated here so this paragraph cannot rot.

The [MVP audit](../AUDIT-120.md) records current evidence and limits by capability.
In particular, the [joint descriptor](../../packages/physics/src/descriptors.ts)
and [validation tests](../../packages/physics/tests/joints.test.ts) retain the
native descriptor boundary. [Distance and gear constraints](../../packages/physics/src/projected-joints.ts) run after the native solve. A rope limits maximum separation
and cannot stand in for a rigid distance constraint.

For a fresh inventory run `bun run graph` followed by `bun run graph:query`.
The latter refreshes reverse dependencies and browser safety. Run
`bun run graph:check`, `bun run graph:duplicates` and `bun run graph:test`
to check the results. Committed reports describe the dates printed in them.
Check candidates in [unused-analysis.md](unused-analysis.md) against subpath
exports and source references before removal. For instance, HarfBuzz registers
the bidi hook in [its entry point](../../packages/text/src/harfbuzz/index.ts),
and [the GL program](../../packages/render-webgl/src/gl-program.ts) reserves
attribute locations 8 and 9 for a second joint and weight stream.

## Related documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — in-depth technical architecture: the
  frozen dependency matrix, the seams, determinism, the fixed-step loop
- [COMPONENTS.md](./COMPONENTS.md) — package-by-package breakdown
- [DATAFLOW.md](./DATAFLOW.md) — data-flow patterns through a frame
- [API.md](./API.md) — public API reference
- [DEPENDENCY_GRAPH.md](./DEPENDENCY_GRAPH.md) — autogenerated dependency analysis
- [TEST_COVERAGE.md](./TEST_COVERAGE.md) — test-coverage report
- [../SPECIFICATION.md](../SPECIFICATION.md) — the working specification (§1–120 + lettered sections + appendices)
- [../POSITIONING.md](../POSITIONING.md) — why the project exists
- [../guides/README.md](../guides/README.md) — the thirteen prose guides (§93)

<!-- repo-map:no-verification -->

## Verification

`repo-tools check` does not check this document, because it states no number that the gate measures.
The package count in the package map is a hand count. Test and payload counts are not stated here.
