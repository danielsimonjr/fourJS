# @fourjs/scene

## 0.4.0

### Minor Changes

- ed2da1b: Set the canvas drawing-buffer size, viewport and scissor independently on WebGL2 and WebGPU. Native `Viewport.scissor` clips clears and per-object draws while preserving camera projection and shader viewport dimensions.

  Use `EffectRenderPass.scissor` to limit output conversion to one pane and preserve earlier panes when changing exposure. WebGPU now honors destination rectangles for built-in effects as well as shader graphs.

- ed2da1b: Support optional whole-surface clears on WebGL and WebGPU viewports. Clear the gaps around inset compatibility cameras when autoClear is enabled and pass the renderer pixel ratio to screen shaders while preserving drawing-buffer dimensions.

### Patch Changes

- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
  - @fourjs/math@0.4.0
  - @fourjs/core@0.2.2

## 0.3.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/math@0.3.1

## 0.3.0

### Minor Changes

- cd754e0: Security review fixes, second part. Several limits are new, so input beyond them now throws.

  - A scene tree may be at most `MAXIMUM_SCENE_DEPTH` (512) levels deep. `Node.add` refuses a deeper attach with `INVALID_SCENE_GRAPH`, and model loaders refuse files deeper than 504 levels before they build nodes.
  - OBJ, MTL, 3DS, LWO, COLLADA and USD loaders refuse resource references that name another origin or an absolute path unless `allowAbsoluteUris: true` is set. `composeUsd` has the same option for layer references.
  - A declared `expectedHash` is compared before the loader is given the bytes. On such a load the response has no `body` stream; read it with `arrayBuffer()`, `text()` or `json()`.
  - Path fills, triangulation, Booleans, offsets and strokes stop at a work budget and throw `GeometryWorkLimitError`. Primitive builders refuse more than `MAXIMUM_PRIMITIVE_VERTICES` vertices. `RegularPolygon` sides and `Star` points are at most `MAXIMUM_SHAPE_COUNT` (4096).
  - A light's shadow map is at most `MAXIMUM_SHADOW_MAP_SIZE` (16384) texels on an edge, the shadow atlas is held to the device's largest texture, and a grid of cascade tiles is held to 8192.
  - Bidi levels are resolved in linear time, and a paragraph no longer takes levels from the one before it. `createOpenTypeMsdfAtlas` accepts `maximumFieldWork`.
  - `loadGraph` loads at most `maximumAssets` (4096) assets. A decode worker is stopped when its load times out or is aborted, and its reply is held to `maximumBytes`.
  - New limits on values read from files: swept character `maxSlides` (64), particle trail length (255), soft body substeps (64) and iterations (256), Three track names (1024 characters), LOD levels are restored with one sort.

### Patch Changes

- 4699504: Speed up clearing large listener-free groups while preserving removal notifications, detached-listener diagnostics and subclass hooks.
- 075fa77: Batch removals between observed children in wide groups, reuse ordered prefix sums on wide SubD faces and skip disjoint blocks during path filling. Preserve event order, floating-point addition order and geometry work limits.
- 1ca3ec0: Preserve camera pivots and sunlight shadow settings when copying. Keep the previous depth convention after rejected projection updates, and skip singular planar captures. Reject nonfinite trackball placement and unrepresentable light power before changing scene state.
- Updated dependencies [cd754e0]
  - @fourjs/core@0.2.1

## 0.2.1

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/core@0.2.0

## 0.2.0

### Minor Changes

- dab3949: Accept registered physics world options, managed input and GPU context preferences in Application. Add typed wheel, double-click, gamepad and two-pointer events for scene nodes.
  Add indexed scene snapshots, an oblique camera, viewport depth clears and expanded accessibility state.
