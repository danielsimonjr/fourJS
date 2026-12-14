# Physics, simulation and presentation evidence

This review follows [§§20–44](../SPECIFICATION.md#20-physics-as-a-first-class-system). Each entry names an implementation and a check. Paths of the form `physics/world` refer to `packages/physics/src/world.ts`. A test name following that source is in the same package's `tests/` directory with suffix `.test.ts`, unless qualified by another package or by the repository suite `tests/integration` or `tests/determinism`. The [compatibility matrix](../COMPATIBILITY.md) records the live solver choices. A capability on one solver carries no promise for the others.

### 20. Physics as a First-Class System

- **Renderer independence and interchangeability.** `physics/world` accepts a structural adapter and initializes it asynchronously. The `world` suite substitutes a fake without a renderer. `tests/integration/physics-solvers` exercises real adapters.
- **Selection.** `physics/solver-registry` handles names, automatic choice and dimension filtering. Tests `solver-registry` and `physics-rapier/register` cover explicit registration. Register before using a string. No registration is needed for an instance.

### 21. Physics Dimensions

- **Parallel API.** `physics/types`, `descriptors` and `validation` share vector and rotation inputs. Vector2 widens with zero Z. The 2D adapter constrains position to XY and spin to Z. Both dimensions accept negative-Y gravity. See `physics-rapier/conversions2d`, `conversions3d` and `tests/integration/physics-rapier`.
- **Local plane.** `physics/local-plane` and the world map between the node's plane and solver XY. Tested by `local-plane`, `world-space-mode` and `tests/determinism/local-plane`.

### 22. Body Types

- **Static and dynamic.** `physics/rigid-body` records mobility. `physics-rapier/rapier2d-adapter` and `rapier3d-adapter` tests distinguish fixed bodies from bodies responding to mass, gravity, impulses and contacts.
- **Position and velocity kinematics.** `physics/world` supplies pose targets or velocities separately. Change registered modes through `setBodyControlMode`. See `world-transitions`, `world-velocities` and `physics-rapier/rapier-retype`.

### 23. Rigid Body

- **Mass.** `physics/rigid-body` and `validation` reject nonpositive dynamic mass. Explicit mass overrides density-derived mass. Inverse mass is derived, with zero for non-dynamic bodies. See `rigid-body`, `world-properties`, `world-colliders`. Re-register to switch back to density-derived mass.
- **Distribution.** Center and tensor edits on explicitly massed bodies use `markMassPropertiesChanged`. The planar adapter takes the Z diagonal. See `physics-rapier/rapier-live-properties` and both adapter suites.
- **State.** Linear/angular velocity, damping, gravity scale and CCD are covered by `world-velocities`, `world-properties` and `tests/integration/physics-live-properties`. The solver publishes read-only sleeping state. See `world-sleeping-publish`. Commands follow §§26 and 32.

### 24. Collider System

- **Fields.** `physics/collider` and `descriptors` carry shape, offset, friction, restitution, density, sensor, groups and mask. See `collider`, `world-colliders` and `tests/integration/physics-runtime-colliders`.
- **2D shapes.** Circle, rectangle, capsule, polygon, polyline, chain and compound forms are in `physics/shapes`. The `shapes` and `physics-rapier/rapier-shapes` suites cover validation and conversion.
- **3D shapes.** The same suites cover sphere, box, capsule, cylinder, cone, convex hull, triangle mesh, height field and compound. Compound children map to multiple solver colliders.

### 25. Physics Materials

- **Surface and density.** `physics/material` and `collider` resolve friction, restitution and density. Collider density overrides material fallback. See `material` and `descriptors`.
- **Combining.** Average, minimum, maximum and multiply are represented in `physics/types` and exercised in `material`. Solver-native rules vary. Rapier explicitly selects maximum restitution. Optional rolling/spinning friction is capability-gated. See `world` warning cases.

### 26. Forces and Impulses

- **Commands.** `physics/rigid-body` queues force, force at world point, torque, impulse, impulse at world point and angular impulse. `physics/world` drains them before solve. See `rigid-body`, `world`, `tests/integration/physics-debug-forces`.
- **Generators.** Gravity, drag, springs, wind, attraction and repulsion use §27. Buoyancy and magnetic approximations are examples of optional callback laws.

### 27. Force Fields

- **Sampling.** `physics/force-field` accepts a callback on position, velocity and time with optional output reuse. Filtering and volume inclusion are tested in `force-field`, `tests/integration/physics-force-fields`.
- **Built-ins.** `particles/fields` covers uniform and radial gravity, vortex, wind, drag bounded with volumeField, and seeded turbulence. The `fields` suite also checks linear spring displacement and damping about a copied target (#1667).
- **GPU.** `particles/emitter` and `render-webgpu/wgpu-particle-simulation` support stacks of up to eight GPU records. See `particles/gpu-field-stack`. Arbitrary callbacks and the anchored spring run on CPU.

### 28. Constraints and Joints

- **Native families.** `physics/joints` and `world` cover fixed, spring, hinge/revolute, slider/prismatic, ball/spherical (3D) and rope. See `joints`, `world-joints`, `tests/integration/physics-joints`.
- **Distance and gear.** `physics/projected-joints` and `PhysicsWorld.addProjectedJoint` provide an origin-to-origin rigid distance and parallel Z shaft coupling after native solve (#1654). Both dimensions check compression, extension, signed speed ratio and rotation in `tests/integration/physics-joints`. These projections use one pass in insertion order, outside native reaction reporting and contact iterations. See [usage and bounds](../../packages/physics/README.md).
- **Controls.** Hinge and slider support motor targets and limits. Spring stiffness and damping, connected-body collisions and solver iterations are exercised by `world-joints`, `physics-rapier/rapier2d-joints`, `rapier3d-joints` and `rapier-world-tuning`. Rapier treats motor effort as a gain. It cannot enforce a hard cap or spherical cone limits.
- **Breaking.** Force and torque limits depend on solver reactions. Box2D reports reactions. Rapier refuses breakable native joints. See `physics-box2d/joints` and `tests/integration/physics-joints`.

### 29. Collision Events

- **Timing.** `physics/physics-event-system` dispatches collision start/stay/end and trigger enter/exit after the solve. `physics-event-system` and `tests/determinism/event-dispatch-split` check the boundary.
- **Payload.** `physics/events` and `world` resolve both body/collider pairs, contacts, relative velocity and total impulse. See `world` and `tests/integration/physics-rapier`.

### 30. Queries

- **Shapes.** `physics/world` provides raycast, shapeCast, overlapSphere, overlapBox and pointQuery. The 2D forms use circles and rectangles. See `world`, both Rapier adapter suites and `physics-box2d/queries`.
- **Selection.** `physics/queries` resolves groups, masks, ignored bodies, sensors, callbacks, first/all selection, limits and distance sorting. See `queries`. Check §37 query capabilities first. Rapier shape casts have a nearest-hit restriction.

### 31. Continuous Collision Detection

- **Mode and tuning.** `physics/rigid-body` exposes the CCD flag and mode. `physics-rapier/ccd` handles disabled, speculative and swept modes. `rapier-world-tuning` tests prediction distance against tunneling. Box2D supports swept CCD.

### 32. Sleeping

- **Policy.** `physics/descriptors` fills defaults at construction. `physics-rapier/sleep` applies custom linear, angular and consecutive-time thresholds after each solve, preserving elapsed time and its floating-point correction in snapshots (#1642, #1692). Both adapters retain native island policy for defaults. See `rapier-world-tuning`.
- **Commands.** `RigidBody.sleep` and `wake` request state changes. `world-sleeping-publish` and `physics-rapier/sleeping-cache` check publication and cache invalidation. Other adapters declare threshold support separately.

### 33. Determinism

- **Tier.** `physics/types` names none, same-runtime, same-platform and cross-platform. The solver matrix claims same-runtime with matching solver, build, inputs, fixed timestep and deterministic scheduling. No stronger claim follows from a golden recording.
- **Order and replay.** `motion/random`, `diagnostics/recorder`, `replay-player` and `rollback` support seeds, ordered inputs, checkpoints and rollback. The `tests/determinism` suites `phase5-physics`, `event-dispatch-split`, `phase10-replay` and `rollback` check repeatability.
- **Digest.** `physics/world` visits surviving bodies by monotonic id including sleepers. `diagnostics/checksum` applies FNV-1a to transform and velocity values quantized to 1e-6. See `checksum` and `tests/determinism/phase5-physics`.

### 34. Physics Snapshots and Replay

- **Opaque state.** `physics/world` creates/restores snapshots and rejects solver identity, version or configuration mismatch. Snapshots carry nonidentity length and mass scales. Legacy recordings without scales restore only in identity worlds. See `world` and `tests/integration/physics-replay`.
- **Recording.** `diagnostics/replay-format` stores initial solver snapshot, settings, step, seed, indexed inputs, frame step counts, dropped time and periodic snapshots. See `recorder`, `replay-format`, `replay-player` and `rollback`. Hosts preserve non-solver scene state separately.

Separate checks for restoration and unsupported options (#1692 item 19)

- Box2D preserves the visible state of a loaded stack. Private contact and joint impulses are lost. A restored stack can report a new collision start. `physics-box2d/tests/snapshots.test.ts` compares two cold restorations separately from free-flight continuation.
- PhysJS rejects sensor and non-default filter requests with `NOT_IMPLEMENTED`. `physics-physjs/tests/bodies.test.ts` checks that no fallback collider appears and a later ordinary collider still works.
- `physics-soft/tests/pressure-coupling.test.ts` checks replay with the same topology and transforms. All bodies must pass shape and finite-state checks before any state is replaced. Restore coupled rigid worlds separately.

### 35. Soft Bodies and Deformables

- **Separation.** `physics-soft` supplies PBD ropes, cloth surfaces and closed pressure meshes independently of rigid adapters. `soft-solver` and `pressure-coupling` cover these forms. Mass-spring and shape matching are potential alternatives.

### 35a. SoftBody Component Surface

- **Ownership.** `physics-soft/soft-body` attaches one soft-body component per node. Physics updates vertex positions and marks dynamic geometry dirty. Node transforms retain their own authority. See `soft-body`.
- **Scheduling.** The system runs at priority 610 in attach order, stepping substeps and constraint iterations in seconds. Removed components and disposed hosts leave the system. See `soft-solver`.
- **Model.** `physics-soft/pbd` projects distance, bending and closed-volume constraints. One-way coupling uses §37 rays. A particle already inside a collider has no penetration recovery. See `pressure-coupling`.
- **Replay.** The version 1 system snapshot stores id, kind, particle count, positions, previous positions and velocities at float64 precision. The same-runtime checksum is separate from rigid state. See `soft-solver` and `serializers`.

### 36. Particles

- **Spawning and motion.** `particles/emitter` and `pool` handle visual particles, seeded velocity distributions, lifetime and force integration. The `emitter`, `pool` and `fields` tests cover reuse and attraction.
- **Rendering.** Color and size ramps, trails and optional CPU scalar channels are covered by `appearance`, `trail` and `pool`. `ParticlePool.channel` follows slot compaction and resets on reuse (#1655). Custom CPU channels do not alter GPU instance layout.
- **GPU and collision.** `render-webgpu/wgpu-particle-simulation` supports compute and bound depth collision. `particles/gpu-simulation` and `tests/integration/webgpu-gpu-particles` exercise the device path. Depth collision parks occluded particles, with a ground fallback when unbound. CPU plane collisions and WebGL fallback have different behavior. Physical throughput belongs to #1414.

### 37. Physics Solver Adapter

- **Lifetime.** `physics/adapter` and `body-access` define identity, initialization, handle creation/destruction, stepping, optional snapshots and disposal. `world`, `stale-handle` and `resource-memory` check teardown and invalid handles.
- **Synchronization.** `physics/world` drains commands and scene writes, including kinematic targets and teleports, steps and publishes solved state. `world-transitions` and `tests/integration/physics-live-properties` check the order. Render interpolation remains separate (§43).
- **Events and queries.** Adapters buffer contacts, trigger changes and sleep transitions. The world resolves handles after solve. See §§29–32 for the checks on dispatch and all four query categories.
- **Capabilities.** `physics/solver-registry` resolves requested dimensions and registered solver names. Dimensions, native joints, CCD, determinism, snapshot and query flags feed `tools/generate-compatibility.mjs`. Rapier, Box2D and PhysJS are represented. Other candidate solvers are optional.

### 38. Integrators

- **Algorithms.** `motion/integrators` and `integrators` tests cover explicit Euler, semi-implicit Euler, velocity Verlet, RK2 and RK4. Semi-implicit Euler for simple motion, Verlet for conservative systems and RK4 for smooth high-accuracy cases are recommendations. Solver integration remains adapter-specific.

### 39. Simulation Systems

- **Lifecycle.** `motion/systems` defines initialization, fixed update, disposal and configurable priorities. The `systems` suite covers ties and registration order.
- **Ordering.** Named priorities 100 through 1100 schedule input, commands, animation targets, kinematics, forces, physics, constraints, sensors, events, snapshots and interpolation. `physics/physics-system` and `physics-event-system` have independent tests. See `tests/determinism/event-dispatch-split`.

### 40. Units

- **Declaration.** `core/units` and `units` tests cover meter/centimeter/millimeter/custom length, kilogram/gram/custom mass, seconds/milliseconds and radians/degrees. MKS and radians are defaults.
- **Conversion.** `physics/world-units` converts scale to and from SI. Authored mass edits reach the solver in kilograms. Collider-derived masses return in authored units for inverse-mass weighting. Angle and time authoring or display selections leave engine radians and seconds intact. See `world-units` and the [inspector example](../guides/units-and-numerical-stability.md).

### 41. Numerical Stability Guidance

- **Guidance.** The [stability guide](../guides/units-and-numerical-stability.md) covers mass ratios, extreme scales, fixed stepping, iteration cost, margins, damping versus friction and CCD cost.
- **Diagnostics.** `physics/world` and `diagnostics/validation` report suspicious values including positions beyond the 1e5 envelope. See `world-diagnostics` and `diagnostics/validation` tests. Camera-relative extension is reserved. `motion/clock` uses JS number time. Prefer relative time for long sessions.

### 42. Transform Authority

- **Owner and conflicts.** `scene/authority` and `node` support manual, animation, kinematic, physics, blended, constraint and network ownership. Development conflicts warn. See `authority`, `world-transitions` and `tests/integration/camera-rigs`. Network transport is out of scope.
- **Blending.** `physics/world` keeps one blended owner while weights vary. See `world-blend` and `tests/integration/physics-blending`.

### 43. Physics-to-Render Synchronization

- **Fixed versus render.** `scene/interpolation` interpolates positions and uses quaternion slerp for rotations between previous and current poses. See `interpolation`.
- **Feedback.** `physics/world` publishes solver state independently of the presentation transform. `tests/determinism/render-list-consumption` checks that rendering leaves simulation state intact.

### 44. Camera Motion

- **Interactive.** `motion/camera-rigs` supports orbit, `input/fly-controls` and `first-person-controls` handle direct navigation, and `scene/trackball` implements trackball rotation. Each has a matching package suite.
- **Scripted.** Follow and spring arms share the constraint pipeline. `motion/camera-shake` adds procedural shake. The `camera-rigs`, `camera-shake` and `tests/integration/camera-rigs` suites exercise ordinary node motion, circular paths and following a simulated target under explicit authority.
