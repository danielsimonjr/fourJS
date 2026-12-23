# Porting a Babylon.js application to fourJS

[Issue #1768](https://github.com/danielsimonjr/fourJS/issues/1768) · [Plan](plans/BABYLON-PARITY-PLAN.md) · [Recorded comparison](../tools/reference/babylon/migration.test.mjs) · [Native application](../tools/reference/babylon/port.mjs) · [Optional inspector](../tools/reference/babylon/port-debug.mjs)

## Run the port

```sh
bun install --frozen-lockfile
bun run build
node --test tools/reference/babylon/migration.test.mjs
```

The application moves two triangular meshes in opposite directions and exposes a live speed control. The port and the recorded Babylon version use the [same fixture](../tools/reference/babylon/scene.mjs), right-handed Y-up coordinates and an orthographic camera. The Rig parent translates by (1, 2, −3) and scales by (2, 1, 0.5). Each run starts Arm at (1, 2, −3) and Leg at (1, 2, −2) in world space. There are two material bindings and one shared geometry in fourJS.

The test compares initial positions and all six world coordinates after each of 60 frames at 1/60 s, with absolute error below 0.000001. Speeds are 0.5 and 1.5 local units per second for 30 frames each. Arm ends at (3, 2, −3) and Leg at (−1, 2, −2). The reference positions are recorded from scene renders with the Babylon.js 9.40.0 NullEngine. The port steps an initialized Application and checks 60 submissions to NullRenderer. These backends do not demonstrate pixel equivalence or GPU performance.

The native entry imports built ESM through the workspace package name `fourJS` and its declared subpaths. For the published package, substitute `@danielsimonjr/fourjs` and retain the subpath suffixes after confirming the release contains those exports.

## Changes at the call sites

| Babylon operation                                  | Native route                                                            | Required change                                                                                                                                                                                                |
| -------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NullEngine`, `Scene`, `scene.render()`            | `Application` from `fourJS`, `NullRenderer` from `fourJS/render`        | Use the application's scene. Initialize, start and supply elapsed seconds to `step`. The host owns scheduling.                                                                                                 |
| `FreeCamera` in orthographic mode                  | `OrthographicCamera`, `createFullscreenViewport` from `fourJS/scene`    | Pass explicit extents and clip planes and register a view. No free-camera controls are needed for this stationary view.                                                                                        |
| `TransformNode`, mesh parent assignment            | `Group.add` and `resolveWorldTransform` from `fourJS/scene`             | Keep node references and query the resolved world matrix. For a later position change use `position.setX(x)`. Direct assignment to `position.x` needs `transform.markDirty()` to invalidate cached transforms. |
| `VertexData.applyToMesh`, `Mesh`                   | `BufferGeometry` from `fourJS/geometry` and `Mesh` from `fourJS/render` | Supply typed arrays and bind geometry and material at construction. Keep an owner for shared geometry.                                                                                                         |
| Emissive `StandardMaterial` with lighting disabled | `UnlitMaterial` from `fourJS/materials`                                 | Preserve the intended flat color. A class named StandardMaterial exists in both engines. Its presence does not resolve channel or lighting semantics.                                                          |
| `onBeforeRenderObservable.add`                     | `app.on("update", callback)`                                            | Read deltaTime in seconds and keep the unsubscribe function. See [event order](BABYLON-RUNTIME.md) for recursive listeners.                                                                                    |
| `scene.debugLayer.show()` and hide                 | `ParameterInspector` from `fourJS/diagnostics`                          | Explicitly supply a DOM host and getter/setter pair. Call the returned hide function before disposal. The diagnostics subpath adds panels beyond the root `diagnostics` namespace.                             |
| Engine shutdown                                    | `dispose()` in the port                                                 | Unsubscribe, dispose the application, then release the externally supplied renderer, shared geometry and both materials. Verify disposed flags.                                                                |

There are no direct bindings for `NullEngine`, `FreeCamera`, `TransformNode`, `VertexData`, `Observable`, `DebugLayer`, `ShowInspector`, `AdvancedDynamicTexture`, `SceneLoader` or `GLTF2Export` in the reviewed fourJS root and its native module namespaces. The table resolves the first five for this use case. The rest require workflow-specific replacements. No `@babylonjs/*` import alias, Babylon prototype registration or unsupported internal deep import is used by the port.

## Debug overlay and bundle cost

The native panel mounts twice on a minimal EventTarget-based host. Each cycle adds one render listener, changes speed via a slider, verifies the numeric field, removes the panel and restores the original listener count. The test keeps both controls alive, checks their change/input handlers are gone and attempts a stale edit. Disposal leaves zero application listeners. This covers the native inspector lifecycle. Babylon's browser inspector, real focus behavior, remote connections, undo history and scene explorer are unverified.

| Entry                      | Minified bytes | Gzip bytes |
| -------------------------- | -------------: | ---------: |
| Headless application       |         75,977 |     24,526 |
| Application with inspector |         79,671 |     25,876 |
| Added by the debug entry   |          3,694 |      1,350 |

Measured with Node 24.22.3 and Vite 8.4.2, ES2022 target, production `__FOUR_DEV__=false`, preserved entry exports, gzip level 9. The test builds both in memory and prints fresh measurements. It checks one self-contained chunk per entry, no modules from `node_modules` and exclusion of the parameter inspector from the base chunk. These are fixture observations, separate from §86 example budgets. The harness, recorded reference, DOM host and GPU backends are excluded.

## Extension audit

The core inventory excluded satellite packages. The following review sampled published `@babylonjs/<package>@9.40.0` npm archives and counted declaration files, including re-exports, implementation declarations and generated bundles. File counts identify the inspected artifacts. They do not count public APIs. To repeat a count, substitute the package name in this read-only command.

```sh
url=$(npm view @babylonjs/gui@9.40.0 dist.tarball)
curl -fsSL "$url" | tar -tzf - | grep -Ec '\.d\.ts$'
```

| Package                  | Declaration files | Reference surface and fourJS route                                                                                                                                 | Remaining evidence                                                                                                      |
| ------------------------ | ----------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| gui                      |               182 | 2D AdvancedDynamicTexture and 3D controls. Start with `fourJS/ui` widgets, skins and keyboard traversal.                                                           | Compare texture resolution, projected coordinates, occlusion, focus and disposal.                                       |
| accessibility            |                 1 | Bundled accessibility library. Use `installAccessibilityMirror` for fourJS widgets.                                                                                | Verify screen-reader labels, tab order, disabled subtrees and scene replacement.                                        |
| inspector                |               622 | Full, lite and legacy routes plus property and texture editors. Use the diagnostics subpath to select parameter, texture, performance, memory and timeline panels. | Exercise selection, host replacement, texture ownership and error cleanup. No remote inspector is enabled.              |
| loaders                  |               283 | glTF, OBJ, STL, BVH, FBX, SPLAT and USD. Start with `fourJS/assets` decoders and native instantiate helpers.                                                       | [Asset evidence](BABYLON-ASSETS.md) covers selected GLB behavior. Check codec availability and registration per format. |
| serializers              |               115 | glTF, OBJ, STL, USDZ, BVH and 3MF. The root exports `exportMeshSceneGlb`, `exportMeshSceneObj`, `exportMeshSceneStl` and `exportMeshSceneUsdz`.                    | Review writer losses separately. BVH and 3MF reader support leaves writer gaps.                                         |
| materials                |               104 | Grid, fire, fur, water and other shaders. Inspect `fourJS/materials` and the native water implementation.                                                          | Freeze shader inputs and compare lit, fogged and transparent output per backend.                                        |
| procedural-textures      |                42 | Brick, cloud, Perlin noise, wood and others. Use shader nodes or generated textures.                                                                               | Define seeds, repeat modes, filtering and color space before comparing samples.                                         |
| post-processes           |                13 | ASCII art, digital rain and edge detection. `renderTargetToAscii` offers a CPU output route.                                                                       | Check glyph selection, temporal state and pass ordering. CPU output does not establish GPU pass parity.                 |
| addons                   |                96 | Atmosphere, HTML mesh, MSDF text, multitexture and navigation. Inspect HTMLMesh, InteractionManager, text and path planners.                                       | Compare DOM event forwarding, glyph edge coverage and navmesh queries independently.                                    |
| viewer                   |                 2 | Full viewer entry. Compose application, asset, controls and diagnostics explicitly.                                                                                | No drop-in viewer element assumed. Exercise resize, model replacement, load failure and disconnection.                  |
| gui-editor               |                 1 | Standalone GUI authoring bundle. Native UI describes runtime controls.                                                                                             | Define document import, constraints, undo and asset references before supporting authoring.                             |
| node-editor              |                 1 | Material graph editor. Inspect ShaderGraphInspector and registered shader operators.                                                                               | Compare typed ports, invalid cycles, persistence and generated shader behavior.                                         |
| node-geometry-editor     |                 1 | Procedural geometry authoring. Native geometry builders supply individual operations.                                                                              | No verified graph reader. Compare topology and deterministic regeneration first.                                        |
| node-render-graph-editor |                 1 | Frame graph authoring. Native graph traversal and `drawRenderGraph` provide runtime diagnostics.                                                                   | Verify pass dependencies, transient resource lifetime and editable graph round trips.                                   |
| node-particle-editor     |                 1 | Particle graph authoring. Native emitter and fields provide runtime primitives.                                                                                    | Need trigger order, nested emitter limits, CPU/GPU behavior and document validation.                                    |

The inspected editor packages each use a bundled declaration file. Their size cannot be inferred from that count. Use `EditorToolRegistry` for host-selected tool factories. Identical registration is a no-op, conflicting registration throws, and there is no unregister operation. Keep short-lived panels scoped to their host. Treat imported graphs as untrusted data and gate new execution or editor infrastructure through §95 and §96. Hosted playgrounds, native wrappers, DCC plugins and third-party packages remain outside this audit.