- 87e6418: Preserve authored depth conventions during lens rebuilds and stereo or planar captures. Allow array-camera viewports to share a culling frustum while retaining per-eye projection and layers.
- cd06bfb: Bake retargeted skeletal animation into independent clips and inspect the target joints selected by a live retarget mapping.
- efa334e: Copy native perspective and orthographic camera state independently, preserve source focus through scene exchange, and let stereo eyes inherit focus or select their own visibility masks.
- 53cd36a: Support physical lens settings, zoom and view-plane measurements for camera framing.
- 8977dbc: Bind live camera transforms, projection, clipping planes and viewport state to surface shaders. Preserve each WebGPU graph's named uniform bindings when multiple graphs share compiled shader code.
- 1e832da: Expose the off-axis display field-of-view estimate for culling cameras.
- a69316f: Add runtime custom raycast callbacks to CPU picking and preserve the strategy in scene documents.
- 378df9b: Fit directional shadow cascades to asymmetric camera frusta, support authored split distances, and blend adjacent cascades and the far shadow boundary on WebGL and WebGPU.
- 51c6f52: Add diffuse spherical harmonics light probes to scenes. Both GPU backends evaluate the probe against world-space surface normals, and scene documents preserve the coefficients and intensity.
- 40436fb: Observe child additions and removals on their immediate parent, including reparenting operations. Preserve hierarchy consistency when a listener changes parentage during removal.
- 3404113: Preserve authored morph target names in glTF/GLB scene export, including imported names and independent label sets on shared geometry.
- aa86b77: Add inherited group draw ordering to scene traversal, material sections and static batching. The optimizer keeps groups independently editable by default and can combine rigid groups at the same priority with `toBatchedMesh({ groupOrder: "static" })`. Preserve authored and inherited group orders through Three.js ObjectLoader JSON, native scene files and scene copies.
- a86cb3a: Apply full-resolution IES angular photometry to spotlights on WebGL2 and WebGPU, including asymmetric emission, emitter roll, distance attenuation and cast shadows.
- 7a843da: Support adjustable shadow intensity per directional, point and spot light, including imported Three scenes and native scene documents.
- 987525a: Allow lights to freeze their shadow maps and request one refresh while other lights continue updating their own atlas tiles.
- 04a47db: Add lazy depth-first iteration over scene subtrees, visible branches and ancestors.
- fad9ac2: Select level-of-detail subtrees independently for each camera. Nested LOD groups support interpolated world transforms, CPU and GPU picking, and shared shadow maps.
- bb4b754: Add transformed spherical harmonic probe grids, trilinear irradiance queries and a helper that displays the directional lighting at each probe.
- 0f34a78: Support manual world matrices for externally positioned scene nodes and their descendants.
- be2a517: Support signed reflected decomposition, Euler iteration and offset writes, quaternion JSON, dimension-preserving triangle interpolation, and camera projection/unprojection. The Three Object JSON reader reuses the signed decomposition.
- ccabb2c: Project node-space declarations into clip coordinates with an opt-in NodeSpaceView. Screen and viewport UI now require an explicit local-plane body mapping during registration.
- 8288366: Add pivot-aware matrix application, local and parent-axis rotation, local translation, signed world-pose queries, and subtree property lookup.
- 64ecb31: Capture geometry beyond a refractive plane with the original camera pose, asymmetric projection and backend-specific depth convention.
- acf1203: Frame a rectangular display or portal from an off-axis perspective eye.
- 2e58336: Query and set luminous power in lumens for point, spot and rectangular lights using native radiometric units.
- 4caa719: Render planar reflection views using a reflected camera pose and an oblique clip plane for WebGL and WebGPU.
- 84492cc: Add position-driven sunlight with two blended shadow cascades and preserve the aiming mode in native scene documents.
- 3f6e4d3: Project RGB spotlight images with nearest or bilinear sampling, sRGB decoding and per-light optics on both native GPU backends. Round-trip image references in native and Three scene documents.
- 9b68795: Support authored point and spot attenuation with configurable decay, smooth cutoff and spot penumbra, including lights imported from Three.js Object JSON.
- 8f28e96: Add opt-in `QueryableScene` selectors for registered types, tags and local visibility.
- bd578b4: Use BundleGroup to reuse eligible WebGPU unlit draws with live transforms and colors. Preserve the group across scene copies and document round trips. Choose explicit depth predicates in nearest planar and cube shadow graphs.
- 14fb2da: Render one-sided rectangular area lights on Lambertian and physically based materials, with world-space transforms and scene serialization.
- 99938b6: Render rectangular spotlight footprints with lens aspect and penumbra and preserve their settings in native scene documents.
- 3f2c800: Preserve a node's world pose when reparenting, and convert points between scene and local coordinates.
- 3d4f60d: Node.lookAt uses each node's authored up direction. Node copies, native scene documents and Three Object JSON preserve it when aiming again after a reload.
- 880688c: Transfer live animated joint rotations and scaled root displacement between native skeletons with different rest poses and proportions.
- eb72dc6: Support reversed zero-to-one camera projections for picking, culling, frustum guides, wide lines, planar reflections, and CPU Gaussian projection.
- e70ded2: Add event-aware child append and clear operations for native hierarchies.
- 8977dbc: Read live light positions, targets and shadow projections in surface shaders for point, spot and directional lights.
- 9ef0c7f: Capture and restore skeletal bind poses, including rigs with intermediate groups, pivots, reflected joints and manually authored matrices.
- 4689a3c: Set focus and aspect on spotlight shadow cameras, including authored rectangular maps and changing light ranges.
- dc61c0f: Create normalized side-by-side viewports for the left and right eyes of a stereo camera with `createStereoViewports`.
- e618f35: Use camera zoom and independent hysteresis bands for scene LOD selection in rendering and picking. Support explicit per-camera updates and threshold-based level removal.
- 55dfb53: Support reversed camera depth on WebGPU, including GPU picking, meshlet visibility, depth-aware effects and floating-point attachments.

