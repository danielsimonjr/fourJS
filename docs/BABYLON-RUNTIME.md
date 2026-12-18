# Babylon.js runtime parity

This review compares fourJS `373be66` with [@babylonjs/core 9.40.0](https://www.npmjs.com/package/@babylonjs/core/v/9.40.0). It follows a scene from creation through interaction, simulation and device teardown. It covers selected workflows. It does not certify API compatibility, equivalent pixels, identical physics or support on a particular device.

## Reproduce a migration hazard

A Babylon scene searches meshes before transform nodes in `scene.pure.js#getNodeByName`. A fourJS scene walks the hierarchy depth first in insertion order, including the root. With a transform and mesh sharing a name, the same string can select a different object. Use an explicit source-to-destination identity map for animation, picking, audio and physics bindings. Preserve duplicate names. Rebuild `SceneIndex` after edits.

After the workspace build, run this from the repository root with `node --input-type=module` reading standard input. The observed values were **false, true, true**. The first value records Babylon's default handedness. The others identify the selected objects.

```js
import { NullEngine, Scene, Mesh, TransformNode } from "@babylonjs/core";
import { Scene as FourScene, Node } from "./packages/scene/dist/index.js";
import { Mesh as FourMesh } from "./packages/render/dist/index.js";
import { BufferGeometry } from "./packages/geometry/dist/index.js";
import { UnlitMaterial } from "./packages/materials/dist/index.js";

const engine = new NullEngine();
const b = new Scene(engine);
new TransformNode("shared", b);
const mesh = new Mesh("shared", b);
const f = new FourScene();
const first = new Node();
const second = new FourMesh(
  new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  }),
  new UnlitMaterial(),
);
first.name = second.name = "shared";
f.add(first, second);
console.log(
  b.useRightHandedSystem,
  b.getNodeByName("shared") === mesh,
  f.findByName("shared") === first,
);
b.dispose();
engine.dispose();
```

For later fixtures, set Babylon's `useRightHandedSystem` before creating objects or document a basis conversion. fourJS uses right-handed Y-up coordinates and seconds (§7a). For a Z reflection, transform positions and directions with the reflection matrix, conjugate transforms by it and reverse triangle winding exactly once. Transform angular velocities as axial vectors. Include a rotated parent, nonuniform scale, front-face pick and world-space normal. Record the unit scale and fixed step alongside the fixture.

## Scene and interaction checks for [#1761](https://github.com/danielsimonjr/fourJS/issues/1761)

After building the workspace, run `node --test tools/babylon-interaction.test.mjs`. The four headless cases exercise these boundaries.

- Babylon's NullEngine scene emits the mesh addition asynchronously. Reparenting leaves scene membership unchanged. The removal observer runs before mesh disposal. In fourJS, the old parent emits `childremoved` and the next emits `childadded` immediately. Unsubscribe application listeners explicitly. Detaching a node allows reuse.
- Recursive notification of the same event yields A1, A2, B2, B1 with Babylon Observable and A1, B1, A2, B2 with the fourJS queue. Schedule dependent work after the outer dispatch if order matters.
- [The shared scene](../tools/babylon-scene.mjs) places Arm and Leg under a nonuniformly scaled parent. A ray from (1, 2, 0) along negative Z reaches Leg first despite Arm being registered first. Assert hit distance within 0.000001 world units and a miss at x = 8. The test explicitly invokes Babylon's pick trigger for the winning mesh and compares it to a fourJS click from synthetic pointer down and up through exact triangle picking.
- The native GUI replay presses a button, moves over its neighbor under capture and cancels without activation. Tab transfers focus and Enter activates the neighbor. Gamepad connection, axis and disconnection events route to the current focus. The test releases the capture, widget subscriptions, traversal and host listeners. This is a synthetic host test. Browser device discovery and Babylon GUI rendering are outside its scope.

Use `const detach = bindGamepadConnections(window, keyboardFocusTarget(root))` for focused events. Handle `gamepadconnection` using `event.sample.connected`, `index` and `id`. For held controls shared across focus changes, use a stable root as the target and clear state by index on disconnect. Call `detach()` on teardown. Unlike Babylon's GamepadManager, the binding forwards changes only. Enumerate already connected devices and poll their axes and buttons in the host.

## Evidence and remaining work

Babylon paths below refer to modules in the versioned package, including their `.d.ts` declarations and any `.pure` implementations. Local paths use `packages/<package>/src/<file>.ts`. Tests in parentheses use the same package's `tests/<file>.test.ts` unless qualified. **Partial** means overlapping native behavior. **Gap** identifies an unestablished capability. **Different** marks an intentional contract difference. The last column describes proposed tests or design work.

### Scene, input and UI

| Babylon reference                                                             | fourJS evidence                                                                            | Boundary and next check                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `node`, `scene.pure`, `Meshes/transformNode`                                  | `scene/node`, `scene/reparent`, `scene/scene-index` (scene, reparent, scene-index)         | Different lookup order as demonstrated above. Test parent changes with and without preserving the world pose, duplicate names, disabled ancestors and removal during traversal.                                                                                          |
| `Misc/observable`, `Scene.whenReadyAsync`, before/after render observables    | `core/events`, `motion/scheduler`, `fourjs/application` (application)                      | Partial. Record event order for an asset still pending, two simulation ticks in one frame, pause, render failure and disposal. Define observer removal and one-shot behavior independently of the render loop.                                                           |
| `Actions/actionManager`, `Actions/condition`, `FlowGraph/flowGraph`           | `input/propagation`, `input/pointer-input` (pointer)                                       | Gap in serialized triggers, conditions and graph execution. Start with pick and key actions, guard reentrancy, disallow executable scene data (§96) and test handler removal on detach.                                                                                  |
| `Inputs/scene.inputManager`, `Collisions/pickingInfo`, `Collisions/gpuPicker` | `input/pick`, `input/mesh-pick` (pick-surface), `fourjs/scene-raycaster` (scene-raycaster) | Partial. Compare closest, all and first-accepted hits with reversed candidate order. Check face, UV, normal, instance index and misses. Verify asynchronous GPU readback separately from CPU results.                                                                    |
| `DeviceInput/InputDevices/deviceSourceManager`, `Gamepads/gamepadManager`     | `input/gesture-input` (gesture-input), `input/keyboard-input` (keyboard)                   | Partial. `routeGamepad` copies a supplied sample. `bindGamepadConnections` forwards browser hotplug events. Device discovery and state polling require a host.                                                                                                           |
| `IAccessibilityTag`, separate Babylon GUI controls                            | `ui/panel`, `ui/controls`, `ui/keyboard`, `ui/accessibility` (panel, accessibility)        | Partial. Widgets use host skins. Verify layout, focus traversal, activation, hidden ancestors and DOM cleanup after removal. The core tag describes accessibility metadata. A versioned `@babylonjs/gui` comparison of texture-backed and 3D controls is still required. |

### Physics, collisions and navigation

| Babylon reference                                                                                       | fourJS evidence                                                                                                                   | Boundary and next check                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Physics/v2/physicsAggregate`, `physicsBody`, `physicsShape`, `physicsConstraint` under the same folder | `physics/world`, `physics/rigid-body`, `physics/collider`, `physics/joints`, `physics-rapier/rapier3d-adapter` (rapier3d-adapter) | Partial. Compare a static floor, dynamic box and kinematic platform, then impulse at an offset, mass override, joint limits, sleep and teardown. Explicitly track shape ownership and shared resources. No Havok or v1 impostor compatibility claim.                                                                                                   |
| `Physics/v2/physicsEngine` raycast, raycastMulti and raycastToRef                                       | `physics/queries`, `physics/world` (queries)                                                                                      | Different. For a segment from a to b, use origin a, direction b − a and maxDistance equal to its length. Reject or define zero length before normalization. Check masks, sensors, equal-distance ties, misses, finite endpoints and result reuse.                                                                                                      |
| `PhysicsBody.getCollisionObservable`, `getCollisionEndedObservable`                                     | `physics/physics-system`, `physics/physics-event-system` (physics-event-system)                                                   | Different. The default dispatch follows solving. The optional split can dispatch after sensor updates. Exercise start, stay, end and trigger events, deletion in a listener and one dispatch per step.                                                                                                                                                 |
| `Meshes/abstractMesh.moveWithCollisions`, `Collisions/collisionCoordinator`                             | `fourjs/scene-collision` (scene-collision), `input/static-triangle-index` (static-capsule-contact)                                | Partial. Static triangle snapshots need refresh after movement. Test a swept ellipsoid against thin walls, corners and a transformed floor with sliding both enabled and disabled. Endpoint penetration correction alone cannot establish sweep coverage.                                                                                              |
| `Physics/v2/characterController` checkSupport and integrate                                             | `physics/swept-character-controller` (swept-character-controller), `motion/character-controller` (character-controller)           | Partial. Keep plane-only motion distinct from solver-backed sweeps. Verify grounded state, step threshold, slope limit, moving platform velocity and push on a dynamic body.                                                                                                                                                                           |
| `Navigation/INavigationEngine`, `Navigation/Plugins/recastJSPlugin`                                     | `motion/path-planning`, `motion/waypoint-graph-planner`, `motion/steering` (path-planning, waypoint-graph-planner, steering)      | Gap. Directed waypoint A* and steering do not bake a navmesh, project points, manage obstacles or update a crowd. Follow [RFC 0007](rfcs/0007-path-planning-adapters.md) with host-supplied triangles. Test disconnected islands, radius exclusions, stable ties, narrow portals and obstacle removal. Check that smoothing stays inside the corridor. |

Run physics cases per advertised adapter capability. Keep Rapier 3D, Box2D, PhysJS and the deformable solver in distinct evidence rows in any future results. Compare outcomes such as contact order within each backend and bounded final penetration. Require repeatable checksums only under the recorded same-runtime configuration (§33). Treat a missing plugin as unavailable.

### Particles, audio and XR

| Babylon reference                                                                                                              | fourJS evidence                                                                                                              | Boundary and next check                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Particles/particleSystem`, `Particles/EmitterTypes/coneParticleEmitter`, box, sphere and mesh emitters                        | `particles/emitter`, `particles/types` (emitter)                                                                             | Different. A point with a sampled cone direction cannot reproduce volume spawning. Add shape fixtures for position and direction separately, including zero radius, transformed emitters, dropped spawns and reproducible restart. Preserve the current random stream for old seeds. |
| `Particles/gpuParticleSystem`, `Particles/subEmitter`, `Particles/Node/nodeParticleSystemSet`, `Particles/solidParticleSystem` | `particles/particle-system`, `particles/particle-renderable`, `particles/trail` (gpu-field-stack, gpu-simulation)            | Partial. Check capacity, field ordering, lifetime ramps, trail wrap and depth availability on a real GPU. CPU plane collision and depth-buffer collision differ. Graph execution, nested emitters and solid particle mesh updates need separate fixtures.                            |
| `AudioV2/abstractAudio` staticSound, audioBus, spatialAudioAttacherComponent under components, streamingSound                  | `fourjs/buffer-audio`, `fourjs/audio-bus`, `fourjs/scene-audio` (buffer-audio, audio-bus, scene-audio)                       | Partial. Test blocked autoplay, explicit unlock, loop ranges, pause and seek, parented listener orientation and route disposal. Verify media streaming, buffering, cancellation and concurrent voices separately. Legacy `Audio` requires its own comparison.                        |
| `XR/webXRSessionManager`, `XR/webXRFeaturesManager`, `XR/features` hand tracking, anchors, depth, layers and hits              | `fourjs/webxr`, `fourjs/webxr-input`, `fourjs/webxr-anchors`, `fourjs/webxr-hits`, `fourjs/webxr-depth` (webxr, webxr-depth) | Partial. Test optional feature refusal, reference-space reset, lost poses, per-eye depth and late anchor resolution. Confirm borrowed surfaces remain valid only for the frame. Verify a real session before crediting hardware.                                                     |
| `XR/features/WebXRControllerTeleportation`, `WebXRNearInteraction`, `WebXRPlaneDetector`                                       | `fourjs/webxr-input`, `fourjs/webxr-hits` (webxr)                                                                            | Gap. Ray input and hit poses are building blocks. Test floor eligibility, blocked destinations, near-to-far pointer capture, plane identity and removal across session restart.                                                                                                      |

## Suggested sequence

1. **First**, freeze the scene lookup, basis, ray segment and input order fixtures. Bind by identity. Compare discrete outputs exactly and predeclare tolerances for transformed vectors and distances.
2. **Next**, run a shared floor and wall fixture for collision queries, character motion and path planning. Add a seeded emitter with bounds and distribution checks. Log capacity, timestep, solver version, feature flags and fallback behavior.
3. **Then**, exercise the same scene with keyboard, pointer and XR input, accessible controls and spatial audio. Track active listeners, XR layers, audio routes and GPU allocations across repeated create/dispose cycles. Keep unavailable hardware checks open.
4. **Separately**, scope graph execution, navmesh baking, crowd management and additional solver integrations through §95 where they alter architecture. Preserve the single transform authority (§42) and the existing package dependency direction.

## Local verification

The following focused run passed **601 tests across 23 files**. It exercises existing fourJS behavior. The separate #1761 suite adds direct comparisons of lifecycle, observer order, picks and actions. Browser, headset, GPU, Havok and Recast checks remain outstanding.

```bash
node_modules/.bin/vitest run --maxWorkers=2 packages/{scene/tests/{scene-index,scene,reparent},input/tests/{gesture-input,pointer,pick-surface},ui/tests/{panel,accessibility},physics/tests/{physics-event-system,queries,swept-character-controller},physics-rapier/tests/rapier3d-adapter,particles/tests/{emitter,gpu-field-stack,gpu-simulation},motion/tests/{path-planning,waypoint-graph-planner,steering},fourjs/tests/{scene-collision,scene-audio,buffer-audio,audio-bus,webxr,webxr-depth}}.test.ts
```

## Physics V2 differential checks (#1764)

Run `node --test tools/babylon-physics.test.mjs` after building. The [fixture](../tools/babylon-physics.test.mjs) uses Babylon.js 9.40.0 NullEngine with Havok 1.3.14 and the fourJS Rapier 3D adapter through the solver contract. Havok is a test dependency. Both worlds use right-handed coordinates, zero gravity and 1/60 s steps. Box dimensions are the [parent scale](../tools/babylon-scene.mjs) in full units, halved for fourJS.

| Question                          | Conversion and observed result                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which objects lie on the segment? | Set Havok's collector capacity to eight. The default of one truncates a multi-hit query. Sort by distance and compare with fourJS sorted rays bounded to the segment length. With the 30° slope, trigger and floor visible the count is three. Excluding sensors gives two, masking to the floor gives one and an unused bit gives zero. Distances and normal components agree within 0.0001 across three steps.                              |
| Does the character have support?  | Sweep a 0.1 radius sphere down eight units. Multiply Havok hit fraction by segment length. Rapier distance agrees within 0.002, and the upward normal component matches cos(30°) within 0.002. A sphere probe tests the support plane. The [capsule controller tests](../packages/physics/tests/swept-character-controller.test.ts) separately exercise the slope cutoff, blocked steps, headroom and sliding with scripted solver responses. |
| When does a trigger change state? | Move through the upper box at three units per second for 90 steps. Positions agree to 0.0001 at every step. Both emit one entry then one exit. Event tick equality and solver impulse equivalence are outside this assertion.                                                                                                                                                                                                                 |
| Is a planned route clear?         | A direct sweep crosses the box. All three edges of a directed four-node detour clear it. The reverse route is unreachable. Validate each edge with the actual agent radius, since directed A* alone cannot guarantee clearance.                                                                                                                                                                                                               |

Physics V2 integration and fourJS controller integration have different contact and support policies. Do not replay both as writers on one transform. This comparison does not cover Box2D's planar queries, PhysJS, soft bodies, moving-platform friction or a Recast mesh. A navigation mesh would additionally need projection, topology generation, agent-radius erosion, off-mesh links and obstacle updates.
