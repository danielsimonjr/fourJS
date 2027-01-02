# @fourjs/render-canvas

## Unreleased

### Minor Changes

- Ships the Canvas 2D backend (§62), replacing the reserved stub: `Canvas2dRenderer` implements every required `Renderer` member plus `statistics`, over structural `Canvas2dSurface` / `Canvas2dContextLike` types (no DOM lib). Mesh items are drawn as filled projected polygons, sprites with `drawImage` when an image source resolves, other item kinds are counted in `skippedItems` and skipped with a one-time warning. Per-view clears are confined to the viewport rectangle (§48 flip). Picking and `readPixels` are omitted by design.
- `registerCanvasRenderer(registry?)` / `isCanvas2dSupported()` fill the `canvas2d` rung of `AUTO_RENDERER_ORDER`.
- RFC 0004: a texture sourced from the surface being rendered is refused with `FourError("INVALID_RENDER_GRAPH")`.

## 0.5.0

### Patch Changes

- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [396846b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [53e2a9c]
- Updated dependencies [bfbf982]
  - @fourjs/render@0.5.0
  - @fourjs/math@0.4.0
  - @fourjs/core@0.2.2

## 0.4.2

### Patch Changes

- @fourjs/render@0.4.2

## 0.4.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/math@0.3.1
  - @fourjs/render@0.4.1

## 0.4.0

### Patch Changes

- 8dbf01c: Security review fixes for content that an application loads.

  - glTF and manifest references such as `\\host/x` or `" https://host/x"` no longer pass as relative. A backslash in a relative glTF URI resolves as `/`.
  - The glTF loader has two new limits: `maximumAccessorBytes` (default 16 × `maximumBytes`) for all accessor reads of one document and `maximumTextureBytes` (default 32 × `maximumDecodedBytes`) for all decoded textures. `Infinity` turns either off.
  - A TIFF's size budget covers all its tiles together. LUT, USDA and XML text is read in linear time. A ZIP entry cannot declare more than deflate can produce.
  - An animation track path cannot name `__proto__`, `constructor` or `prototype`. One `advance` walks at most 10,000 loop wraps of a clip.
  - Rapier, Box2D and PhysJS adapters check a snapshot before they replace the live world, and cap the per-step iteration counts a snapshot may set. A replay may declare at most `MAXIMUM_REPLAY_STEPS` steps. A soft body from a file is limited in particles and solver passes.
  - Renderer `resize` throws a `RangeError` for a non-finite size and clamps the buffer edge to `MAXIMUM_SURFACE_DIMENSION`. Shader programs and pipelines that no live shader graph uses are released. Shader snippet expressions are limited to 256 nesting levels and 1024 operands.

- Updated dependencies [dea2ce0]
- Updated dependencies [8dbf01c]
- Updated dependencies [cd754e0]
- Updated dependencies [89e52d9]
  - @fourjs/render@0.4.0
  - @fourjs/core@0.2.1

## 0.3.4

### Patch Changes

- @fourjs/render@0.3.4

## 0.3.3

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [fefa8df]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/render@0.3.3
  - @fourjs/core@0.2.0

## 0.3.1

### Patch Changes

- @fourjs/render@0.3.1

## 0.3.0

### Patch Changes

- Updated dependencies [15a5021]
  - @fourjs/render@0.3.0

## 0.2.0

### Minor Changes

- 6d5be59: Encode browser images and top-down RGBA8 pixel buffers as image data URLs.
- c4774b0: Linearize all channels of packed byte and float images, canvases, bitmaps and loaded images.

### Patch Changes

- fad9ac2: Select level-of-detail subtrees independently for each camera. Nested LOD groups support interpolated world transforms, CPU and GPU picking, and shared shadow maps.
- e8accc7: Draw indexed and non-indexed geometry intervals with public material groups and per-mesh material arrays.
- 51c7e5e: Add indexed point clouds with perspective or fixed sizing, textured vertex colors and alpha-tested ID picking on both native backends.
- 5a28e4b: Add physical-pixel sizing and cylindrical orientation to CameraFacingSprite. NineSliceSprite preserves texel borders across resizes. NormalMappedSprite uses the lit standard pipeline for world-space quads. Canvas 2D now passes drawing dimensions to view-dependent geometry.
- 49c4c10: Share raster viewport resolution between rendering, capture and picking. Adjacent normalized views meet at the same pixel on odd-sized targets, and a failed pick update invalidates earlier results.
- Updated dependencies [9c289c0]
- Updated dependencies [17f99e0]
- Updated dependencies [3be954c]
- Updated dependencies [c476c96]
- Updated dependencies [4e3d290]
- Updated dependencies [aa1c1e2]
- Updated dependencies [bf6fec3]
- Updated dependencies [50b017e]
- Updated dependencies [e4756c6]
- Updated dependencies [3528619]
- Updated dependencies [420afc2]
- Updated dependencies [dab3949]
- Updated dependencies [87e6418]
- Updated dependencies [88b478f]
- Updated dependencies [a6ff13b]
- Updated dependencies [7fae5cc]
- Updated dependencies [b38af71]
- Updated dependencies [2b52207]
- Updated dependencies [f5ee5a3]
- Updated dependencies [065e6f6]
- Updated dependencies [632fdba]
- Updated dependencies [1f02aa4]
- Updated dependencies [faf907d]
- Updated dependencies [d628bfb]
- Updated dependencies [2538455]
- Updated dependencies [f6f1f5e]
- Updated dependencies [8977dbc]
- Updated dependencies [599e76b]
- Updated dependencies [951ab1f]
- Updated dependencies [d09c278]
- Updated dependencies [f65fdf3]
- Updated dependencies [f5e13c8]
- Updated dependencies [09cf246]
- Updated dependencies [074af67]
- Updated dependencies [7d228e3]
- Updated dependencies [6a08ac1]
- Updated dependencies [e9bffd0]
- Updated dependencies [413fe64]
- Updated dependencies [05280d1]
- Updated dependencies [c51a19c]
- Updated dependencies [a9cad28]
- Updated dependencies [4ca684f]
- Updated dependencies [7b714e9]
- Updated dependencies [a54be4e]
- Updated dependencies [479d9d7]
- Updated dependencies [0a0b9cc]
- Updated dependencies [71054f7]
- Updated dependencies [b3d89fb]
- Updated dependencies [4525575]
- Updated dependencies [67dafde]
- Updated dependencies [3e0be1b]
- Updated dependencies [378df9b]
- Updated dependencies [68bf477]
- Updated dependencies [d70e6ef]
- Updated dependencies [de116a3]
- Updated dependencies [e08331d]
- Updated dependencies [b61073a]
- Updated dependencies [2aef0a7]
- Updated dependencies [875870d]
- Updated dependencies [32391b8]
- Updated dependencies [225d9ff]
- Updated dependencies [51c6f52]
- Updated dependencies [6802baf]
- Updated dependencies [c5e1617]
- Updated dependencies [187bce1]
- Updated dependencies [26f3fcd]
- Updated dependencies [44f78c6]
- Updated dependencies [e58eb4d]
- Updated dependencies [4572332]
- Updated dependencies [ef24b1b]
- Updated dependencies [8977dbc]
- Updated dependencies [c4015b0]
- Updated dependencies [f9008d0]
- Updated dependencies [6a06c31]
- Updated dependencies [79b80d1]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [5e68046]
- Updated dependencies [dd116bc]
- Updated dependencies [c9bcb12]
- Updated dependencies [75b286f]
- Updated dependencies [412ca72]
- Updated dependencies [6ab6dcb]
- Updated dependencies [bcdcc35]
- Updated dependencies [f7d774d]
- Updated dependencies [37d1f40]
- Updated dependencies [510b851]
- Updated dependencies [7459e1f]
- Updated dependencies [fa16446]
- Updated dependencies [88d2f6b]
- Updated dependencies [2645d42]
- Updated dependencies [b275866]
- Updated dependencies [9e14d83]
- Updated dependencies [e74b6aa]
- Updated dependencies [58f2367]
- Updated dependencies [aa86b77]
- Updated dependencies [1f8a1ca]
- Updated dependencies [724dc3e]
- Updated dependencies [d159d8d]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [a86cb3a]
- Updated dependencies [e01bf57]
- Updated dependencies [aa86b77]
- Updated dependencies [9ad26b7]
- Updated dependencies [571bf8f]
- Updated dependencies [7a843da]
- Updated dependencies [02afaed]
- Updated dependencies [987525a]
- Updated dependencies [766a6d1]
- Updated dependencies [a9cad28]
- Updated dependencies [ee3ed12]
- Updated dependencies [b5bd0ef]
- Updated dependencies [7d26fb6]
- Updated dependencies [7f1cb98]
- Updated dependencies [822b685]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [663ce89]
- Updated dependencies [557c08d]
- Updated dependencies [fad9ac2]
- Updated dependencies [3060da8]
- Updated dependencies [bb4b754]
- Updated dependencies [732ceef]
- Updated dependencies [8977dbc]
- Updated dependencies [4052414]
- Updated dependencies [8dd05c5]
- Updated dependencies [16ebef8]
- Updated dependencies [61c44da]
- Updated dependencies [8977dbc]
- Updated dependencies [e10ab51]
- Updated dependencies [0c4f4c1]
- Updated dependencies [41891f4]
- Updated dependencies [8a0488a]
- Updated dependencies [b87d30d]
- Updated dependencies [eab9b0f]
- Updated dependencies [60ab093]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [7f512dd]
- Updated dependencies [fd5a55b]
- Updated dependencies [ee3ed12]
- Updated dependencies [5e17d9d]
- Updated dependencies [8d51613]
- Updated dependencies [3ce3afd]
- Updated dependencies [15942f9]
- Updated dependencies [c70b135]
- Updated dependencies [e8accc7]
- Updated dependencies [d69eb39]
- Updated dependencies [fb11afc]
- Updated dependencies [b960a70]
- Updated dependencies [51c7e5e]
- Updated dependencies [fc57d68]
- Updated dependencies [ee3ed12]
- Updated dependencies [42b4657]
- Updated dependencies [f494ffb]
- Updated dependencies [8977dbc]
- Updated dependencies [1d5897c]
- Updated dependencies [4b67899]
- Updated dependencies [22d41bc]
- Updated dependencies [225d9ff]
- Updated dependencies [5ec02a6]
- Updated dependencies [c3b3c1b]
- Updated dependencies [6d30c13]
- Updated dependencies [bbce70e]
- Updated dependencies [60f6997]
- Updated dependencies [a4f1641]
- Updated dependencies [6f0d953]
- Updated dependencies [88068a6]
- Updated dependencies [0382f21]
- Updated dependencies [9601ff2]
- Updated dependencies [962d3db]
- Updated dependencies [cb5f8b3]
- Updated dependencies [225d9ff]
- Updated dependencies [e2e6189]
- Updated dependencies [4bf9118]
- Updated dependencies [ee3ed12]
- Updated dependencies [35716f4]
- Updated dependencies [cae2745]
- Updated dependencies [aa86b77]
- Updated dependencies [9d59d01]
- Updated dependencies [3f6e4d3]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [9b68795]
- Updated dependencies [556a8ac]
- Updated dependencies [0890d0d]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [bd578b4]
- Updated dependencies [77ab6a8]
- Updated dependencies [3d653c1]
- Updated dependencies [7ea7f88]
- Updated dependencies [9bb8d2d]
- Updated dependencies [14fb2da]
- Updated dependencies [99938b6]
- Updated dependencies [c50395f]
- Updated dependencies [169b231]
- Updated dependencies [9ec09ee]
- Updated dependencies [5af729d]
- Updated dependencies [760d6fe]
- Updated dependencies [aa86b77]
- Updated dependencies [2f7db75]
- Updated dependencies [49407c5]
- Updated dependencies [eb72dc6]
- Updated dependencies [162fdef]
- Updated dependencies [193a32f]
- Updated dependencies [d06a557]
- Updated dependencies [24cab5c]
- Updated dependencies [9b42307]
- Updated dependencies [385daef]
- Updated dependencies [bc4d146]
- Updated dependencies [61c27a4]
- Updated dependencies [4bafe52]
- Updated dependencies [8977dbc]
- Updated dependencies [3d4f60d]
- Updated dependencies [841489e]
- Updated dependencies [445f41d]
- Updated dependencies [397efa8]
- Updated dependencies [5e636bc]
- Updated dependencies [2edbb85]
- Updated dependencies [2729700]
- Updated dependencies [32d1d97]
- Updated dependencies [695ebd3]
- Updated dependencies [e0b1aed]
- Updated dependencies [1e91092]
- Updated dependencies [ff13d2e]
- Updated dependencies [227367b]
- Updated dependencies [736d6f8]
- Updated dependencies [eb08d7d]
- Updated dependencies [fdc6fd9]
- Updated dependencies [bba247c]
- Updated dependencies [68668b8]
- Updated dependencies [7b5a70e]
- Updated dependencies [7c990a9]
- Updated dependencies [3d4f60d]
- Updated dependencies [8b5f618]
- Updated dependencies [e4ab01d]
- Updated dependencies [ee3ed12]
- Updated dependencies [0f3ddde]
- Updated dependencies [8977dbc]
- Updated dependencies [8977dbc]
- Updated dependencies [8977dbc]
- Updated dependencies [be526b1]
- Updated dependencies [da6046a]
- Updated dependencies [d331020]
- Updated dependencies [8977dbc]
- Updated dependencies [8977dbc]
- Updated dependencies [43f41c7]
- Updated dependencies [0c2f150]
- Updated dependencies [760aa3f]
- Updated dependencies [6b87df9]
- Updated dependencies [830b0a4]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [bda2ca1]
- Updated dependencies [747ece9]
- Updated dependencies [1809980]
- Updated dependencies [7d28ca4]
- Updated dependencies [ef529cd]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [7f802a3]
- Updated dependencies [ae4b93b]
- Updated dependencies [3af90e7]
- Updated dependencies [19c2f6e]
- Updated dependencies [6e035e2]
- Updated dependencies [4689a3c]
- Updated dependencies [7b714e9]
- Updated dependencies [f277544]
- Updated dependencies [5a28e4b]
- Updated dependencies
- Updated dependencies [8077076]
- Updated dependencies [9283d64]
- Updated dependencies [01f83c0]
- Updated dependencies [44b3317]
- Updated dependencies [9f0d232]
- Updated dependencies [55990c8]
- Updated dependencies [06c7ef3]
- Updated dependencies [4e3155b]
- Updated dependencies [6885b7f]
- Updated dependencies [f71b130]
- Updated dependencies [3ce73d9]
- Updated dependencies [006d454]
- Updated dependencies [f3ed3c1]
- Updated dependencies [92f5f68]
- Updated dependencies [b6daf78]
- Updated dependencies [009f724]
- Updated dependencies [e880317]
- Updated dependencies [ed63bc0]
- Updated dependencies [5126f56]
- Updated dependencies [e618f35]
- Updated dependencies [0f0c456]
- Updated dependencies [49c4c10]
- Updated dependencies [2c1aaf9]
- Updated dependencies [ca3eeda]
- Updated dependencies [d605b10]
- Updated dependencies [45d6799]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [c9cff1a]
- Updated dependencies [2c6b769]
- Updated dependencies [55dfb53]
- Updated dependencies [29383ef]
- Updated dependencies [397b378]
- Updated dependencies [7864afe]
  - @fourjs/render@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Patch Changes

- Updated dependencies [b3ec9d6]
- Updated dependencies [3f48b1d]
  - @fourjs/render@0.1.0

## 0.0.2

### Patch Changes

- @fourjs/render@0.1.0
