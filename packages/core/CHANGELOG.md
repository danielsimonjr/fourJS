# @fourjs/core

## 0.2.2

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.

## 0.2.1

### Patch Changes

- cd754e0: Security review fixes, second part. Several limits are new, so input beyond them now throws.

  - A scene tree may be at most `MAXIMUM_SCENE_DEPTH` (512) levels deep. `Node.add` refuses a deeper attach with `INVALID_SCENE_GRAPH`, and model loaders refuse files deeper than 504 levels before they build nodes.
  - OBJ, MTL, 3DS, LWO, COLLADA and USD loaders refuse resource references that name another origin or an absolute path unless `allowAbsoluteUris: true` is set. `composeUsd` has the same option for layer references.
  - A declared `expectedHash` is compared before the loader is given the bytes. On such a load the response has no `body` stream; read it with `arrayBuffer()`, `text()` or `json()`.
  - Path fills, triangulation, Booleans, offsets and strokes stop at a work budget and throw `GeometryWorkLimitError`. Primitive builders refuse more than `MAXIMUM_PRIMITIVE_VERTICES` vertices. `RegularPolygon` sides and `Star` points are at most `MAXIMUM_SHAPE_COUNT` (4096).
  - A light's shadow map is at most `MAXIMUM_SHADOW_MAP_SIZE` (16384) texels on an edge, the shadow atlas is held to the device's largest texture, and a grid of cascade tiles is held to 8192.
  - Bidi levels are resolved in linear time, and a paragraph no longer takes levels from the one before it. `createOpenTypeMsdfAtlas` accepts `maximumFieldWork`.
  - `loadGraph` loads at most `maximumAssets` (4096) assets. A decode worker is stopped when its load times out or is aborted, and its reply is held to `maximumBytes`.
  - New limits on values read from files: swept character `maxSlides` (64), particle trail length (255), soft body substeps (64) and iterations (256), Three track names (1024 characters), LOD levels are restored with one sort.

## 0.2.0

### Minor Changes

- de116a3: Set or replace a worker pool's creation function after construction and preserve active requests when a factory accidentally returns a worker already owned by the pool.
- aa6a32d: Query registrations of a specific callback with listenerCount(type, listener), including duplicate and one-shot registrations.
- 7f2c952: Expose index expansion for connected lines, loops, triangle strips and fans. The glTF loader uses the shared conversion.
- f7565fd: Import and export scanline OpenEXR HDR images with half or float channels, alpha, signed windows and ZIP compression. Assets and rendering now share the core binary16 conversion functions.
- e9e1a6b: Sample native BC1–BC6H, ETC2 RGB and punch-through alpha, signed and unsigned EAC, and ASTC 6×6 textures. Native KTX2 import preserves their integer, signed and HDR storage and authored mip chains.
- a7907fc: Read degree and radian labels from inspector fields with parseAngle. Results use engine radians.
- 77ab6a8: Route development diagnostics through an optional handler and create a block canvas in a supplied document. Preserve empty hosted URL path segments, small arc sweeps and light shadow filter settings on copies and scene round trips.
- 2f7db75: Dispatch transferable requests to a bounded pool of reusable workers.
- 49c4c10: Use one numeric checksum encoder for diagnostics and physics. The core package exports CHECKSUM_SEED and appendChecksumFloat. Soft-body checksums reject values that cannot be quantized safely. Valid replay digests stay unchanged.
- 6e035e2: Add SplitSimulation to exchange state with a dedicated worker, using shared buffers when available and transferable buffers otherwise.
- 009f724: Sort records and numeric buffers stably by unsigned 32-bit keys, with descending order and reusable scratch storage.

### Patch Changes

- 3d653c1: Add the r187 legacy utility audit: `docs/R187-LEGACY-UTILS.md` maps the core
  `three` route's 16 module-level utility helpers plus the deprecated `Clock` and
  `Source` names to a fourJS export or a documented no-equivalent reason, and
  `packages/core/tests/r187-legacy-utils.test.ts` derives the row set from the
  installed `three@0.187.0` bundle at test time, resolving mapped rows through a
  fourJS export scan and exercising mapped behaviour against r187.

## 0.1.0

### Minor Changes

- Initial public release, published as part of fourJS 0.1.0.
