# @fourjs/animation

## 0.3.3

### Patch Changes

- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
  - @fourjs/scene@0.4.0
  - @fourjs/math@0.4.0
  - @fourjs/motion@0.3.0
  - @fourjs/core@0.2.2

## 0.3.2

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/math@0.3.1
  - @fourjs/motion@0.2.3
  - @fourjs/scene@0.3.1

## 0.3.1

### Patch Changes

- 2b1160e: Respect layer weights and additive blending when a channel first appears above the base layer. Preserve the input buffer when reordering keyframes stored in a Node Buffer.
- a24195b: Animation paths can select child nodes named after inherited methods while retaining root property getters. Reject reserved prototype keys before resolving selectors, bones and morph names.
- 8dbf01c: Security review fixes for content that an application loads.

  - glTF and manifest references such as `\\host/x` or `" https://host/x"` no longer pass as relative. A backslash in a relative glTF URI resolves as `/`.
  - The glTF loader has two new limits: `maximumAccessorBytes` (default 16 × `maximumBytes`) for all accessor reads of one document and `maximumTextureBytes` (default 32 × `maximumDecodedBytes`) for all decoded textures. `Infinity` turns either off.
  - A TIFF's size budget covers all its tiles together. LUT, USDA and XML text is read in linear time. A ZIP entry cannot declare more than deflate can produce.
  - An animation track path cannot name `__proto__`, `constructor` or `prototype`. One `advance` walks at most 10,000 loop wraps of a clip.
  - Rapier, Box2D and PhysJS adapters check a snapshot before they replace the live world, and cap the per-step iteration counts a snapshot may set. A replay may declare at most `MAXIMUM_REPLAY_STEPS` steps. A soft body from a file is limited in particles and solver passes.
  - Renderer `resize` throws a `RangeError` for a non-finite size and clamps the buffer edge to `MAXIMUM_SURFACE_DIMENSION`. Shader programs and pipelines that no live shader graph uses are released. Shader snippet expressions are limited to 256 nesting levels and 1024 operands.

- cd754e0: Security review fixes, second part. Several limits are new, so input beyond them now throws.

  - A scene tree may be at most `MAXIMUM_SCENE_DEPTH` (512) levels deep. `Node.add` refuses a deeper attach with `INVALID_SCENE_GRAPH`, and model loaders refuse files deeper than 504 levels before they build nodes.
  - OBJ, MTL, 3DS, LWO, COLLADA and USD loaders refuse resource references that name another origin or an absolute path unless `allowAbsoluteUris: true` is set. `composeUsd` has the same option for layer references.
  - A declared `expectedHash` is compared before the loader is given the bytes. On such a load the response has no `body` stream; read it with `arrayBuffer()`, `text()` or `json()`.
  - Path fills, triangulation, Booleans, offsets and strokes stop at a work budget and throw `GeometryWorkLimitError`. Primitive builders refuse more than `MAXIMUM_PRIMITIVE_VERTICES` vertices. `RegularPolygon` sides and `Star` points are at most `MAXIMUM_SHAPE_COUNT` (4096).
  - A light's shadow map is at most `MAXIMUM_SHADOW_MAP_SIZE` (16384) texels on an edge, the shadow atlas is held to the device's largest texture, and a grid of cascade tiles is held to 8192.
  - Bidi levels are resolved in linear time, and a paragraph no longer takes levels from the one before it. `createOpenTypeMsdfAtlas` accepts `maximumFieldWork`.
  - `loadGraph` loads at most `maximumAssets` (4096) assets. A decode worker is stopped when its load times out or is aborted, and its reply is held to `maximumBytes`.
  - New limits on values read from files: swept character `maxSlides` (64), particle trail length (255), soft body substeps (64) and iterations (256), Three track names (1024 characters), LOD levels are restored with one sort.

- Updated dependencies [4699504]
- Updated dependencies [2b1160e]
- Updated dependencies [075fa77]
- Updated dependencies [1ca3ec0]
- Updated dependencies [cd754e0]
  - @fourjs/scene@0.3.0
  - @fourjs/motion@0.2.2
  - @fourjs/core@0.2.1

## 0.3.0

### Minor Changes

