# @fourjs/physics-rapier

## 0.3.3

### Patch Changes

- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
  - @fourjs/math@0.4.0
  - @fourjs/physics@0.3.3
  - @fourjs/core@0.2.2

## 0.3.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/math@0.3.1
  - @fourjs/physics@0.3.1

## 0.3.0

### Patch Changes

- 8dbf01c: Security review fixes for content that an application loads.

  - glTF and manifest references such as `\\host/x` or `" https://host/x"` no longer pass as relative. A backslash in a relative glTF URI resolves as `/`.
  - The glTF loader has two new limits: `maximumAccessorBytes` (default 16 × `maximumBytes`) for all accessor reads of one document and `maximumTextureBytes` (default 32 × `maximumDecodedBytes`) for all decoded textures. `Infinity` turns either off.
  - A TIFF's size budget covers all its tiles together. LUT, USDA and XML text is read in linear time. A ZIP entry cannot declare more than deflate can produce.
  - An animation track path cannot name `__proto__`, `constructor` or `prototype`. One `advance` walks at most 10,000 loop wraps of a clip.
  - Rapier, Box2D and PhysJS adapters check a snapshot before they replace the live world, and cap the per-step iteration counts a snapshot may set. A replay may declare at most `MAXIMUM_REPLAY_STEPS` steps. A soft body from a file is limited in particles and solver passes.
  - Renderer `resize` throws a `RangeError` for a non-finite size and clamps the buffer edge to `MAXIMUM_SURFACE_DIMENSION`. Shader programs and pipelines that no live shader graph uses are released. Shader snippet expressions are limited to 256 nesting levels and 1024 operands.

- Updated dependencies [2b1160e]
- Updated dependencies [8dbf01c]
- Updated dependencies [cd754e0]
  - @fourjs/physics@0.3.0
  - @fourjs/core@0.2.1

## 0.2.2

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/core@0.2.0
  - @fourjs/physics@0.2.2

## 0.2.0

### Patch Changes

- f7977b4: Honor custom linear, angular and time thresholds for automatic sleep in Rapier 2D and 3D. Snapshots preserve elapsed rest time. Worlds using the default thresholds retain native island sleeping.
- 736c15f: Convert live mass edits to kilograms and publish derived mass in authored units. Refuse snapshots and replays with incompatible scales before solver mutation. Preserve fractional rest time across Rapier sleep steps and snapshots.
- 8294baa: Include the disposable symbol declarations that Rapier needs when a TypeScript application targets ES2022 with strict library checks. Keep all existing umbrella import paths.
- 9f81508: Draw live constraint anchors and capture linear force commands for debug overlays in 2D and 3D physics worlds.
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
- Updated dependencies [a188596]
- Updated dependencies [ccabb2c]
- Updated dependencies [6d30c13]
- Updated dependencies [6f0d953]
- Updated dependencies [cabb47f]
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
- Updated dependencies [94bbccd]
- Updated dependencies [1e91092]
- Updated dependencies [7c990a9]
- Updated dependencies [e4ab01d]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [736c15f]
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
- Updated dependencies [9f81508]
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0
  - @fourjs/physics@0.2.0

## 0.1.0

### Patch Changes

- @fourjs/physics@0.1.0

### Patch Changes

- Updated dependencies [13748d1]
- Updated dependencies [13748d1]
  - @fourjs/physics@0.1.0
