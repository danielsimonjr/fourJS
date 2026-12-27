# @fourjs/scene

Scene graph — the shared model all four pillars act on. Part of [fourJS](../../README.md).

Implements §6–8, §42–43, and §46–48 of [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped across Phases 1–3 and 7. Right-handed Y-up transforms, radians.

## What's here

- **Hierarchy** — `Node` (single inheritance over `@fourjs/core`'s `EventEmitter`, typed `NodeEventMap`, component host), `Group`, `Scene`, and `NodeSpace` (§8 mode on the node, with `NODE_SPACE_SERIALIZER`).
- **`Transform`** — position/rotation/scale with a dirty channel driven by math change-hooks, plus `resolveWorldTransform` / `resolveWorldTransforms` (world matrices resolve per fixed step; staleness tracking includes parent identity).
- **Transform authority (§42)** — `TransformAuthority` (`manual`, `animation`, `kinematic`, `physics`, `blended`, `constraint`, `network`), `DEFAULT_TRANSFORM_AUTHORITY`, and `warnAuthorityConflict` (conflicts warn, never silently overwrite; takes a structural `AuthorityNode`).
- **Cameras and viewport (§47–48)** — `PerspectiveCamera` / `OrthographicCamera` / `ScreenCamera` with depth-range-parameterized projection, `Viewport` / `createFullscreenViewport`. Camera _rigs/controls_ belong to `@fourjs/motion` (`OrbitRig`, `FollowRig`, `LookAtConstraint`; `TrackballRig` lives here because it is defined over a viewport in screen space).
- **Render interpolation (§43)** — `PoseBuffer` (lerp/slerp between physics poses), `PoseSnapshotSystem` / `createSnapshotSystem`, and `PoseTarget` (position + rotation history; the §19 blending input captured by `@fourjs/physics`'s capture system).
- **Bones and skeletons (§54)** — `Bone` is a node; `Skeleton.update(skinRoot, worldOf?)` writes the joint palette. Omit `worldOf` for resolved worlds; the interpolated render list supplies a provider that composes §43 local poses, then runs the palette product. Palettes are never matrix-lerped.

Listen for `childadded` or `childremoved` on a parent to observe changes to its direct children. Each notification includes the child as `node` and the parent as `parent`. Reparenting sends a removal to the previous parent and an addition to the new parent.

Camera shaders can read an authored `camera.normalMatrix`. Assign a `Matrix3` when an application supplies this transform. Shader bindings use identity by default.

## Clearing wide groups

`clearNodeChildren(parent)` takes a snapshot in insertion order. Each child
detaches before its `removed` event, then the parent receives `childremoved`.
Listeners can still see later siblings, move them elsewhere or add new children.
A nested clear inside `childremoved` detaches children immediately and queues
further `childremoved` notifications until the current dispatch finishes.

With at least 2,048 children remaining, a plain `Group` without listeners
can remove a run of listener-free plain `Group` children at the front of its
live array in one operation. The run must match the snapshot, with the original
removal and event methods intact. Every child still goes through detach cleanup,
diagnostics and event dispatch in order. Even a spent `once` listener may still
be running and queue another event for a later subscriber.

An observed child goes through ordinary removal. The next batch checks the
live list, methods and listeners again in case a callback changed them.
Consecutive individual removals switch the rest of the clear to the ordinary
snapshot loop. A persistent parent listener therefore still sees every
intermediate state.

With a persistent parent listener, each removal updates the same live
`children` array before callbacks run. Removing the first child can shift
every remaining sibling. Clearing _n_ children this way can take O(_n_²)
time even when each callback does constant work. This preserves the order
of notifications and lets a callback inspect or reparent later siblings.

After `bun run build`, run `node packages/scene/benchmarks/clear-children.mjs`
and `bun packages/scene/benchmarks/clear-children.mjs` from the repository root.
The table compares the original loop at `544f95c` with the bulk clear on a
shared Linux x64 Xeon Platinum 8370C host. Each cell is the median time in
milliseconds for five listener-free clears after one warmup, excluding setup.
Host load and garbage collection affect the results.

| Runtime      | Method   | 10,000 children | 20,000 | 40,000 | 80,000 |
| ------------ | -------- | --------------: | -----: | -----: | -----: |
| Node 24.22.3 | Original |            10.5 |   60.1 |  138.4 |  904.7 |
| Node 24.22.3 | Bulk     |             4.3 |   11.1 |   15.6 |   30.1 |
| Bun 1.4.2    | Original |             9.5 |   40.0 |  153.7 |  676.8 |
| Bun 1.4.2    | Bulk     |             1.0 |    1.2 |    3.7 |    7.1 |

## Staged / not yet implemented

- A render/UI consumer that _places_ a node from `NodeSpace`'s presentation modes (`screen` / `viewport` / `camera` / `billboard`). The declaration and §79 pair ship; placement is still §47/§48/§74.

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/scene`; publishes as `@danielsimonjr/fourjs-scene`.

### Diffuse light probes

Add a `LightProbe` to a scene to illuminate matte surfaces with a world-space radiance field. Write linear RGB values into the nine vectors of `probe.sh.coefficients` in real spherical harmonics order from L00 to L22. Visible probes on the active layers add together, each weighted by its `intensity`. Lit and standard materials receive the cosine-convolved diffuse term on WebGL 2 and WebGPU. Probe position and rotation do not affect the authored world-space coefficients.

### Desktop stereo views

Pass the full display's perspective camera to `StereoCamera.update(source)` after moving it. Keep the two eyes unparented because the rig writes their world poses directly. Render `rig.left` and `rig.right` into the left and right halves of the display. The rig defaults to 0.064 units of eye separation and a convergence distance of 10 units. Points on that plane have equal eye-relative image positions. Set `aspect: 1` when each eye viewport has the source camera's full aspect ratio.

Perspective cameras accept physical film gauge and horizontal film offset in
millimeters. Use `setFocalLength(mm)` to refresh the lens. Both perspective
and orthographic cameras support `zoom`, `getCameraViewBounds(camera, distance, min, max)`
and `getCameraViewSize(camera, distance)`, including tiled projections. Refresh the projection
after directly editing lens fields.

## Planar reflection captures

Call `reflection.update(sourceCamera, worldPlane)` on a `PlanarReflectionCamera` before rendering it into a target. On a true result, draw the scene with the mirror surface excluded. The camera mirrors the eye and clips geometry across the plane for both GPU depth conventions. The projection preserves tiled or asymmetric source lenses. A false result leaves the last usable capture camera in place. This includes an edge-on clipping plane that would make an orthographic projection singular. For refraction, call `PlanarRefractionCamera.update(sourceCamera, worldPlane)` with the same inputs. It keeps the original viewpoint and winding and excludes geometry between the eye and the interface.

## Transferring motion between rigs

Construct a `SkeletonRetarget` with source and target skeletons in their rest poses. Call `update()` after animating the source. Unique joint names match automatically, or `joints` can supply pairs of source and target indices. Use `sourceSpace` and `targetSpace` for characters placed independently in the scene. The retargeter transfers rotations through TRS-authored chains and keeps target proportions. Set `translationJoint` to a mapped target index and `translationScale` to transfer hip displacement as well.

To save a reusable animation, call `bakeRetargetClip(source, target, clip, options)` from `fourJS` with both rigs in their rest poses. It samples private copies at `fps` (30 by default), includes the final pose and preserves clip markers. Play the result with an `AnimationMixer` targeting the destination skeleton. Only mapped rotations and the selected translation joint receive tracks.

## Skeletal bind poses

`captureSkeletonBindPose(bones, skinRoot)` records the current pose of a native rig relative to its mesh or skin root. Assign the resulting skeleton to the mesh. To return an imported or captured skeleton to its bind pose after animation, call `restoreSkeletonBindPose(skeleton, skinRoot)`. It updates the joint palette immediately and retains animated TRS channels for ordinary joints. A sheared local bind transform uses manual matrix mode.

Use `frameCameraWindow(camera, eye, bottomLeft, bottomRight, topLeft)` for a tracked display or portal. Supply the eye and rectangle in the camera parent's coordinates and refit when either moves. The helper sets the camera pose and lens, keeps its clip distances, and preserves the off-axis window when switching backend depth conventions. Call `estimateCameraWindowFieldOfView(eye, bottomLeft, bottomRight, topLeft, viewportAspect)` to obtain the r187 culling estimate in radians for a separate culling camera.

Register distance levels with `lod.addLevel(node, distance, hysteresis)`. Hysteresis is the fraction of the entry distance retained when approaching a level, from 0 through 1. Rendering and picking use distance divided by camera zoom and keep separate histories for each camera. Set `autoUpdate = false` and call `lod.update(camera)` to control switching explicitly. `getCurrentLevel(camera)` reports that camera's index, and `removeLevel(distance)` detaches the registered subtree.

## Rectangular area lights

`new RectAreaLight({ width: 2, height: 0.5, intensity: 3, color: [1, 0.8, 0.6] })` creates a one-sided, uniformly emitting panel. The panel occupies its local XY plane and shines along local −Z. Its width and height are full side lengths. Rotation and parent scaling transform the emitting rectangle. Intensity is linear radiance per unit projected area, so doubling the area doubles the total emitted flux.

WebGL2 and WebGPU integrate the finite emitter against Lambert and Standard material lobes using sixteen Gaussian quadrature samples per fragment. Each rectangle occupies one of the eight positional-light slots. Very close receivers and nearly mirror-smooth highlights can reveal the finite sampling density. The direct-light pass integrates unshadowed emission.

## Photometric spotlights

Enable `registerGlIesLights()` or `registerWebgpuIesLights()` before initializing the corresponding native renderer. Load a luminaire with `createIesLoader()` and assign `light.iesMap = createIesTexture(profile)` to a `SpotLight`. Set `light.intensity = profile.peakCandela` to restore the file's measured brightness, or choose another peak intensity. The map replaces the analytic cone ramp. Distance falloff, range, light color and shadow settings still apply. Assign `null` to restore the cone.

Polar angle runs from the local −Z axis to its opposite. At a fixed polar angle, azimuth progresses from local −X through −Y, +X and +Y. Azimuth repeats across the seam. The light's world transform rotates the pattern. Both Lambert and Standard materials sample its full resolution, including distinct profiles on multiple lamps. Scene documents reference profile textures through the texture catalog.

Use `reparentPreservingWorld(node, parent)` to keep a subtree in place while changing its parent. Pass `null` to detach it. The operation retains authored pivots and reflected scales. When the required local pose contains shear, set `node.transform.matrixAutoUpdate = false` before moving it to retain the full matrix. Use `localToWorld(node, point, out?)` and `worldToLocal(node, point, out?)` to transform points against the current hierarchy.

A `Gyroscope` group keeps its locally authored orientation in world space while following its parent's translation and scale. Descendants, camera queries and interpolated render poses use the same transform. Reparenting preserves a representable world pose and rejects shear that the new hierarchy cannot reproduce.

[Three.js r187 camera operations](../../docs/guides/three-camera-functions.md) maps perspective, orthographic, stereo, cube and array camera functionality, including physical focus and independent camera copies.

### Position-driven sunlight

Create a sun with `new SunLight({ castShadow: true })`. Its parallel rays point from the resolved world position toward the origin. The sun starts directly overhead and defaults to two 1024-pixel shadow cascades with a 10% blend and a 500-unit range.

### Optional scene selectors (§46)

```ts
import { QueryableScene } from "@fourjs/scene";
import { Mesh } from "@fourjs/render";

const scene = new QueryableScene();
scene.queryTypes.set("Mesh", Mesh);
const first = scene.query("Mesh.dynamic[visible=true]");
const all = scene.queryAll(".dynamic");
```

Register constructors under stable names. The built-in names are `Node` and `Scene`.
Searches include the root and read the current graph in depth-first order.
All listed tags must match. Visibility tests the node's own flag independently of
its parents and layers. Unknown types return no matches. Invalid syntax and strings
outside the 1–1024 character range raise `RangeError`. Use `findByTag` for tags
that need punctuation or spaces.

## Reusing WebGPU draws

Add meshes to a `BundleGroup` to let WebGPU record eligible unlit draws. Transforms, colors, visibility and sorting stay live. Set `group.needsUpdate = true` after structural edits. Set `group.static = false` to disable reuse for that subtree.

WebGPU records one command bundle per eligible draw. Textured, vertex-colored, morphed, indirect and partial draws, multisampled and stencil passes, and backends without bundle support still use ordinary submission. Three Object JSON and the registered fourJS scene serializers preserve the static flag and group order. Reloading or cloning creates new recording identities.