### Patch Changes

- 9ab8d2b: Match r187 camera views under reflected and nonuniformly scaled parents when scale inheritance is disabled.
- e75111f: Support rectangular projectors, projected RGB slides and asymmetric IES profiles in authored classic lighting graphs. Apply the spotlight projection aspect when sampling IES azimuth.
- b3d89fb: Capture independent cube mip levels in RGBA8 or half-float and apply the cube camera's layer mask to every face.

  Build off-center perspective projections directly in the native clip-depth convention with Matrix4.setPerspectiveFrustum.

- bc92d43: Honor per-camera LOD hysteresis in distance queries without changing the selected level.
- aa86b77: Preserve authored up directions on imported Three.js shadow cameras. Directional and spot shadow projections now retain the camera's roll when the light target moves. Point shadows keep their fixed cube-face orientations.
- 60f4610: Reduce shared renderer code by sharing draw-order comparisons, render list assembly and transform math.
- 7b714e9: Apply the spotlight shadow camera's roll to the projected image and rectangular light footprint on WebGL2 and WebGPU.
- 9f0d232: Match the camera-relative first overlap and smooth shadow transitions of r187 sunlight on both GPU backends.
- 5db9356: Export Three ObjectLoader LOD levels, per-view selections, distance thresholds and hysteresis. Frozen LOD indices include the authored initial level before a camera update.
- Updated dependencies [d628bfb]
- Updated dependencies [f6f1f5e]
- Updated dependencies [599e76b]
- Updated dependencies [f65fdf3]
- Updated dependencies [6a08ac1]
- Updated dependencies [479d9d7]
- Updated dependencies [b3d89fb]
- Updated dependencies [de116a3]
- Updated dependencies [c5e1617]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [dd116bc]
- Updated dependencies [37d1f40]
- Updated dependencies [e74b6aa]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [6d30c13]
- Updated dependencies [6f0d953]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [0890d0d]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [77ab6a8]
- Updated dependencies [3d653c1]
- Updated dependencies [2f7db75]
- Updated dependencies [eb72dc6]
- Updated dependencies [385daef]
- Updated dependencies [61c27a4]
- Updated dependencies [1e91092]
- Updated dependencies [7c990a9]
- Updated dependencies [e4ab01d]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [1809980]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [6e035e2]
- Updated dependencies [9283d64]
- Updated dependencies [92f5f68]
- Updated dependencies [009f724]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [397b378]
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Minor Changes

- Initial public release, published as part of fourJS 0.1.0.

## 0.0.1

### Patch Changes

- 13748d1: Add optional `ForceField.sampleTorque` (always N·m) and per-entry `wakesSleepingBodies` so a field can twist a body and opt into waking sleepers without defeating §32. Route §42's `warnAuthorityConflict` through `devWarnOnce`.
