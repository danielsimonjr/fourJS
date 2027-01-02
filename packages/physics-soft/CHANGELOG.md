# @fourjs/physics-soft

## 0.3.3

### Patch Changes

- Updated dependencies [3929d7f]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [53e2a9c]
  - @fourjs/geometry@0.6.0
  - @fourjs/scene@0.4.0
  - @fourjs/math@0.4.0
  - @fourjs/motion@0.3.0
  - @fourjs/core@0.2.2

## 0.3.2

### Patch Changes

- Updated dependencies [5b7d2f5]
  - @fourjs/geometry@0.5.2

## 0.3.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/geometry@0.5.1
  - @fourjs/math@0.3.1
  - @fourjs/motion@0.2.3
  - @fourjs/scene@0.3.1

## 0.3.0

### Patch Changes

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

- a24195b: Soft body deserialization reports unexpected constructor failures as UNTRUSTED_INPUT_REJECTED and preserves existing validation messages.
- Updated dependencies [89e52d9]
- Updated dependencies [4699504]
- Updated dependencies [d07084d]
- Updated dependencies [4734b27]
- Updated dependencies [654e54c]
- Updated dependencies [9868dad]
- Updated dependencies [fa21a21]
- Updated dependencies [2b1160e]
- Updated dependencies [44b8847]
- Updated dependencies [075fa77]
- Updated dependencies [1ca3ec0]
- Updated dependencies [cd754e0]
- Updated dependencies [5cb4989]
  - @fourjs/geometry@0.5.0
  - @fourjs/scene@0.3.0
  - @fourjs/motion@0.2.2
  - @fourjs/core@0.2.1

## 0.2.3

### Patch Changes

- Updated dependencies [4fdcda6]
  - @fourjs/geometry@0.4.1

## 0.2.2

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/geometry@0.4.0
  - @fourjs/core@0.2.0
  - @fourjs/motion@0.2.1
  - @fourjs/scene@0.2.1

## 0.2.1

### Patch Changes

- Updated dependencies [925e39c]
  - @fourjs/geometry@0.3.0

## 0.2.0

### Patch Changes