- 86bf817: Add forward geodetic conversions, cyclic Halton sampling, independently textured ground tiles and reusable animation target masks.

### Patch Changes

- 6014979: Convert Earth-fixed positions to geodetic coordinates and local tangent frames. Reject tiled ground buffers above 64 MiB before allocation. Reassigning the same animation mask now leaves playback unchanged. Use syncWithMask after editing a mask in place.
- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/core@0.2.0
  - @fourjs/motion@0.2.1
  - @fourjs/scene@0.2.1

## 0.2.0

### Minor Changes

- 955462b: Convert absolute animation tracks to additive layers relative to a sampled reference pose.
- 2e805dd: Mix actions on independent optional roots with one clock, inspect action ownership and running state, and release individual action or root caches. Scheduled actions hold their starting pose until local playback begins.
- 2f31659: Select root-local animation clips by name or cached UUID. Authored additive blending and RGB alpha deltas survive native editing, persistence, and Three JSON interchange.
- c257bcb: Extract independently playable animation intervals with rebased keys and event markers.
- ea0c392: Register application-specific track codecs when saving and loading animation clips.
- 6a2c327: Sample authored time/value Bézier keyframe handles and preserve them through native clip editing. GLB export reports tracks with unrepresentable temporal handles.
- 3cd9714: Clone, find, fit and frame-trim authored clips and build ordered native channels from sparse or packed keyframes.
- aa13f13: Bind imported Euler rotation tracks to native scene quaternions with per-node order and angle continuity.
- 523fd43: Build playable morph animation clips from explicit target sequences or numbered pose names.
- a8dd718: Optimize animation clip keys while preserving playback timing, event markers and interpolation.
- bea0ecc: Add packed numeric sampling for step, linear, smooth, quaternion and Bézier interpolation, with reusable output storage and extensible interval evaluation.
- 06456d8: Save and load authored native clips with typed keyframes, cubic handles and JSON-compatible animation events.
- 4021fa2: Clone, trim and retime native animation tracks, preserving Hermite derivative units for vector and quaternion curves.
- 89578d0: Resolve native clip bindings across scene hierarchies, bone names and morph slots with bracket and quoted property access.
- c716004: Play multiple clip actions across dynamic target groups with shared evaluation, per-property writer ownership and independently restored member values.
- 6abf31a: Sample native clip tracks once per pose and apply their values to a changing group of animation targets.
- 83d6b39: Author smooth tracks with nonuniform key spacing and independent natural, flat or wraparound endpoint derivatives.
- 166323a: Mix independently sampled animation values on a single bound property with weighted and additive accumulation, original-pose restoration and changed-value writes.
- 9e7f4b7: Export native clips and property tracks to Three.js animation JSON, preserving nonuniform cubic curves, metadata and supported interpolation modes.
- 6c4cc2e: Import Three.js animation clip JSON and AnimationLoader documents into native animation playback.
- 21d4907: Import sparse Three animation key records and qualified node selectors, and expose path parsing, name sanitizing and bone-aware scene lookup.
- ccabb2c: Restore an active timeline's elapsed time and nested marker positions without replaying callbacks, including markers configured for seek replay.
- 4d5c87e: Blend independently scheduled normal and additive clip actions with per-action speed, weight, fading, warping and loop completion.

### Patch Changes

