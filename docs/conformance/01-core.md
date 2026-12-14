# Scene, motion and animation requirements

Review of [the specification](../SPECIFICATION.md) for #1641. The references below are implementation and test pairs. For example, `scene/node` identifies `packages/scene/src/node.ts` and `packages/scene/tests/node.test.ts`. Where a test uses JavaScript its extension is .test.mjs. An explicit path or second name identifies a different fixture. Integration tests live in `tests/integration/`. Examples establish composition, not device performance.

### 1. Vision

- 2D, 2.5D and 3D share a 3D hierarchy and camera projections. See `scene/transform`, `scene/camera` and `examples/mixed-scene`.
- Vector geometry and raster textures reach draw items through `render/render-list`. See `shape-rendering.test.ts` and `webgpu-sprites-text.test.ts`.
- Text, UI and input share application updates. See `text-rendering.test.ts`, `ui-a11y-mirror.test.ts` and `input/src/pointer-events.ts` and `input/tests/pointer.test.ts`.
- Animation and motion drive time-dependent state through `animation/animation-system` and `motion/systems`.
- Rigid bodies, constraints and joints use `physics/world` and `physics-joints.test.ts`. Soft bodies and GPU particle simulation have separate `physics-soft/src/pbd.ts`, `physics-soft/tests/soft-solver.test.ts` and `webgpu-gpu-particles.test.ts` fixtures.
- Engineering, scientific simulation and GPU computation have concrete examples in `examples/flagship/motor-digital-twin`, `motion/integrators` and `render/compute`.

### 2. Core Design Principle

- One scene holds static geometry, animated nodes, cameras, lights, models, diagrams and widgets. See `scene/scene`, `render/render-list` and `examples/flagship/one-scene-everything-moves`.
- Bodies, constraints, motors, sensors, emitters and controllers can participate via components and systems. The graph need not own every solver handle. See `application-physics.test.ts`, `physics-joints.test.ts`, `render/particles` and `animation/animation-system`.

### 3. Four Architectural Pillars

- Scene ownership, hierarchy, visibility and grouping use `scene/node` and `scene/src/group.ts` with `scene/tests/group-order.test.ts`.
- WebGPU, WebGL 2, Canvas, SVG and headless selection use application registration and fallback. See `backend-selection.test.ts` and `fourjs/application`. Headless execution does not draw pixels.
- Velocity, acceleration, deterministic paths, procedural control and interpolation use `motion/motion-component`, `motion/trajectories` and `scene/interpolation`.
- Forces, impulses, fields, mass and constraints feed a solver. See `physics/rigid-body`, `physics-force-fields.test.ts` and `physics-joints.test.ts`.
- Animation supplies targets, kinematics prescribes poses and dynamics solves them. See the authority handoff and controlled blend in `physics-blending.test.ts`.

### 4. Goals

1. Shared 2D and 3D graph — `scene/node` and `examples/mixed-scene`.
2. Registered animation and motion — `animation/animation-system` and `motion/systems`.
3. Common 2D and 3D world — `physics/world` and `physics-rapier.test.ts`.
4. Fixed-step scheduling — `motion/scheduler`.
5. Logical poses independent of rendering — `scene/interpolation` and `application-physics.test.ts`.
6. Solver replacement — `physics/src/adapter.ts` and `physics-solvers.test.ts`.
7. Body, collider, force, impulse and sensor operations — `physics/rigid-body`, `physics/tests/world-colliders.test.ts` and `physics/tests/world-transitions.test.ts`. Constraints and joints — `physics/tests/world-joints.test.ts`.
8. Keyframe, procedural, skeletal, morph, path and physics-driven animation — §§12–14 and 19 below.
9. Render interpolation — `scene/interpolation` and `interpolated-skin-palettes.test.ts`.
10. Workers and GPU acceleration — `core/split-simulation` and `webgpu-gpu-particles.test.ts`.
11. Engineering and numerical simulation — `motion/pid`, `motion/integrators` and the motor twin.
12. Serialization, replay, inspection and reproducibility — `scene-roundtrip.test.ts`, `physics-replay.test.ts`, `diagnostics/debug-draw` and `diagnostics/checksum`. Same-runtime replay is the baseline.

### 5. Non-Goals

- The package inventory in §98 excludes industrial FEA, certified safety simulation, full CFD, a CAD kernel and a full editor. Physics tests do not certify real-world accuracy at every scale.
- Audio integration and network transport belong to plugins. `core/plugin` and `plugin-boundary.test.ts` cover extension boundaries. `diagnostics/rollback` and `scene/authority` do not supply replication.
- The review treats required behavior separately from optional syntax, illustrative snippets and recommended defaults under the section's RFC 2119 rule.

