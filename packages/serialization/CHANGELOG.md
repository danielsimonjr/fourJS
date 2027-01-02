# @fourjs/serialization

## 0.3.3

### Patch Changes

- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
  - @fourjs/scene@0.4.0
  - @fourjs/math@0.4.0
  - @fourjs/core@0.2.2

## 0.3.2

### Patch Changes

- ab09791: Reject a null point count from a custom scene reader before constructing nodes. The node and point limits remain independent and opt-in so applications can continue to load large drawings.

## 0.3.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/math@0.3.1
  - @fourjs/scene@0.3.1

## 0.3.0

### Minor Changes

- d07084d: `instantiateScene` and `instantiateSceneNodes` accept optional limits on nodes and explicit shape points across a document. The reader checks the limits before constructing the first live node. Existing loads retain their previous behavior.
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

- Updated dependencies [4699504]
- Updated dependencies [075fa77]
- Updated dependencies [1ca3ec0]
- Updated dependencies [cd754e0]
  - @fourjs/scene@0.3.0
  - @fourjs/core@0.2.1

## 0.2.1

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/core@0.2.0
  - @fourjs/scene@0.2.1

## 0.2.0

### Minor Changes

- a39d6a5: Specify the §79 `.four` binary package layout as `FOUR_BINARY_*` constants and `FOUR_BINARY_STATUS`, and generate the format-version row of `docs/COMPATIBILITY.md` from it. Nothing writes or reads a package yet: the `SCEN` payload is exactly `encodeSceneDocument`'s bytes, the header is a fixed 16 little-endian bytes, chunks are 8-byte records with no padding, and `PHYS`/`ANIM`/`REPL` are reserved ids. `FOUR_BINARY_STATUS`'s empty `writes`/`reads` lists are why the generated Writes and Reads cells read `—`; the writer is #1407b and the bounded reader #1407c, and a test fails if the committed table is hand-edited out of sync.
- 2f9b1d8: Read the §79 `.four` binary package: `decodeFourBinaryPackage(bytes)` walks the same layout `encodeFourBinaryPackage` writes under §96's bounded-decoding rules, refusing truncation, hostile length fields, a bad magic, non-zero `flags` and an unsupported version with the JSON reader's own `UNTRUSTED_INPUT_REJECTED` / `SERIALIZATION_VERSION_MISMATCH` codes and never returning a partial scene. The `SCEN` payload decodes through `decodeSceneDocument` untouched; reserved and unknown chunks come back as opaque `{ id, bytes, position }` entries the writer's new optional `preserved` input re-emits verbatim, so write → read → write is byte-identical. `FOUR_BINARY_STATUS.reads` becomes `1`, so the generated format-version row shows Writes `1`, Reads `1`.
- 429c5e8: Write the §79 `.four` binary package: `encodeFourBinaryPackage({ document, manifest?, blobs? })` emits the 16-byte little-endian header, a `SCEN` payload that is exactly `encodeSceneDocument`'s bytes, an optional canonical `MANI`, and one `BLOB` per embedded asset in ascending key order. The writer refuses what the reader must reject — an undeclared or duplicate `BLOB` key, a key past the `u16` prefix (`INVALID_SCENE_GRAPH`), and a package past the §96 byte/chunk ceilings (`UNTRUSTED_INPUT_REJECTED`). `FOUR_BINARY_STATUS.writes` becomes `1`, so the generated format-version row shows Writes `1` and Reads `—`; the bounded reader is #1407c.
- aa86b77: Add inherited group draw ordering to scene traversal, material sections and static batching. The optimizer keeps groups independently editable by default and can combine rigid groups at the same priority with `toBatchedMesh({ groupOrder: "static" })`. Preserve authored and inherited group orders through Three.js ObjectLoader JSON, native scene files and scene copies.
- 364c348: Round-trip LOD nodes, representation references, distance thresholds, hysteresis, and automatic switching in scene documents.
- 9a994f3: Preserve registered scene layer names when saving and loading across processes with different bit assignments. Existing numeric masks and unnamed bits remain readable.
- 3d4f60d: Node.lookAt uses each node's authored up direction. Node copies, native scene documents and Three Object JSON preserve it when aiming again after a reload.
- 4136a83: Preserve independent physics, animation and replay JSON records in scene documents. Static scenes keep their previous encoding.
- dd4a2d5: Set includeParentIds when serializing a scene to record direct parent references by ID. Loading checks each supplied reference against the hierarchy. Default document bytes stay unchanged.
- 94bbccd: Link in-document rig targets by node ID across scene saves and restores. Encode joint body endpoints by ID with `JointBodyReferences` for host-owned physics records.

### Patch Changes

- cddb4e5: Round-trip scene layer masks, clipping, hit-test overrides and manually authored world transforms in native scene documents.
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
- Updated dependencies [479d9d7]
- Updated dependencies [b3d89fb]
- Updated dependencies [a69316f]
- Updated dependencies [378df9b]
- Updated dependencies [de116a3]
- Updated dependencies [51c6f52]
- Updated dependencies [40436fb]
- Updated dependencies [c5e1617]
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
- Updated dependencies [385daef]
- Updated dependencies [61c27a4]
- Updated dependencies [e70ded2]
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
- Updated dependencies [92f5f68]
- Updated dependencies [009f724]
- Updated dependencies [e618f35]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [55dfb53]
- Updated dependencies [397b378]
  - @fourjs/scene@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Minor Changes

- Initial public release, published as part of fourJS 0.1.0.

## 0.0.1

### Patch Changes

- Updated dependencies [13748d1]
  - @fourjs/scene@0.0.1
