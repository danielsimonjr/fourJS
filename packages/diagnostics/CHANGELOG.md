# @fourjs/diagnostics

## 0.3.2

### Patch Changes

- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
  - @fourjs/scene@0.4.0
  - @fourjs/math@0.4.0
  - @fourjs/core@0.2.2

## 0.3.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/math@0.3.1
  - @fourjs/scene@0.3.1

## 0.3.0

### Minor Changes

- 8dbf01c: Security review fixes for content that an application loads.

  - glTF and manifest references such as `\\host/x` or `" https://host/x"` no longer pass as relative. A backslash in a relative glTF URI resolves as `/`.
  - The glTF loader has two new limits: `maximumAccessorBytes` (default 16 × `maximumBytes`) for all accessor reads of one document and `maximumTextureBytes` (default 32 × `maximumDecodedBytes`) for all decoded textures. `Infinity` turns either off.
  - A TIFF's size budget covers all its tiles together. LUT, USDA and XML text is read in linear time. A ZIP entry cannot declare more than deflate can produce.
  - An animation track path cannot name `__proto__`, `constructor` or `prototype`. One `advance` walks at most 10,000 loop wraps of a clip.
  - Rapier, Box2D and PhysJS adapters check a snapshot before they replace the live world, and cap the per-step iteration counts a snapshot may set. A replay may declare at most `MAXIMUM_REPLAY_STEPS` steps. A soft body from a file is limited in particles and solver passes.
  - Renderer `resize` throws a `RangeError` for a non-finite size and clamps the buffer edge to `MAXIMUM_SURFACE_DIMENSION`. Shader programs and pipelines that no live shader graph uses are released. Shader snippet expressions are limited to 256 nesting levels and 1024 operands.

### Patch Changes

- 2b1160e: Match debug segments at float32 precision so built-in joint and force colors return their recorded positions.
- 89e52d9: Validate deep structural scene trees without consuming a call frame for every level.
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

- 2df6a97: Report inspector program variant counts and general buffer and texture byte
  totals from an application description. `summarizeBackendMemory` and
  `countProgramVariants` total the resources a caller says it uploaded, and
  `MemoryInspector` accepts an optional third argument that supplies them, adding
  three backend rows and `sample().backend`. Multisample targets include their
  resolve image. Driver residency and physical GPU totals remain out of scope.
- ba0ddad: Reflect shader literal and texture channel types, call shader functions by argument name, and compose input overrides across build scopes. The texture inspector recognizes single-channel block textures. Diagnostic checksums accept text and numeric sequences.
- 95a895c: Add a diagnostics provider capability and opt-in overlays for supplied coverage samples, picking IDs, render passes, batch bounds, atlas regions, layout boxes, pivots and slider limits.
- 9f81508: Draw live constraint anchors and capture linear force commands for debug overlays in 2D and 3D physics worlds.

### Patch Changes

- 49c4c10: Use one numeric checksum encoder for diagnostics and physics. The core package exports CHECKSUM_SEED and appendChecksumFloat. Soft-body checksums reject values that cannot be quantized safely. Valid replay digests stay unchanged.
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