### 6. Unified Node Model

- `scene/node` covers identity, naming, parent and read-only children, transform, visibility, enablement, opacity, tags, metadata, add and remove. Traversal order uses `scene/traversal`.
- Optional render, animation, input and physics participation use `render/render-list`, `animation/scene-target`, `input/src/pointer-events.ts` and `input/tests/pointer.test.ts` and `physics/world`. Layout, plugin hooks and persistence are separate in `ui-a11y-mirror.test.ts`, `core/plugin` and `scene-roundtrip.test.ts`. Bare nodes need no renderer or solver.

### 6a. Component Model

- `scene/node` delegates typed add/get/remove to `core/component`. Its structural owner field is `host`. Replacement detaches the old instance and warns in development.
- Attach, detach and disposal are distinct. Removing a node preserves its components. Systems schedule work through `motion/systems`.
- Rigid bodies, colliders and motion use typed components. See `physics/rigid-body`, `physics/tests/world-colliders.test.ts` and `motion/motion-component`.
- Component type names and plugin registrations persist via `fourjs/scene-serializers` and `scene-roundtrip.test.ts`. Transform writes are governed by `scene/authority` and `physics-blending.test.ts`.

### 6b. Eventing

- `core/events` and `core/tests/event-membership.test.mjs` cover typed subscriptions, unsubscribe, once, off, ordered delivery, dispatch-time edits and non-reentrancy.
- Node input follows capture, target and bubble. See `input/tests/pointer.test.ts`. Ordinary emitter delivery stays local.
- Sensor transitions and solver events are delivered after simulation. See `physics/tests/world-transitions.test.ts`, `motion/systems` and `application-physics.test.ts`.
- Fixed, update and render notifications use `fourjs/application` and the scheduler below.

### 7. Transform System

- `scene/transform` covers position, quaternion, scale, pivot, matrices and versioned mutations. The pivot conjugates rotation and scale. Manual matrix ownership disables automatic composition without decomposing authored matrices.
- Lazy world resolution at synchronization, draw and query boundaries uses `scene/world-transforms`, `application-physics.test.ts` and `render/render-list`.
- XY defaults coexist with 3D, world UI, screen UI, billboards, planes, bodies and skeletons. See §8, `scene/screen-camera`, `physics/world` and `scene/skeleton`.

### 7a. Coordinate and Unit Conventions

- Right-handed +Y up and XY gravity use `core/src/conventions.ts`, `math/tests/coordinates.test.ts` and `physics/tests/world-units.test.ts`.
- Camera projection carries backend depth differences. Front faces use counterclockwise winding before backend conversion. See `scene/camera`, `render/src/material-face.ts` and `standard-material.test.ts`.
- Top-left logical pixels, alternative screen origins and projection sizes use `scene/screen-camera` and `screen-camera.test.ts`.
- Meter, kilogram, second and radian defaults use `core/units` and `units-display.test.ts`. Degree conversion is explicit.

### 7b. Math Type Conventions

- Mutable vectors, quaternions and matrices return receivers for chainable writes. Factories and clones create independent values. See `math/tests/vectors.test.ts`, `math/quaternion` and `math/tests/matrices.test.ts`.
- Sampling accepts reusable output storage in `motion/trajectories`. Construction counts and warnings use `math/src/alloc-counter.ts` and `diagnostics/allocation-audit`. The instrument measures math constructions in exercised frames, not every allocation by host code.

### 8. Space Modes

