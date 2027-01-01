# fourJS - System Architecture

Start with the [package map](OVERVIEW.md#package-map) to locate a feature
or [follow a frame](DATAFLOW.md) to see the execution order. Section numbers refer
to the [specification](../SPECIFICATION.md). The [MVP audit](../AUDIT-120.md)
records tested capabilities and limits.

## Table of Contents

1. [System Overview](#system-overview)
2. [Architecture Principles](#architecture-principles)
3. [System Context](#system-context)
4. [Layering and the Frozen Dependency Matrix](#layering-and-the-frozen-dependency-matrix)
5. [The Seams](#the-seams)
6. [The Fixed-Step Loop](#the-fixed-step-loop)
7. [Transform Authority](#transform-authority)
8. [Components and Eventing](#components-and-eventing)
9. [Determinism Architecture](#determinism-architecture)
10. [Key Design Decisions](#key-design-decisions)
11. [Build & Packaging](#build--packaging)
12. [Testing Strategy](#testing-strategy)

---

## System Overview

fourJS is a unified JS/TS framework in which four coequal pillars — **Scene,
Render, Motion, Physics** (§3) — operate over one shared scene graph. 2D
shapes, 3D meshes, text, UI, rigid bodies, joints, and particle emitters all
participate in the same hierarchy, the same clock, and the same
transform-authority model.

### Key Statistics

Run `bun run check-docs` for package, example and test suite counts. The
[repository graph](repo-tools/dependency-graph.json) records imports and exports.
Run `bun run tools:deps:full` to regenerate the [reports](OVERVIEW.md#repository-reports).

### Package Distribution

The [package map](OVERVIEW.md#package-map) links each package to
its documentation, source and tests. The [component reference](COMPONENTS.md)
explains the interfaces between packages. For a named export, run
`bun run find-api Mesh` from the repository root, replacing `Mesh` with the symbol.

---

## Architecture Principles

### 1. One Scene Model

- Everything visible, animated, or simulated is a `Node` in one hierarchy
  (§6); 2D is 3D with `z = 0`, not a parallel system.
- One set of conventions everywhere: right-handed Y-up in both dimensions,
  radians, seconds (§7a/§7b).

### 2. Stable API / Adapter Split

- Application code targets `@fourjs/physics` and `@fourjs/render` interfaces —
  never a concrete solver or backend — except inside adapter/backend packages
  themselves.
- Adapters declare capability differences (`PhysicsCapabilities`) instead of
  silently diverging.

### 3. Determinism Is a Feature

- Fixed-step accumulator loop, seeded RNG, no wall-clock in simulation code,
  deterministic timeline evaluation, checksum tests with committed goldens
  (§33–34).

### 4. Single Transform Authority

- Exactly one system owns a node's transform (§42); conflicts produce
  development warnings, never silent overwrites.

### 5. Frozen Dependency Direction

- The package dependency matrix (implementation plan §3.1) is frozen; edges
  are never added or reversed casually. Where a contract must cross a
  forbidden edge, it is duck-typed and pinned by tests (see
  [The Seams](#the-seams)).

### 6. Honesty About Scope

- Unshipped features are staged with dated notes at their would-be home in
  the source (e.g. `STAGED_JOINT_TYPES`), never silently accepted
  and ignored. Package READMEs state real status.

---

## System Context

```
┌──────────────────────────────────────────────────────────────┐
│        Application code / examples / flagship demos          │
└──────────────────────────────┬───────────────────────────────┘
                               │ `fourJS` umbrella (§45 Application
                               │  composition root + subpath per package)
┌──────────────────────────────┴───────────────────────────────┐
│                        fourJS engine                        │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │ Pillar APIs (solver- and backend-independent)          │  │
│  │  scene   motion   animation   physics   render         │  │
│  │  + geometry, materials, input, text, ui, assets,       │  │
│  │    particles, serialization, diagnostics               │  │
│  └───────────────┬───────────────────────┬────────────────┘  │
│                  │ PhysicsSolverAdapter  │ Renderer (§61)    │
│                  │ + SolverBodyAccess    │                   │
│                  │ + SolverJointAccess   │                   │
│  ┌───────────────┴────────────┐  ┌───────┴────────────────┐  │
│  │ physics-rapier (2D + 3D)   │  │ render-webgl (WebGL 2) │  │
│  │ physics-box2d  (2D)        │  │ render-webgpu (shipped)│  │
│  │ physics-physjs (2D + 3D)   │  │ render-canvas (2D)     │  │
│  │                            │  │ render-svg (retained)  │  │
│  └───────────────┬────────────┘  └───────┬────────────────┘  │
│                  │                       │                   │
│  ┌───────────────┴───────────────────────┴────────────────┐  │
│  │ Foundation: core (events/components/errors/RNG/JSON)   │  │
│  │             math (vectors/matrices/quaternion/color)   │  │
│  └────────────────────────────────────────────────────────┘  │
└──────────────────────────────┬───────────────────────────────┘
                               │
                ┌──────────────┴──────────────┐
                │  Browser platform           │
                │  WebGL 2 · Rapier wasm ·    │
                │  pointer events · rAF       │
                └─────────────────────────────┘
```

### External Actors

1. **Application code**: TypeScript/JavaScript apps importing `fourJS/*`
   subpaths (or individual `@fourjs/*` packages).
2. **Rapier wasm** (`@dimforge/rapier2d-compat` / `rapier3d-compat`, pinned
   0.21.0): loaded asynchronously inside adapter `initialize()`; outside the
   §86 payload budget.
3. **The browser** supplies WebGPU, WebGL 2, Canvas 2D or SVG, pointer events and `requestAnimationFrame`.
   Headless composition (no renderer) is a supported mode — the scene graph
   deterministically steps without one.

---

## Layering and the Frozen Dependency Matrix

The [package dependencies](COMPONENTS.md#package-dependencies) list the direct
imports declared by the workspace manifests, grouped by build order.
The [original plan](../plans/IMPLEMENTATION_PLAN.md) §3.1 records the initial
matrix. Later decisions include the [PhysJS adapter](../rfcs/0010-physjs-solver-adapter.md).

Start with [the package map](OVERVIEW.md#package-map) to find the
owner of a feature. Check [shared rules](OVERVIEW.md#where-shared-rules-live)
before adding a second implementation.

### Why the matrix is frozen

**Decision**: fix the complete dependency matrix up front; never add or
reverse an edge without an owner decision (RFC/ADR per §95).

**Rationale**:

- The implementation was executed as parallel work packets by subagents;
  packets could only run concurrently because their packages sat in the same
  wave with disjoint file sets. A mutable graph would have serialized
  everything.
- Every edge is a permanent public coupling (workspace `dependencies`,
  `tsconfig` project references, publish-time peer surface). Freezing forces
  each would-be edge through a deliberate decision instead of an expedient
  import.
- CI builds the package graph with `bun run graph`.
  `bun run graph:check` detects browser entry points that reach a `node:` builtin.
  `bun run graph:duplicates` compares duplicate names with the accepted baseline.

**Trade-offs**:

- Packages share low-level rules through `core`. For instance, diagnostics
  and physics both use the [checksum encoder](../../packages/core/src/checksum.ts).
  Each caller still chooses the fields and the order in which it visits them.
- Some contracts span packages without a direct import. The particle and render
  packages agree on the instance stride `PARTICLE_INSTANCE_FLOATS`.
- `animation` and `physics` may not import each other. `scene` is
  their shared home, which is why `PoseTarget`, `PoseBuffer`, and the
  transform-authority machinery live in `@fourjs/scene` rather than either
  pillar.

The [generated graph](DEPENDENCY_GRAPH.md) and
[`dependency-summary.compact.json`](dependency-summary.compact.json)
describe package dependencies. The [current workspace inventory](COMPONENTS.md#package-dependencies)
includes PhysJS and the soft-body system. The [overview](OVERVIEW.md#current-implementation-status)
lists the commands to regenerate and check these reports.

---

## The Seams

Three seams keep the engine's promises about pluggability. Two are explicit
interfaces; the third is a set of deliberate duck-typed contracts.

### Seam 1: The Physics Solver Adapter

The stable `@fourjs/physics` API (`PhysicsWorld`, `RigidBody`, `Collider`,
joints, queries) sits above `PhysicsSolverAdapter` (§37):

- `name`, `version`, `capabilities` (`PhysicsCapabilities`: dimensions, joint
  types, CCD modes, determinism tier, snapshot/query support);
- `initialize()` (may return a Promise — Rapier's wasm loads here);
- create/destroy for bodies, colliders, joints; `step`;
- `drainEvents` — physics events are **pulled after `step`**, never delivered
  as callbacks from inside the solver;
- scene↔solver sync, the §30 query set, optional snapshot support, `dispose`.

Implementation surfaced two engine seams **beyond** §37's sketch, defined in
`@fourjs/physics` and mirrored member-for-member by every adapter (future
adapters must implement both):

- **`SolverBodyAccess`** — per-handle transform/velocity/force/kinematic
  accessors, in-place body retyping via `setBodyType` (kinematic↔dynamic
  transitions preserve handle, id, colliders, and mass), and
  `getBodyCenterOfMass`.
- **`SolverJointAccess`** — live joint commands (`setJointLimits`,
  `setJointMotor`) and joint statistics.

The Rapier adapters, `Rapier2dAdapter` and `Rapier3dAdapter`, use
`@dimforge/rapier{2d,3d}-compat@0.21.0`. Capability honesty, measured rather
than assumed:

- Rapier exposes **no joint-reaction getters**, so `reportsJointReactions`
  is `false` and breakable joints are refused (§28 breakage semantics were
  proven via scripted adapters instead).
- Rapier's motor `maxTorque`/`maxForce` is a force-based **gain**, not §28's
  hard cap — a recorded deviation, cross-referenced in the stable API docs.
- Restitution combine is forced to `Max` (Rapier's default `Average`
  contradicts Appendix A); custom §32 sleep thresholds use fixed-step timers
  in both Rapier adapters.
- Adapters own **monotonic, never-reused body ids** (Rapier handles are
  unordered doubles), which is what gives §33 checksums a stable visit order.

[Box2D](../../packages/physics-box2d/README.md) provides a 2D rigid-body
adapter. [PhysJS](../../packages/physics-physjs/README.md) provides 2D and 3D
adapters. The [compatibility tables](../COMPATIBILITY.md) list the capabilities
declared by each solver. [Soft bodies](../guides/soft-bodies.md) use a dedicated
fixed-step system for rope, cloth and pressure meshes.

### Seam 2: The Renderer Interface

`@fourjs/render` defines the backend-independent surface (§61):

- The `Renderer` interface plus `NullRenderer` (headless tier).
- **Render lists**: scene traversal compiles renderables into compact render
  items (§64) via `buildRenderList`, and `buildInterpolatedRenderList`
  produces §43 interpolation-aware items. Item kinds — unlit, lit, sprite,
  particles — are discriminated by `material.kind` (with an `"unlit"`
  fallback), never `instanceof`.
- Backend-independent `collectSceneLights` collects the scene ambient term,
  visible lights, their layer masks and shadow parameters into a shared record.

WebGL 2 and WebGPU render GPU materials. Canvas 2D draws supported items
through a 2D context. SVG projects geometry into retained DOM elements. An
application can pass a renderer instance, request a registered backend by
name, or use `renderer: "auto"` to select among the backends it registered.
See the [backend guide](../guides/custom-renderer-backends.md) and
[capability tables](../COMPATIBILITY.md).

### Seam 3: Duck-Typed Cross-Package Contracts

Where two packages must agree on a shape but the frozen matrix forbids the
edge, the contract is **duck-typed** — structurally identical types declared
on both sides, with drift caught by tests rather than the compiler:

| Contract                                                                                                            | Sides                       | Forbidden edge                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ParticleDrawable` (instanced particle data for the render list) and the particle system's `SimulationSystem` shape | `render` ↔ `particles`      | `particles` may only see core/math/scene; `render` never sees `particles`                                                                                                               |
| `PARTICLE_INSTANCE_FLOATS` (instance stride)                                                                        | duplicated constant in both | same                                                                                                                                                                                    |
| `ReplayTarget` duck-types `PhysicsWorld` (apps wrap world + input-applier)                                          | `diagnostics` ↔ `physics`   | no edge either direction                                                                                                                                                                |
| Debug-draw providers (`DebugBodyAccess`, `DebugJointAccess`, …) accept solver-access shapes structurally            | `diagnostics` ↔ `physics`   | same                                                                                                                                                                                    |
| Light discovery (`isDirectionalLightSource` brand + ambient duck-read)                                              | `render` → `scene`          | edge **exists** — duck-typed anyway so `render-webgl`'s doubles-only tests can fake lights; here drift _is_ type-pinned (render's tests assign the real scene classes to the contracts) |

These interfaces let a consumer request just the fields it uses. Cross-package
tests check that the real classes satisfy those interfaces. Run
`bun run graph:duplicates` against a fresh graph to compare duplicate symbols
with the [accepted baseline](duplicate-baseline.json).

---

## The Fixed-Step Loop

The main loop (§10) is the canonical fixed-step accumulator, and it is the
spine every pillar hangs from:

```
frame time ──► accumulator ──► while (accumulator ≥ fixedDeltaTime):
                                   fixedUpdate (simulation, in system order)
                                   accumulator -= fixedDeltaTime
               (clamped at maximumSubSteps, default 5 — excess time is
                DROPPED and surfaced via TimeState.droppedTime)
               alpha = accumulator / fixedDeltaTime   // in [0, 1]
               update  (per-frame listeners)
               render  (interpolated by alpha)
```

- **`TimeState`** (§9) distinguishes real, render, simulation, scaled, and
  unscaled time; every field is in **seconds**; animation time is clip-local.
- **Systems, not callbacks**: simulation work registers as
  `SimulationSystem`s in the `SystemRegistry` (§39) with explicit numeric
  priorities — nothing edits the scheduler directly. Registered priorities in
  effect: pose-target capture 299, `AnimationSystem` 300
  (`PRIORITY_ANIMATION_TARGETS`), `MotionSystem` 400, particles 500
  (`PRIORITY_PARTICLES`). The canonical §39 ordering is: input → commands →
  animation targets → kinematics → forces → physics solve → constraint solve
  → sensor update → collision event dispatch → snapshot → render
  interpolation.
- World matrices resolve **per fixed step** (spec rev 1.3); `Application`
  resolves world transforms before `update`/`render` listeners fire.
- **Interpolated rendering** (§43): each fixed step, a snapshot system
  captures poses into the scene-side `PoseBuffer` (one store, lerp for
  positions, slerp for rotations); `buildInterpolatedRenderList` blends
  previous→current by `interpolationAlpha`. A skinned item's palette is
  the product of those composed locals (`Skeleton.update(skinRoot,
worldOf)`), not a lerp of `jointMatrices`. Render interpolation **never
  feeds back** into simulation state.
- One deliberately frozen wart: the accumulator's ULP drift can fire a
  boundary-sitting timeline marker one step late; this is pinned in a golden
  (`golden/phase4.json`) rather than papered over.

See [DATAFLOW.md](./DATAFLOW.md) for the step-by-step path of one frame.

---

## Transform Authority

§42 answers the question every hybrid engine fumbles: _who is allowed to
write this node's transform?_

```ts
type TransformAuthority =
  | "manual"
  | "animation"
  | "kinematic"
  | "physics"
  | "blended"
  | "constraint"
  | "network";
```

- Exactly one system owns a node's transform at a time. Any other writer
  triggers `warnAuthorityConflict` (a development warning — never a silent
  overwrite, never a hard crash in production).
- Within the animation pillar, same-property conflicts resolve by a
  **last-started-wins claim registry** shared by `Tween` and
  `AnimationMixer`, with a dev warning.
- `"blended"` selects the §19 physics-animation pipeline as the single owner:
  **animation target pose → kinematic modification → physics solve →
  interpolated render pose.** Concretely: `PoseTarget` (in `@fourjs/scene`, the
  shared home) carries the animated target; per-body `physicsWeight` /
  `animationWeight` live on `RigidBody` (independent, normalized at use);
  feed and publish happen **inside `PhysicsWorld.step`** — there is no
  separate blend system. Applications using blending must register the
  pose-target capture system (priority 299); weight extremes are bit-identical
  to pure physics / pure target, and kinematic↔dynamic transitions retype the
  solver body in place via `SolverBodyAccess.setBodyType`.

The one-owner rule is also what makes authority _handover_ an explicit,
observable act — e.g. the drag example performs the §42 untrack + handover
pair rather than writing a physics-owned transform behind the solver's back.

---

## Components and Eventing

### Component Model (§6a, decisions D1/D2)

- `Node` is **single inheritance**: `abstract class Node extends
EventEmitter<NodeEventMap>` — no TypeScript mixins (declaration-emit and
  generic-widening hazards). Components live in an internal
  `ComponentRegistry`; Node delegates
  `addComponent`/`getComponent`/`removeComponent`.
- Components are classes carrying `static readonly typeName`; the registry is
  keyed by `typeName`, **one component per type per node**, with explicit
  lifecycle (`onAttach`/`onDetach`/`dispose`).
- `RigidBody`, colliders, and `MotionComponent` are components — not `Node`
  subclasses. Joints, by contrast, register on the **world**
  (`world.addJoint`), not as components (a recorded plan decision).
- Serialization round-trips components through a `ComponentSerializerRegistry`
  keyed by component class (§79).

### Eventing (§6b)

- One typed `EventEmitter` serves nodes and the application; `on` returns an
  unsubscriber; emit during dispatch **queues and defers** rather than
  re-entering (while the system registry deliberately _throws_ on re-entrancy
  — protecting §34 replay).
- Event maps are extended across packages by TypeScript **declaration
  merging**, not new edges: `@fourjs/input` augments `NodeEventMap` via
  `declare module "@fourjs/scene"`; the §29 collision keys merge into
  `RigidBodyEventMap` the same way.
- Input events propagate **capture → target → bubble** (§72), with
  `capture:`-prefixed listener keys on the propagating pointer types.
- Physics events are collected by the adapter and dispatched **after each
  fixed step** (§39 step 9, after the sensor update) via `drainEvents` —
  never from inside the solver step.

---

## Determinism Architecture

Determinism (§33) is tiered — `none | same-runtime | same-platform |
cross-platform` — and the shipped target is **same-runtime**: same solver,
same timestep, same input sequence, no nondeterministic multithreaded paths.
The architecture makes that a testable property rather than a hope:

1. **Seeded randomness.** `SeededRandom` (xorshift128 with splitmix32
   seeding) lives in `@fourjs/core`; engine code never touches `Math.random`.
   RNG _draw counts_ are part of the contract — e.g. particle spawning burns
   a fixed 4 draws per spawn even for dropped spawns, so pool capacity is
   part of the stream.
2. **Stable iteration order.** Checksums visit bodies (including sleeping
   ones) in monotonic body-id order — ids the adapters mint themselves,
   because Rapier handles are unordered.
3. **Checksums.** [Core](../../packages/core/src/checksum.ts) rounds each value
   to a 1e-6 grid and feeds the grid index to FNV-1a. It rejects non-finite
   values and unsafe indices. Diagnostics exposes `createChecksum` and
   `hashFloats`. [Rigid bodies](../../packages/physics/src/world-checksum.ts)
   and [soft bodies](../../packages/physics-soft/src/soft-body.ts) use the
   same encoder. [Determinism tests](../../tests/determinism/checksum.test.ts)
   check the results across processes.
4. **Snapshots (§34).** `PhysicsWorld.createSnapshot()` /
   `restoreSnapshot()` with versioned envelopes carrying the body-id
   registry; restore refuses mismatched world configuration field-by-field
   (dimension, resolved gravity, sleeping, determinism, solver iterations)
   when the snapshot carries it. The §79/§34 boundary is measured: a
   contact-free scene save round-trips **bit-identically for 200 further
   steps**, while an in-contact save diverges only through solver warm-start
   state — §34 snapshots carry that state, §79 scene documents deliberately
   don't.
5. **Replay.** `ReplayRecorder` (recording is non-perturbing — proven, since
   Rapier's snapshot is a pure read) produces a versioned, canonically
   validated JSON document (`LATEST_REPLAY_FORMAT_VERSION`, with a document
   declaring the lowest supported version that expresses it; strict
   canonical base64); `ReplayPlayer` owns bookkeeping only while the host
   supplies the step function, with checksum verification as the runtime
   signal that the pairing is right. The Phase 10 exit proof: record →
   bit-identical replay (240/240 checksums) → snapshot-seek → frame-by-frame
   inspection of contact geometry at the exact recorded steps → exact slow
   motion.
6. **Determinism test suites** live in `tests/determinism/` with eight
   goldens mapping 1:1 to determinism specs; even the 2D and 3D Rapier
   solvers are proven bit-identical on mirrored scenarios.

---

## Key Design Decisions

### 1. Why Four Coequal Pillars over One Scene Graph?

**Decision**: Scene, Render, Motion, and Physics are peers over a single
shared hierarchy (§3), rather than a renderer with bolted-on subsystems.

**Rationale**: the target audience's pain is _integration_ — separate scene
models, clocks, and conventions. One graph means picking, animation, physics,
text, and UI compose without glue code; the §118 flagship criterion is
explicitly "one motion-capable engine, not a graphics library with physics
bolted on."

**Trade-offs**: the base `Node` must stay lightweight while serving every
pillar — hence components (§6a) instead of a deep inheritance tree.

### 2. Why a Stable Physics API over Solver Adapters?

**Decision**: users write against `@fourjs/physics`; solvers plug in beneath
`PhysicsSolverAdapter` + `SolverBodyAccess`/`SolverJointAccess` (§37).

**Rationale**: excellent solvers already exist (Rapier); fourJS adapts
rather than reinvents. The adapter boundary also localizes solver quirks —
Rapier's motor-gain semantics, missing joint reactions, restitution defaults
— as _recorded capability differences_ instead of leaking them into user
code.

**Trade-offs**: the stable API can only promise what the weakest relevant
capability allows; features a solver cannot honor are refused loudly (e.g.
breakable joints on Rapier) rather than approximated silently.

### 3. Why Duck-Typed Contracts Instead of New Edges?

See [Seam 3](#seam-3-duck-typed-cross-package-contracts). **Decision**: keep
the matrix frozen; duck-type the handful of cross-pillar shapes.
**Trade-off**: compiler-invisible drift, bought back with contract tests and
the duplicate-symbol CI gate.

### 4. Why Fixed-Step Simulation + Interpolated Rendering?

**Decision**: physics and simulation advance on a fixed accumulator clamped
at `maximumSubSteps`; rendering runs at display rate and interpolates (§10,
§43).

**Rationale**: stable integration, bounded per-frame simulation cost, and —
decisive for this project — _determinism and replay_, which variable-step
loops structurally cannot offer. Dropped time is surfaced
(`TimeState.droppedTime`), never hidden.

**Trade-offs**: rendered state lags true simulation state by up to one fixed
step, and boundary-timing artifacts (the pinned ULP-drift golden) must be
documented rather than wished away.

### 5. Why Single Transform Authority?

**Decision**: one enum, one owner per node, warnings on conflict (§42);
`"blended"` is itself an authority selecting the §19 pipeline.

**Rationale**: "tween fights physics for the same transform" is the classic
glue-stack bug; making ownership explicit turns it into a visible handover.

**Trade-offs**: legitimate multi-writer scenarios must be expressed through
the blending pipeline or explicit handovers, which is more ceremony than
last-write-wins.

### 6. Why Was the Whole Dependency Matrix Pre-Decided?

See [Layering](#layering-and-the-frozen-dependency-matrix). The plan's
work-packet execution model (parallel subagents, disjoint file sets,
wave-ordered dispatch) required a graph that could not shift underfoot; the
matrix doubles as the permanent architectural constraint, now machine-gated
in CI.

---

## Build & Packaging

Run the [contributor commands](../../CONTRIBUTING.md#2-commands) from the
repository root. The [root manifest](../../package.json) pins Bun and the
TypeScript 7 compiler. Each package builds with `tsc -b` and its own
`tsconfig.build.json`. Project references follow the dependency matrix.
Relative imports use `.js` suffixes for NodeNext resolution.

The root build starts with [wasm-kernels](../../packages/wasm-kernels/package.json).
The [build script](../../packages/wasm-kernels/scripts/build-wasm.mjs) compiles AssemblyScript sources before TypeScript builds the package.
Geometry, particles, soft bodies and rendering depend on the kernels.
The [geometry example](DATAFLOW.md#vertex-normals) shows when the caller uses JavaScript instead.
The [inventory](repo-tools/FILE_INVENTORY.md) can mark AssemblyScript sources as orphans because the build reads them by filename.

The [docs workspace](../../tools/docs/package.json) pins TypeScript 6 because
TypeDoc uses its compiler API. Keep this dependency local to that workspace.
Run `bun run typecheck:ts6` to check that both compilers can read the sources.

The [umbrella export map](../../packages/fourjs/package.json) defines public
ES module paths. The [release workflow](../../.github/workflows/release.yml)
uses Changesets and [stages the published names](../../tools/apply-publish-names.mjs).
See [import spellings](API.md#import-spellings) for the corresponding npm names.

- `bun run size` checks [gzip budgets](../../.size-limit.json) after `bun run examples:build`.
- `bun run graph:check` checks browser entry points. `bun run graph:duplicates` checks for new duplicate symbols.
- `bun run check-spec` verifies specification numbering, headings and references.
- `bun run coverage` checks each package against the 95% thresholds.

---

## Testing Strategy

### Test Pyramid

```
            /\
           /  \
          / Browser / visual \        Playwright tests (pixel goldens,
         /______________________\     interactions and example apps)
        /                        \
       /  Cross-package suites    \   Tests in tests/{integration,
      /____________________________\  visual,determinism}/
     /                              \
    /      Unit tests (colocated)    \  Tests, per package,
   /__________________________________\ coverage ≥ 95% everywhere
  /                                    \
 /   Benchmarks (committed records)     \  benchmarks/ harness
/________________________________________\
```

### Test Organization

| Location             | Purpose                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| `packages/*/tests/`  | Unit tests, colocated per package (§92)                                                                     |
| `tests/integration/` | Cross-package workflows (scene + renderer, physics + interpolation, blending round trips)                   |
| `tests/visual/`      | Playwright pixel-golden project (SwiftShader-to-SwiftShader goldens in `tests/visual/*-snapshots/`)         |
| `tests/determinism/` | Checksum/golden suites; identical inputs ⇒ identical digests, snapshot restore reproduces subsequent states |
| `tests/browser/`     | Browser interaction gates (ANGLE/SwiftShader-pinned Chromium)                                               |
| `benchmarks/`        | Performance harness with committed measurement records                                                      |

Unit tests use a fake WebGL context and scripted solver adapters to exercise
cases that are hard to trigger in a browser. Integration and browser tests
exercise the implementations together.

See the [test inventory](../../tests/README.md) for current commands and the
[coverage report](TEST_COVERAGE.md) for historical counts. [Benchmarks](../../benchmarks/README.md)
record performance for particular workloads and machines.

---

## Conclusion

The fourJS architecture prioritizes:

- **Unification**: one scene graph, one clock, one set of conventions across
  2D/3D, animation, and physics
- **Determinism**: fixed-step simulation, seeded RNG, checksums, snapshots,
  and replay as first-class, tested requirements
- **Pluggability**: stable APIs above the solver-adapter and renderer seams,
  with capabilities declared instead of assumed
- **Discipline**: a frozen, machine-gated dependency matrix; single-authority
  transforms; staged features marked honestly with dated notes
- **Verifiability**: every claim above traces to the spec (§N), the
  implementation plan, or a committed measurement

Related: [OVERVIEW.md](./OVERVIEW.md) · [COMPONENTS.md](./COMPONENTS.md) ·
[DATAFLOW.md](./DATAFLOW.md) · [API.md](./API.md) ·
[DEPENDENCY_GRAPH.md](./DEPENDENCY_GRAPH.md) ·
[TEST_COVERAGE.md](./TEST_COVERAGE.md)

---

## Verification

The [documentation workflow](../../.github/workflows/doc-gates.yml) checks the cycle counts against a fresh graph. Type-only imports do not execute at runtime.

| Claim                | Value     | Source                                                    |
| -------------------- | --------- | --------------------------------------------------------- |
| runtimeCircularDeps  | 0         | [dependency-graph.json](repo-tools/dependency-graph.json) |
| typeOnlyCircularDeps | generated | [dependency-graph.json](repo-tools/dependency-graph.json) |