- 49c4c10: Use one numeric checksum encoder for diagnostics and physics. The core package exports CHECKSUM_SEED and appendChecksumFloat. Soft-body checksums reject values that cannot be quantized safely. Valid replay digests stay unchanged.
- a375c09: Reject non-finite coordinates before restoring any body in a soft-body snapshot.
- Updated dependencies [dab3949]
- Updated dependencies [87e6418]
- Updated dependencies [d17c6de]
- Updated dependencies [98c0907]
- Updated dependencies [48cc7aa]
- Updated dependencies [4cd9f30]
- Updated dependencies [f5ee5a3]
- Updated dependencies [be1cb1a]
- Updated dependencies [cd06bfb]
- Updated dependencies [c4e7f92]
- Updated dependencies [0db4c81]
- Updated dependencies [982aa48]
- Updated dependencies [d628bfb]
- Updated dependencies [efa334e]
- Updated dependencies [f6f1f5e]
- Updated dependencies [57dca7f]
- Updated dependencies [53cd36a]
- Updated dependencies [9ab8d2b]
- Updated dependencies [8977dbc]
- Updated dependencies [1e832da]
- Updated dependencies [0fe4910]
- Updated dependencies [9ac6c96]
- Updated dependencies [599e76b]
- Updated dependencies [c21cb06]
- Updated dependencies [e75111f]
- Updated dependencies [46c6e82]
- Updated dependencies [f65fdf3]
- Updated dependencies [3ea1897]
- Updated dependencies [0e54ae5]
- Updated dependencies [40a655f]
- Updated dependencies [93fd453]
- Updated dependencies [6a08ac1]
- Updated dependencies [d4ca393]
- Updated dependencies [496bfd0]
- Updated dependencies [e80d7ec]
- Updated dependencies [4a62f71]
- Updated dependencies [081ccc3]
- Updated dependencies [7d49a00]
- Updated dependencies [b064b13]
- Updated dependencies [479d9d7]
- Updated dependencies [15b0dd6]
- Updated dependencies [82288f7]
- Updated dependencies [98bfd2c]
- Updated dependencies [b3d89fb]
- Updated dependencies [e9f73e8]
- Updated dependencies [bd5e2f1]
- Updated dependencies [a69316f]
- Updated dependencies [378df9b]
- Updated dependencies [6a87a93]
- Updated dependencies [e5be895]
- Updated dependencies [31c8678]
- Updated dependencies [b9f2f21]
- Updated dependencies [3312def]
- Updated dependencies [de116a3]
- Updated dependencies [7edc094]
- Updated dependencies [eb88321]
- Updated dependencies [225d9ff]
- Updated dependencies [51c6f52]
- Updated dependencies [40436fb]
- Updated dependencies [c5e1617]
- Updated dependencies [b2d0104]
- Updated dependencies [44f78c6]
- Updated dependencies [dc8ac75]
- Updated dependencies [a3e4e01]
- Updated dependencies [a5eafed]
- Updated dependencies [7b0dce9]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [5ead50a]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [dd116bc]
- Updated dependencies [9020063]
- Updated dependencies [0d00f0e]
- Updated dependencies [3afeede]
- Updated dependencies [7a8af19]
- Updated dependencies [124694b]
- Updated dependencies [37d1f40]
- Updated dependencies [87f16bb]
- Updated dependencies [ac5acb1]
- Updated dependencies [0298400]
- Updated dependencies [ce45822]
- Updated dependencies [bb557c0]
- Updated dependencies [51f6f95]
- Updated dependencies [af34c3f]
- Updated dependencies [d882f75]
- Updated dependencies [7094a74]
- Updated dependencies [173194e]
- Updated dependencies [2e138e1]
- Updated dependencies [3404113]
- Updated dependencies [fb9c997]
- Updated dependencies [dae7faf]
- Updated dependencies [2645d42]
- Updated dependencies [60ef75d]
- Updated dependencies [bbdc011]
- Updated dependencies [225d9ff]
- Updated dependencies [e74b6aa]
- Updated dependencies [aa86b77]
- Updated dependencies [9dcddc3]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [b19b5cc]
- Updated dependencies [4bc5a0f]
- Updated dependencies [a86cb3a]
- Updated dependencies [7a843da]
- Updated dependencies [5aedc84]
- Updated dependencies [6279152]
- Updated dependencies [987525a]
- Updated dependencies [8d1a4dd]
- Updated dependencies [822b685]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [04a47db]
- Updated dependencies [fad9ac2]
- Updated dependencies [bb4b754]
- Updated dependencies [bb2e104]
- Updated dependencies [3617869]
- Updated dependencies [4052414]
- Updated dependencies [bc92d43]
- Updated dependencies [2a7549d]
- Updated dependencies [3e0b73f]
- Updated dependencies [0f34a78]
- Updated dependencies [39fecb0]
- Updated dependencies [ce7ea9b]
- Updated dependencies [11ff659]
- Updated dependencies [488d6c0]
- Updated dependencies [c983f3a]
- Updated dependencies [225d9ff]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [9b1c69e]
- Updated dependencies [d99e306]
- Updated dependencies [8eb1dd9]
- Updated dependencies [c8f265a]
- Updated dependencies [a7b3d99]
- Updated dependencies [a9010b6]
- Updated dependencies [ee3ed12]
- Updated dependencies [c582e5b]
- Updated dependencies [707f516]
- Updated dependencies [00f51e2]
- Updated dependencies [15942f9]
- Updated dependencies [58f58a1]
- Updated dependencies [e8accc7]
- Updated dependencies [98a7e31]
- Updated dependencies [cf7bf79]
- Updated dependencies [343338d]
- Updated dependencies [67db33d]
- Updated dependencies [ee3ed12]
- Updated dependencies [ccabb2c]
- Updated dependencies [bd37c43]
- Updated dependencies [ac299bb]
- Updated dependencies [cbca454]
- Updated dependencies [699866a]
- Updated dependencies [f5821b3]
- Updated dependencies [f494ffb]
- Updated dependencies [076f02d]
- Updated dependencies [8288366]
- Updated dependencies [64ecb31]
- Updated dependencies [acf1203]
- Updated dependencies [225d9ff]
- Updated dependencies [6f79526]
- Updated dependencies [6d30c13]
- Updated dependencies [e1c9f2f]
- Updated dependencies [a4f1641]
- Updated dependencies [6f0d953]
- Updated dependencies [88068a6]
- Updated dependencies [421c5fb]
- Updated dependencies [1ba42a8]
- Updated dependencies [4bf3175]
- Updated dependencies [2e58336]
- Updated dependencies [225d9ff]
- Updated dependencies [4caa719]
- Updated dependencies [e883a6c]
- Updated dependencies [8f19a6f]
- Updated dependencies [193a1dc]
- Updated dependencies [84492cc]
- Updated dependencies [aa86b77]
- Updated dependencies [0fe3bb8]
- Updated dependencies [9adcc6a]
- Updated dependencies [422716e]
- Updated dependencies [0566056]
- Updated dependencies [aa5b060]
- Updated dependencies [3f6e4d3]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [9b68795]
- Updated dependencies [ff905b1]
- Updated dependencies [0890d0d]
- Updated dependencies [8f28e96]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [bd578b4]
- Updated dependencies [77ab6a8]
- Updated dependencies [a3ff52e]
- Updated dependencies [3d653c1]
- Updated dependencies [7ea7f88]
- Updated dependencies [14fb2da]
- Updated dependencies [99938b6]
- Updated dependencies [d430829]
- Updated dependencies [3f2c800]
- Updated dependencies [2f7db75]
- Updated dependencies [3d4f60d]
- Updated dependencies [880688c]
- Updated dependencies [eb72dc6]
- Updated dependencies [d06a557]
- Updated dependencies [6e84052]
- Updated dependencies [79f42b3]
- Updated dependencies [ffd5e1d]
- Updated dependencies [385daef]
- Updated dependencies [19a75fc]
- Updated dependencies [61c27a4]
- Updated dependencies [e70ded2]
- Updated dependencies [94bbccd]
- Updated dependencies [1e91092]
- Updated dependencies [b5b374b]
- Updated dependencies [c3555b2]
- Updated dependencies [7f04afd]
- Updated dependencies [7c990a9]
- Updated dependencies [98ce2db]
- Updated dependencies [e4ab01d]
- Updated dependencies [8977dbc]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [8e66cef]
- Updated dependencies [bbeaa87]
- Updated dependencies [36ae4ac]
- Updated dependencies [6e5f54a]
- Updated dependencies [9ef0c7f]
- Updated dependencies [1809980]
- Updated dependencies [7cfdece]
- Updated dependencies [eafa071]
- Updated dependencies [37b60b9]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [95cf363]
- Updated dependencies [68c7746]
- Updated dependencies [6e035e2]
- Updated dependencies [4689a3c]
- Updated dependencies [7b714e9]
- Updated dependencies [b03d7e9]
- Updated dependencies [9283d64]
- Updated dependencies [dc61c0f]
- Updated dependencies [caf5644]
- Updated dependencies [422d8f7]
- Updated dependencies [9f0d232]
- Updated dependencies [6eaeed7]
- Updated dependencies [ff773de]
- Updated dependencies [cc5958d]
- Updated dependencies [e354a1c]
- Updated dependencies [5e85706]
- Updated dependencies [2a5278d]
- Updated dependencies [bfff2ca]
- Updated dependencies [4842d2d]
- Updated dependencies [19d358a]
- Updated dependencies [36de2a3]
- Updated dependencies [d3bae78]
- Updated dependencies [edb2047]
- Updated dependencies [4e3155b]
- Updated dependencies [ac0478f]
- Updated dependencies [2c0449a]
- Updated dependencies [18b9109]
- Updated dependencies [fcf828f]
- Updated dependencies [5db9356]
- Updated dependencies [6e1e24d]
- Updated dependencies [4046de1]
- Updated dependencies [1c43e8c]
- Updated dependencies [92f5f68]
- Updated dependencies [af378ce]
- Updated dependencies [0f77992]
- Updated dependencies [009f724]
- Updated dependencies [944e275]
- Updated dependencies [db3de47]
- Updated dependencies [e49b621]
- Updated dependencies [06d339c]
- Updated dependencies [e618f35]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [55dfb53]
- Updated dependencies [397b378]
- Updated dependencies [f5b0654]
  - @fourjs/scene@0.2.0
  - @fourjs/geometry@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/motion@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Patch Changes

- @fourjs/physics@0.1.0

### Patch Changes

- Updated dependencies [13748d1]
- Updated dependencies [13748d1]
  - @fourjs/physics@0.1.0

## Unreleased

- W10.1: RFC 0011 API skeleton: `SoftBody` component, `SoftBodySystem`, `PRIORITY_SOFT_BODY` (610), rope/cloth/pressure descriptors.
- W10.2: CPU position-based-dynamics solver for rope and cloth (distance and bending constraints, substeps x iterations, pin interpolation), `examples/soft-body` and a browser gate. `fixedUpdate` no longer throws `NOT_IMPLEMENTED`.
- W10.3: pressure/volume bodies, one-way raycast coupling to a `PhysicsWorld` (`world`, `particleRadius`), and `createSnapshot` / `restoreSnapshot` / `checksum`.
