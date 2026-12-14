# Public API, package boundaries and implementation phases

Read with [the specification](../SPECIFICATION.md), the subsystem reviews in this directory and the [MVP item table](../AUDIT-120.md). Source paths below start in `packages/`, except for explicit repository paths. Phase suites are under `tests/determinism/`. Web checks refer to files in `tests/browser/`.

### 97. Complete Mixed-Scene Example

- Application, camera, viewport and light share one scene. The cube has solver authority, mass and a matching box collider. The example now registers the body after initializing the world (#1647).
- The label follows the cube using layout quads. The panel lays out a status label and button. Its activation applies an impulse. The host supplies the glyph texture and skin. The listing documents those hooks and is not a standalone page.
- The host converts frame timestamps to seconds before stepping. `tools/check-spec-examples.mjs` type-checks the listing. [The flagship](../../examples/flagship/one-scene-everything-moves/main.ts) is a runnable composition with interaction.

### 97a. Namespace and Naming Conventions

- `fourjs/src/index.ts` exposes package namespaces to avoid collisions. `fourjs/package.json` supplies explicit subpaths, including application, scene and physics. `tools/apply-publish-names.test.mjs` checks name rewriting.
- `Renderable`, box and sphere factories, `StandardMaterial`, shape-based `Collider`, `MotionComponent`, `Text` and `Circle` cover the object mappings. See `render/src/shape.ts`, `fourjs/src/text-node.ts` and the geometry review.
- Controller predicates, registry migrations, view cameras, body weights, mixer playback, PID and hinge commands are covered in §§18, 80, 97 and 111–117. Panel, button, camera and vector imports use their component packages.
- `scene/src/node-space.ts` stores space declarations. `fourjs/src/compute-pass.ts` maps named compute bindings. `tests/integration/backend-selection.test.ts` checks auto and explicit backend selection. Solver registration lives in `physics/src/solver-registry.ts`. #1644 adds opt-in world record construction without a mandatory solver dependency.

### 98. Proposed Monorepo

| Responsibility                                                    | Workspace evidence                                                                                                                                                            |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eventing, components, units, plugins, errors and lifetime         | `core/src` includes events, component, units, plugin, errors and disposable modules                                                                                           |
| Vectors, matrices, rotations, frusta, color and transfer          | `math/src/index.ts` and `tests/integration/color-management.test.ts`. Paths live in geometry and trajectories in motion.                                                      |
| Node transforms, cameras, layers, queries, spaces and persistence | `scene/src`, `fourjs/src/scene-serializers.ts`, scene layer and round-trip integration suites                                                                                 |
| Geometry, tessellation and paths                                  | `geometry/src/path.ts`, `tessellation.ts`, `primitives-3d.ts`                                                                                                                 |
| Materials, paints, graphs and color                               | `materials/src/index.ts`, shape-paints and node-materials integration suites                                                                                                  |
| Render contracts, graph, batching and capabilities                | `render/src/index.ts` plus `render-webgpu`, `render-webgl`, `render-canvas`, `render-svg` entry points                                                                        |
| Input, events, picking and controls                               | `input/src`, `motion/src/camera-rigs.ts`, camera-rigs and analytic-picking integration tests                                                                                  |
| Assets, caching, glTF and textures                                | `assets/src/asset-manager.ts` and glTF integration suites                                                                                                                     |
| Shaping, layout, SDF, UI and accessibility                        | `text`, `ui`, `fourjs/src/text-node.ts`, text and UI browser fixtures                                                                                                         |
| Particles, simulation and soft bodies                             | `particles/src/pool.ts`, WebGPU particle tests and `physics-soft/src/pbd.ts`                                                                                                  |
| Serialization, migration, metrics and validation                  | `serialization/src/migration.ts`, `diagnostics/src/stats.ts` and `validation.ts`                                                                                              |
| Motion, animation, physics and adapters                           | §§99–102 below                                                                                                                                                                |
| Composition root and publishing                                   | Folder `fourjs`, workspace `fourJS`, release scope `@danielsimonjr/fourjs`. Other packages map from `@fourjs/*` to the scoped suffix form in `tools/apply-publish-names.mjs`. |
| Examples, benchmarks, docs, tests, tools and website              | All six directories are present. See `tools/ci/build-examples.mjs`, `benchmarks/run-all.mjs` and the docs workflow.                                                           |

### 99. Motion Package

- Clock and fixed-step scheduling use `motion/src/clock.ts` and `scheduler.ts`. The scheduler tests cover pause, scaling and clamping.
- Component velocity and acceleration use `motion-component.ts`. Kinematic control, paths and trajectory sampling use `kinematic-controller.ts` and `trajectories.ts`. `phase2-motion.test.ts` exercises all five demonstration modes.
- Spring dynamics, steering and authority are covered by `motion/tests/spring-damper.test.ts`, `steering.test.ts` and the blending suite. The shared pose interpolation buffer is in `scene/src/interpolation.ts`.

### 100. Animation Package

- Tween easing, timelines, clips, tracks, controllers, blend trees and layers have corresponding modules under `animation/src`. `phase4-animation.test.ts` exercises deterministic sampling.
- Skeleton topology is shared through `scene/src/skeleton.ts`. Inverse kinematics is in `motion/src/ik.ts`. See the skinning and motion-advanced integration suites. These responsibilities cross package boundaries.
- For blending, the mixer writes the target and `physics/src/world.ts` coordinates solved poses. See `phase7-blending.test.ts`.

### 101. Physics Package

- `physics/src/index.ts` exposes the stable API. Descriptors, collider shapes, materials and joints are checked by descriptors, material and world-joints package tests.
- Force fields, solver queries and event normalization are exercised in `tests/integration/physics-force-fields.test.ts`, `physics-solvers.test.ts` and `phase5-physics.test.ts`.
- Snapshot continuation, unit scaling and diagnostic data use `physics-replay.test.ts`, `physics/tests/world-units.test.ts` and `tests/integration/physics-debug-forces.test.ts`.

### 102. Solver Packages

Rapier 2D and 3D, Box2D and PhysJS expose the common adapter contract through their package entry points. See `tests/integration/physics-solvers.test.ts`, `box2d-conformance.test.ts` and [declared capabilities](../COMPATIBILITY.md). Matter and Cannon are prospective adapters outside the present workspace.

### 103. Phase 0 - Project Foundation

- README, license, contribution guide, conduct policy, roadmap, [working specification](../SPECIFICATION.md) and [implementation plan](../plans/IMPLEMENTATION_PLAN.md) are present.
- Package manifests, Bun lock, base TypeScript config, Oxlint config and GitHub CI cover setup. The current repository uses default Bun configuration. The historic ESLint entry was superseded by §91.
- The verification path uses frozen install, package build, unit and root suites, TypeDoc generation, Vite example builds and the example Playwright startup test.

### 104. Phase 1 - Math, Scene, and Time

- Vector2/3/4, Matrix3/4, Quaternion, composition and propagation have unit coverage in math and scene. Node, Group and Scene share insertion, removal and cycle checks. Components and event dispatch are in core.
- Clock, TimeState, accumulator, pause, scaling, dirty transforms and interpolation alpha feed `phase1-headless-stepping.test.ts`. Its repeated digest is the renderer-independent exit check.

### 105. Phase 2 - Motion Foundation

`phase2-motion.test.ts` exercises velocity, acceleration, circular and spline paths, and damped springs in 2D and 3D. It compares sampled and simulated positions on repeated runs. MotionComponent, trajectory and kinematic-controller tests cover authority and pose interpolation separately.

### 106. Phase 3 - Renderer Foundation

The WebGL 2 renderer consumes camera projections, render lists, buffers, shaders, textures and views. `first-3d-scene.spec.ts` checks perspective and motion. `one-scene-everything-moves.spec.ts` checks moving flat and volumetric content on one fixed clock. Frame-rate acceptance on hardware remains §86.

### 106a. Phase 3a - Interaction, Sprites, and Text

`picking.spec.ts`, `ui.spec.ts` and the flagship cover routing, propagation, analytic and ray picking and interaction. `tests/integration/sprite-frames.test.ts` exercises atlas frames. `text.spec.ts` and `sdf-text.spec.ts` cover bitmap and distance-field output. The mixed example and UI demonstrate pointer routing and labels. Drag behavior is covered by input tests.

### 107. Phase 4 - Animation Core

Tween, easing, timeline, clips, property bindings, playback controls and markers are exercised by `phase4-animation.test.ts` and animation package suites. `animation/src/values.ts` supplies numeric, vector, quaternion and color interpolation. The blending suite checks transform tracks. #1652 covers nested marker restoration.

### 108. Phase 5 - Physics API and First Solver Adapter

`phase5-physics.test.ts` checks world stepping, body types, colliders, material response, forces, impulses, ray queries, events and synchronization. `examples/physics-playground` combines 2D and 3D Rapier worlds. Debug geometry has a separate integration check in `debug-overlay-render.test.ts`.

### 109. Phase 6 - Joints and Constraints

- `physics/src/joints.ts` and `tests/integration/physics-joints.test.ts` cover fixed, spring, hinge, slider, spherical, motors and limits. Break thresholds require reaction reporting. Rapier lacks that capability. Box2D reports reactions.
- #1654 adds a projected origin-distance joint and parallel Z-shaft gearing. One projection after native solving does not provide native reactions.
- `phase6-joints.test.ts` and `mechanism.spec.ts` check shaft rotation, hinge and slider motion, spring behavior, motor control and latching limit switches over repeated steps.

### 110. Phase 7 - Physics-Animation Integration

`tests/integration/physics-blending.test.ts` covers transform authority, target history, inherited velocities on ragdoll activation, weight blending, root motion and constrained links. `phase7-blending.test.ts` checks repeatable handoff between target, kinematic and dynamic control.

### 111. Phase 8 - Advanced Motion

- Steering, flocking and spatial queries use `motion/src/steering.ts` and `spatial-hash.ts`. Planning adapters, inverse kinematics, trajectory prediction and spring-damper control have tests in `motion/tests/`.
- `tests/integration/motion-advanced.test.ts` drives a hinge using PID velocity commands and verifies response. The command surface is the joint motor API. No independent robot-control package is required.

### 112. Phase 9 - Particles and GPU Motion

Emitters and CPU steps are exercised by `phase9-particles.test.ts`. Particle package tests cover fields, collision options and lifetime curves. WebGPU particle and trail tests cover compute and history. The 100,000-particle CPU benchmark does not establish GPU interactive rates. Owner verification remains in #1414.

### 113. Phase 10 - Replay, Snapshots, and Diagnostics

- `phase10-replay.test.ts` and `tests/integration/physics-replay.test.ts` cover snapshots, recorded input, restore, checksums and frame stepping. The flagship checks pause, slow motion and single steps.
- Collision and constraint debug data, centers of mass and velocity and force vectors are in `diagnostics/src/debug-draw.ts`. See debug-overlay-render, physics-debug-forces and frame-statistics integration tests for drawing, solver and contact statistics.

### 113a. Phase 11 - Assets, Serialization, UI, and Tooling

`gltf-scene.test.ts`, `scene-roundtrip.test.ts` and `ui-a11y-mirror.test.ts` in the integration suite cover asset loading, scene persistence and accessibility. §80 covers migration. §92 covers the benchmark runner. §93 links the examples, API and site build. §120 lists the tooling evidence.

### 113b. Phase 13a - Soft Bodies

`physics-soft/src/soft-body.ts` and `pbd.ts` implement the component, system, rope, cloth, distance, bending and closed-volume pressure constraints. `pressure-coupling.test.ts` exercises rigid queries. The soft-solver and serializer tests cover continuation and state. `soft-body.spec.ts` verifies deformation and repeated fixed-step digests.

### 114. Basic Animated Object

The circle is built from geometry and an unlit material. The example now registers an AnimationSystem, tracks the spring-out tween and supplies elapsed seconds (#1647). See `animation.spec.ts` and the declaration check.

### 115. Dynamic Physics Object

The sphere factory and sphere collider share a radius. The example adds a dynamic body, mass, restitution and friction and registers the node with the world. `physics-rapier.test.ts` exercises the solver path.

### 116. Motorized Hinge

Two registered bodies, world anchor, axis, speed and motor effort are type-checked. The mechanism example adjusts the motor live. On Rapier the effort is a gain. See the solver table before relying on a hard limit.

### 117. Physics and Animation Blend

The example supplies a pose capture system, target mixer, kinematic body, weights and a collision handler. It registers the robot before switching control. The blending suite checks velocity inheritance. See §110.

### 118. One Scene, Everything Moves

[Flagship tests](../../tests/browser/one-scene-everything-moves.spec.ts) verify the rotating cube, vector orbit, spring pendulum, bouncing body and world label. The same scene exercises a timeline, motor hinge, collision events and a screen-space panel. Pointer and keyboard checks cover pause, slowdown and single stepping. The qualitative feel is a design goal.

### 119. Engineering Demonstration

[Motor tests](../../tests/browser/motor-digital-twin.spec.ts) check the procedural 3D model, rotor motion, bearing constraints, driven shaft and PID response. The application integrates vibration and temperature, traces angular velocity and torque, injects bearing rub and drive sag, and supports pause, replay and vector overlays. Torque and mount reaction are estimates from the application model. The Rapier solver does not supply those measurements.

### 120. MVP Requirements

The [43 individual rows](../AUDIT-120.md#verdict) are the detailed checklist. They cover six scene, seven time and motion, four animation, eleven physics, six rendering, four interaction and five tooling items. The implementation phases above test composition across these groups. MVP coverage does not establish all optional extensions or hardware performance.

## Appendix A. Normative defaults

[Cross-package checks](../../tests/integration/specification-defaults.test.ts) pin the public defaults below. The remaining options are checked at their implementation sites.

| Setting                        | Default and check                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fixed step                     | 1/60 second in `motion/src/clock.ts`, scheduler tests                                                                                                                                                   |
| Substep cap                    | 5 in the same clock defaults, scheduler clamp checks                                                                                                                                                    |
| Gravity 3D                     | (0, −9.81, 0) from `core/src/conventions.ts` and `physics/src/world.ts`                                                                                                                                 |
| Gravity 2D                     | (0, −9.81) in the active plane. Internal vectors widen with zero Z.                                                                                                                                     |
| Friction                       | Average in `physics/src/material.ts` and material tests                                                                                                                                                 |
| Restitution                    | Maximum in the same module and tests                                                                                                                                                                    |
| Sleeping                       | Enabled, linear and angular 0.01, time 0.5 s. World descriptors carry these defaults. See §32 for adapter capabilities and #1642 for authored Rapier thresholds.                                        |
| Continuous collision detection | Disabled without an override in `physics/src/descriptors.ts`                                                                                                                                            |
| Auto backend                   | WebGPU, WebGL 2, Canvas 2D in `render/src/renderer-registry.ts`. SVG follows those three when registered (§62). See `backend-selection.test.ts`.                                                        |
| Directional lights             | Four. One primary plus three additional slots and eight punctual slots in `render/src/lights.ts`. The shared array holds eleven.                                                                        |
| Determinism                    | Same runtime, checked by the headless suites. No cross-machine identity claim.                                                                                                                          |
| Unit system                    | Meter, kilogram, second, radian in `core/src/units.ts`                                                                                                                                                  |
| API angles                     | Radians. Camera and joint axis examples use radians.                                                                                                                                                    |
| API time                       | Seconds. Host frame timestamps are converted at the application boundary.                                                                                                                               |
| Reduced motion                 | Auto in `fourjs/src/application.ts`. An explicit boolean overrides the host probe.                                                                                                                      |
| Soft bodies                    | `physics-soft/src/soft-body.ts` sets four substeps and iterations, stiffness 1, bending 0.1, damping 0.1/s, mass 1, radius 0.01 and pressure 1 for closed bodies. Solve priority 600 plus 10 gives 610. |

The final design statement and Appendix B define the shared model and terms. They introduce no additional checklist. The §118 example connects appearance, motion, animation, physics and input through one scene.