- `scene/node-space` validates modes and saves declarations. `scene/node-space-view` resolves world, camera, screen, viewport, billboard and local-plane matrices for an explicit draw or overlay pass. The caller supplies camera matrices, a logical-pixel viewport and reusable output. The component does not automatically rewrite stock draws.
- `physics/tests/world-space-mode.test.ts` checks world and mapped local-plane bodies. Registration refuses screen or viewport UI with a default body, including inherited declarations. An explicit local-plane body opts in (#1643).

### 9. Clock and Time Domains

- `motion/src/clock.ts` and `motion/scheduler` distinguish real, render and simulation time, scaled and unscaled deltas, fixed seconds, frame and step counts, dropped time, alpha, scale and pause.
- `fourjs/application` exposes read-only time and writable scheduler controls. Clip and timeline clocks remain local in `animation/mixer` and `animation/timeline`.

### 10. Main Loop

- `motion/scheduler` accumulates scaled seconds, executes bounded fixed steps, retains at most one pending step and bounds interpolation alpha. `scene/interpolation` samples previous and current poses.
- Pause preserves scale, freezes accumulation and keeps unscaled update and render running. Both pause and zero time scale preserve a clamped pending step until simulation resumes. Single-step and slow motion use `fourjs/application`.
- Per-frame drop warnings and recorded step counts support playback. See `fourjs/tests/application.test.ts`, `diagnostics/recorder` and `diagnostics/replay-player`.

### 11. Motion Components

- `motion/motion-component` covers both linear and angular velocity, acceleration, damping and optional speed caps. Attaching alone does not schedule updates.
- System registration, fixed-step tracking and solver interaction use `motion/systems`, `motion-advanced.test.ts` and `application-physics.test.ts`.

### 12. Kinematic Motion

- `motion/src/kinematic-controller.ts` and `motion/tests/kinematic.test.ts` cover moveTo, rotateTo and followPath with a timed trajectory.
- Velocity, target following and steering use `motion/motion-component` and `motion/steering`. Look-at and turn limits use `motion/constraints`.
- Orbits and splines use `motion/trajectories`. Camera rigs and characters use `motion/camera-rigs`, `motion/character-controller` and `swept-character.test.ts`.

### 13. Trajectory System

- `motion/trajectories` covers duration and position, velocity and acceleration in seconds, with optional reusable output.
- The same suite covers linear, parabolic, ballistic, circular, elliptical, cubic Bézier, Catmull-Rom, damped spring and custom parametric paths. Applications choose whether to drive engineering, robotic, camera, projectile or educational displays.

### 14. Animation System Requirements

- Properties, keyframes, timelines, easing and transforms use `animation/binding`, `animation/track`, `animation/timeline`, `animation/easing` and `animation/scene-target`.
- Skeletal and morph channels use `animation/three-clip` and `skinning.test.ts`. Material properties use `animation/tests/three-binding-ledger.test.mjs`.
- Paths, procedural motion, springs and inverse kinematics use `motion/trajectories`, `animation/procedural-clips`, `motion/spring-damper` and `motion/ik`.
- State machines and additive blends use §18. Physics blending uses §19. `fourjs/tests/application.test.ts` checks opt-in reduced-motion consultation and host overrides.

### 15. Tween API

- `animation/tween` checks fluent to/ease/play, binding, playback and seconds-based duration.
- `animation/easing` checks linear and in/out/in-out variants of quadratic, cubic, quartic, quintic, sine, exponential, circular, back, bounce, elastic and spring. Bare spring is not an easing name.

### 16. Timeline API

- `animation/timeline` covers nested timelines, labels, marker callbacks, sequential and parallel placement, loops, reverse, speed, pause/resume, scrub and deterministic poses.
- Forward crossings fire once. Seek and scrub default to silent markers with replayOnSeek opt-in. Playback can repeat crossings. `restoreElapsed` positions an active timeline with the same initial values and children, including iterations and nested marker cursors, suppressing even seek-enabled callbacks (#1652).
- Adjacent tweens share a channel across nested timelines. Repeating children keep local clocks within a parent window. Later overlapping writers take precedence and warn. `animation/tests/tween-sequence.test.ts` checks boundary values, reverse seeks, external ownership and loops (#1685, #1692).
- `animation/binding` resolves references and paths. `animation/tween` and `animation/timeline` check overlapping claims, last-started precedence and development warnings. Transform claims use `animation/tests/pose-target-binding.test.ts`.

### 17. Animation Clips and Tracks

- `animation/clip` stores name, duration, tracks and events in seconds. `animation/track` and `animation/values` cover scalar, vector, quaternion, color, Boolean, discrete and custom property values.
- Step, linear, cubic, Hermite and quaternion slerp evaluation use `animation/track`. Morph indices and skeletal transforms are binding targets in `animation/three-clip` and `animation/binding`, without separate value kinds.

### 18. Animation State Machines

- `animation/controller` and `animation/when` exercise explicit targets, named states, parameters, Boolean and numeric predicates and triggers. Typed records are normative. No expression evaluator is required.
- Duration, exit time in seconds, interruption, single-write fades and authority gating use `animation/tests/controller-ph9.test.ts` and `animation/tests/pose-target-binding.test.ts`.
- `animation/blend-tree` evaluates 1D and 2D mixtures. `animation/layer-stack` checks replacement, additive layers and claims.

### 19. Physics-Animation Blending

- `scene/pose-target` and `physics/tests/world-blend.test.ts` check blended authority, target availability and animation and physics weights. Invalid weights and conflicting authority are diagnosed by `physics/rigid-body` and `scene/authority`.
- Animation and kinematics supply the target before the solve. The world blends the fixed poses and rendering interpolates them. See `physics-blending.test.ts` and `scene/interpolation`. Door, arm and ragdoll descriptions illustrate uses of the mechanism.
