# fourJS guides

Follow the [quick start](../../README.md#quick-start-93), then open
[the first 2D scene](../../examples/first-2d-scene/main.ts). Use the
[example catalog](../../examples/README.md) to run another scene or the
[API map](../Architecture/API.md) to find a specific type.

These guides use workspace imports such as `fourJS/scene`. For an npm
installation, check [import names](../Architecture/API.md#import-spellings)
and [version support](../COMPATIBILITY.md). To port a Three.js application,
start with [the r187 migration guide](three-compatibility.md).

## Build a scene

- [Scene graph and transforms](scene-graph-and-transforms.md) covers nodes, hierarchy, components and events.
- [Cameras and coordinate conversion](cameras-and-coordinate-conversion.md) connects viewports, pointer coordinates, picking and dragging.
- [3D geometry generators](geometry-3d-primitives.md) builds meshes from primitive shapes.
- [Fixed-step simulation](fixed-step-simulation.md) explains the clock, system order and interpolated rendering.
- [Transform authority](transform-authority.md) explains how to hand control between manual input, animation and physics.
- [Polling input and advancing motion](#polling-input-and-advancing-motion) combines keyboard steering, spatial queries and inverse kinematics.

## Render a scene

- [Materials and the render graph](materials-and-render-graph.md) describes material families, pass order and optional pipelines.
- [Raster painting](raster-painting.md) updates a texture as you draw.
- [Custom shaders](custom-shaders.md) covers shader inputs, uniforms and validation.
- [Display color and alpha](shader-display-colors.md) traces color through shader graphs and render passes.
- [Custom renderer backends](custom-renderer-backends.md) describes the renderer contract and registration.

## Simulate a system

- [Units and numerical stability](units-and-numerical-stability.md) helps choose scales, time steps and tolerances.
- [Collision filtering](collision-filtering.md) controls which bodies interact.
- [Soft bodies](soft-bodies.md) adds deformables and couples them to a rigid-body world.
- [Custom solver adapters](custom-solver-adapters.md) covers solver registration and capabilities.
- [Engineering dashboard](engineering-dashboard.md) connects measurements to an on-screen interface.
- [Digital twin](digital-twin.md) follows a motor simulation through control, recording and replay.

## Save, deploy and debug

- [The `.four` binary format](four-binary.md) explains headers, chunks and size limits.
- [Security and untrusted content](security-and-untrusted-content.md) describes validation and resource limits.
- [Workers and cross-origin isolation](workers-and-cross-origin-isolation.md) covers worker setup and deployment headers.
- [Development warnings](development-warnings.md) explains validation, allocation and leak checks.
- [Performance optimization](performance-optimization.md) shows how to measure and reduce frame costs.

## Migrate from Three.js r187

For a native rewrite, compare [the same scene in both engines](from-three.md).
To keep supported imports, follow the [compatibility guide](three-compatibility.md).
Check the [parity tracker](../R187-PARITY-STATUS.md) for gaps and verification limits.

| Area                 | Compare behavior and find tests                                                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Math                 | [Vectors, matrices and primitives](three-math-functions.md) · [Color and scalar operations](three-color-scalar-functions.md) · [Interpolants](three-interpolants.md)               |
| Scene                | [Core resources](three-core-resources.md) · [Object3D methods](three-object3d-functions.md) · [Object modules](three-object-modules.md) · [Object add-ons](three-object-addons.md) |
| View and interaction | [Cameras](three-camera-functions.md) · [Controls](three-control-behaviors.md) · [Audio](three-audio.md)                                                                            |
| Rendering            | [Lights and shadows](three-light-functions.md) · [Renderer add-ons](three-renderer-addons.md) · [MaterialX shader functions](materialx-shader-functions.md)                        |
| Animation            | [Clips and tracks](three-animation-clips.md) · [Actions and mixers](three-animation-functions.md) · [Bindings and utilities](three-animation-binding-functions.md)                 |
| Assets and tools     | [Loader modules](three-loader-modules.md) · [Inspector operations](three-inspector.md)                                                                                             |

## Polling input and advancing motion

The scheduler takes elapsed **seconds**. Call `step` once per frame. Its fixed
callback can run several times before a single render. This example steers
toward a target while W is held. Call `dispose` when the input surface goes away.

```ts
import { KeyboardState, type KeySurface } from "fourJS/input";
import { Vector3 } from "fourJS/math";
import {
  Scheduler,
  SpatialHash,
  SteeringAgent,
  seek,
  solveTwoBoneIK,
} from "fourJS/motion";

function controller(surface: KeySurface, target: Vector3) {
  const keys = new KeyboardState(surface);
  const agent = new SteeringAgent();
  const force = new Vector3();
  const clock = new Scheduler({
    onFixedStep({ fixedDeltaTime }) {
      agent.beginSteering();
      if (keys.isDown("KeyW")) agent.addSteering(seek(agent, target, force));
      agent.integrate(fixedDeltaTime, agent.endSteering(force));
    },
  });
  return {
    agent,
    step: (seconds: number) => clock.step(seconds),
    dispose: () => keys.dispose(),
  };
}
```

For a crowd, insert all agents before querying so every agent sees the same
positions. Rebuild the hash each step or call `update` after moving agents.
The final argument to `query` excludes the current agent by its numeric key.

```ts
const hash = new SpatialHash<SteeringAgent>({ cellSize: 4 });
const nearby: SteeringAgent[] = [];
function indexCrowd(agents: SteeringAgent[]) {
  hash.clear();
  agents.forEach((agent, key) => {
    const { x, y, z } = agent.position;
    hash.insert(key, x, y, z, agent);
  });
}
function neighbors(key: number, position: Vector3) {
  return hash.query(position.x, position.y, position.z, 4, nearby, key);
}
```

Consume the result before the next query reuses `nearby`. To pose a two-link
arm independently, supply a root, a target, two positive link lengths and a
pole hint to choose the bend plane. Use one coordinate space throughout.

```ts
const pose = solveTwoBoneIK(
  new Vector3(0, 0, 0),
  new Vector3(1, 1, 0),
  1,
  1,
  new Vector3(0, 0, 1),
);
```

## Conventions every guide assumes

- The world is right-handed and Y-up in both 2D and 3D. Angles use radians and time uses seconds.
- Attach components with `node.addComponent(...)`, one per type per node (§6a).
- Simulation advances in fixed steps. Rendering interpolates between those steps (§10, §43).
- Exactly one system owns a node’s transform at a time (§42).

Section numbers refer to the [specification](../SPECIFICATION.md).

## Examples and tests

Follow an example to its browser or integration test. The
[test inventory](../../tests/README.md) explains how to run each suite.

| Task                            | Evidence                                                                                                                                                                                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Select a backend                | Compare the [WebGL scene](../../examples/first-3d-scene/main.ts) with [backend selection tests](../../tests/integration/backend-selection.test.ts) for WebGL and WebGPU.                                                                  |
| Animate or drag a shape         | The [2D scene](../../examples/first-2d-scene/main.ts) exercises [animation](../../tests/browser/animation.spec.ts), [interaction](../../tests/browser/interaction.spec.ts) and [picking](../../tests/browser/picking.spec.ts).            |
| Load a model                    | Trace [glTF loading](../../examples/gltf-model/main.ts) through the [browser test](../../tests/browser/gltf.spec.ts).                                                                                                                     |
| Display text and widgets        | Build a glyph atlas with `fourJS/text` and import `Text` from `fourJS/text/node`. See the [text](../../tests/browser/text.spec.ts) and [UI](../../tests/browser/ui.spec.ts) checks.                                                       |
| Simulate particles              | Compare the [emitter demo](../../examples/particles-demo/main.ts) with [browser assertions](../../tests/browser/particles.spec.ts).                                                                                                       |
| Save a scene and solver state   | The [motor demo](../../examples/flagship/motor-digital-twin/main.ts) uses scene serialization and snapshots. Register scene node types before serializing a `Renderable`.                                                                 |
| Animate and pick skinned meshes | [Skin palette tests](../../tests/integration/interpolated-skin-palettes.test.ts) cover local pose interpolation. [GPU picking tests](../../tests/integration/skinned-gpu-picking.test.ts) check deformed silhouettes on WebGL and WebGPU. |

## More resources

Check [compatibility tables](../COMPATIBILITY.md) for platform, renderer,
solver, format and plugin support. The [documentation index](../README.md)
links to package sources, architecture, tests and the specification.