- f65fdf3: Keep pending fixed steps through pause, compute stable angles for extreme finite vectors, and sequence adjacent tween channels across nested timelines.
- 78caaf7: Allow sampled subclips of cloneable tracks to be cloned while preserving their interpolation.
- baef271: Allow sampled subclip tracks to be trimmed and retimed while preserving their original interpolation between retained keys.
- 05f7b17: Match Three.js r187 fractional animation frame timing and Bézier handles, read PLY files with carriage-return line endings, and preserve compatible rotation, vector and Matrix3 subclasses when cloning.
- f4c6e87: Preserve signed playback speed when a halt pauses an animation action, and apply elapsed warp endpoints when playback resumes.
- 8b2c2c9: Restore retained animation actions to the mixer cache when replayed after eviction, including their root and blend mode.
- c567127: Rewind inactive cached action clocks during absolute mixer seeks so their next playback starts at the mixer origin.
- 3d4f60d: Preserve dotted node names when writing Three animation track selectors, including names with quotes or native transform aliases.
- 3d4f60d: Round-trip per-mesh morph target names and aliases, normalized color poses, and mixed position and color animation in Three Object JSON. Preserve geometry pose names and resolve them when a mesh omits its target dictionary. Bind native named morph weights directly in scene animation targets.
- 074cfd0: Sequence tweens of the same property within a timeline using the preceding segment's sampled value, including when seeking backwards.
- Updated dependencies [dab3949]
- Updated dependencies [87e6418]
- Updated dependencies [cd06bfb]
- Updated dependencies [d628bfb]
- Updated dependencies [efa334e]
- Updated dependencies [f6f1f5e]
- Updated dependencies [53cd36a]
- Updated dependencies [9ab8d2b]
- Updated dependencies [8977dbc]
- Updated dependencies [1e832da]
- Updated dependencies [599e76b]
- Updated dependencies [e75111f]
- Updated dependencies [f65fdf3]
- Updated dependencies [6a08ac1]
- Updated dependencies [d4ca393]
- Updated dependencies [479d9d7]
- Updated dependencies [b3d89fb]
- Updated dependencies [a69316f]
- Updated dependencies [378df9b]
- Updated dependencies [de116a3]
- Updated dependencies [51c6f52]
- Updated dependencies [40436fb]
- Updated dependencies [c5e1617]
- Updated dependencies [7b0dce9]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [dd116bc]
- Updated dependencies [37d1f40]
- Updated dependencies [3404113]
- Updated dependencies [e74b6aa]
- Updated dependencies [aa86b77]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [a86cb3a]
- Updated dependencies [7a843da]
- Updated dependencies [987525a]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [04a47db]
- Updated dependencies [fad9ac2]
- Updated dependencies [bb4b754]
- Updated dependencies [bc92d43]
- Updated dependencies [0f34a78]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [ccabb2c]
- Updated dependencies [bd37c43]
- Updated dependencies [ac299bb]
- Updated dependencies [8288366]
- Updated dependencies [64ecb31]
- Updated dependencies [acf1203]
- Updated dependencies [6d30c13]
- Updated dependencies [6f0d953]
- Updated dependencies [2e58336]
- Updated dependencies [4caa719]
- Updated dependencies [84492cc]
- Updated dependencies [aa86b77]
- Updated dependencies [3f6e4d3]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [9b68795]
- Updated dependencies [0890d0d]
- Updated dependencies [8f28e96]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [bd578b4]
- Updated dependencies [77ab6a8]
- Updated dependencies [3d653c1]
- Updated dependencies [14fb2da]
- Updated dependencies [99938b6]
- Updated dependencies [3f2c800]
- Updated dependencies [2f7db75]
- Updated dependencies [3d4f60d]
- Updated dependencies [880688c]
- Updated dependencies [eb72dc6]
- Updated dependencies [ffd5e1d]
- Updated dependencies [385daef]
- Updated dependencies [61c27a4]
- Updated dependencies [e70ded2]
- Updated dependencies [94bbccd]
- Updated dependencies [1e91092]
- Updated dependencies [7c990a9]
- Updated dependencies [e4ab01d]
- Updated dependencies [8977dbc]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [9ef0c7f]
- Updated dependencies [1809980]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [6e035e2]
- Updated dependencies [4689a3c]
- Updated dependencies [7b714e9]
- Updated dependencies [9283d64]
- Updated dependencies [dc61c0f]
- Updated dependencies [9f0d232]
- Updated dependencies [5db9356]
- Updated dependencies [1c43e8c]
- Updated dependencies [92f5f68]
- Updated dependencies [009f724]
- Updated dependencies [e618f35]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [55dfb53]
- Updated dependencies [397b378]
  - @fourjs/scene@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/motion@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Patch Changes

- Updated dependencies [3f48b1d]
  - @fourjs/motion@0.1.0

## 0.0.1

### Patch Changes

- Updated dependencies [13748d1]
- Updated dependencies [13748d1]
  - @fourjs/scene@0.0.1
  - @fourjs/motion@0.1.0
