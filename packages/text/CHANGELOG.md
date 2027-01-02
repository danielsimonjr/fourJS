# @fourjs/text

## 1.1.0

### Minor Changes

- ecdc9b9: Export `parseOpenTypeTypefaceData` from `@fourjs/text/opentype` and add 9 native-backed Three.js r187 compatibility add-ons (`TTFLoader`, `GaussianSplat`, `GaussianSplatUtils`, `Projector`, `SVGRenderer`, `VRButton`, `ARButton`, `XRButton`, `Text2D`).

### Patch Changes

- Updated dependencies [3929d7f]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [53e2a9c]
  - @fourjs/geometry@0.6.0
  - @fourjs/math@0.4.0
  - @fourjs/core@0.2.2

## 1.0.2

### Patch Changes

- 5b7d2f5: Speed up repeated-vertex splitting, dense path fills and ear clipping while preserving work limits and output order. Document how to choose a smaller font atlas budget for uploaded fonts.
- Updated dependencies [5b7d2f5]
  - @fourjs/geometry@0.5.2

## 1.0.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/geometry@0.5.1
  - @fourjs/math@0.3.1

## 1.0.0

### Major Changes

- c174b6d: Replace the optional HarfBuzz adapter with TypeScript shaping for horizontal Latin, Greek, Cyrillic and Arabic. Change imports from `@fourjs/text/harfbuzz` or `fourJS/text/harfbuzz` to the corresponding `/native` entry and construct `new NativeShapingEngine()` without fetching WASM. For other scripts or unsupported features, supply a compatible `ShapingEngine` to layout. See the text package migration guide for font and feature limitations.

### Minor Changes

- e434ce0: Add the optional `@fourjs/text/native` and `fourJS/text/native` entry points for Latin, Greek, Cyrillic and Arabic. The TypeScript shaper accepts font bytes directly and supports fallback, bidi layout, positioned paths and glyph geometry.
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

- d07084d: Keep OpenType format 13 character ranges compact when reading fonts and building typefaces. Characters that share a glyph reuse its parsed outline and metrics.
- 9868dad: Skip transparent quads when a custom bitmap glyph or fallback has bits set only outside its declared width. Blank cells keep their normal advance.
- Updated dependencies [89e52d9]
- Updated dependencies [d07084d]
- Updated dependencies [4734b27]
- Updated dependencies [654e54c]
- Updated dependencies [9868dad]
- Updated dependencies [fa21a21]
- Updated dependencies [44b8847]
- Updated dependencies [075fa77]
- Updated dependencies [cd754e0]
- Updated dependencies [5cb4989]
  - @fourjs/geometry@0.5.0
  - @fourjs/core@0.2.1

## 0.3.0

### Minor Changes

- 549a097: Read TrueType and OpenType fonts in TypeScript. `fourJS/text/opentype` no longer depends on opentype.js. Damaged glyphs, endless composites and endless subroutines are refused with `UNTRUSTED_INPUT_REJECTED`. Characters that a font maps to glyph 0 now count as missing, so `fontChain` can supply them. Fallback fonts in `createOpenTypeMsdfAtlas` are scaled by their own units per em. Atlases build about four times as fast, and `createOpenTypeMsdfAtlas` throws a `RangeError` for outlines that need too much work.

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

## 0.2.1

### Patch Changes

- Updated dependencies [925e39c]
  - @fourjs/geometry@0.3.0

## 0.2.0

### Minor Changes

- 3b42c1d: Add vertical alignment and word spacing to text layout. Single-style Text and Label nodes now use layoutPlainText to avoid loading span validation in plain UI bundles.
- 436e739: Encode three-channel (MSDF) glyph distance atlases and sample them through a median-of-three combine, which keeps right-angle corners a mean of the channels would round off, on WebGL 2 and WebGPU.
- 90374cb: Read typeface.json glyphs into native paths and generate flat or extruded text meshes with interior openings.
- 82d6435: Add `createOpenTypeMsdfAtlas`: a bounded TrueType/OpenType-CFF decoder that rasterizes requested glyphs into the multi-channel signed-distance atlas `SdfTextMaterial`'s `"rgb"` path draws, so applications pass font bytes instead of a prepared distance field. Malformed or oversized font bytes are refused with `FourError` `UNTRUSTED_INPUT_REJECTED` (§96); `parseOpenTypeTypeface` now runs the same bounded decode, and `openTypeGlyphOutline` exposes one character's raw outline commands.
- 708f920: Create native paths, flat faces and extruded geometry from shaped TrueType and OpenType glyph outlines.
- 9d390e6: Convert OpenType font bytes into native typefaces for text geometry, including reversed outlines.
- 0caebd6: Encode prepared signed-distance glyph fields and render smooth text edges with scale-aware coverage and source-over compositing on WebGL 2 and WebGPU.
- 4e608c3: Build beveled and path-swept typeface text with fixed curve subdivisions and separate cap and wall materials.
- 2736fd4: Support signed depth, the default fontless extrusion and complete empty attribute streams in textGeometry.

### Patch Changes

- 60fa128: Restore `layoutText` quad placement for OpenType MSDF atlases: when `leftBearing` records negative LSB ink, glyph quads are offset left of the pen on the plain, wrapped, and shaped layout paths (`x0 = pen − leftBearing · scale`).
- 0d431a3: Classify glyph contours before applying fixed display subdivisions, preserving nested outlines at low text resolutions.
- 690d74f: Export the OpenType outline command union from the OpenType entry points. Consumers can inspect glyph commands without loading private parser declarations.
- d737f89: Ordered multi-font shaping fallback: `ShapeQuery.fontIds`, per-glyph `fontId`, cmap-based segmentation in HarfBuzz, and `GlyphAtlas.glyphsByFontId` lookup during shaped layout.
- 594f30a: Automatic mixed-direction paragraph layout for shaped `layoutText`: UAX #9 level resolution, per-run HarfBuzz shaping, and visual-order placement when `direction` is omitted.
- 0511928: Update the 3DM loader for rhino3dm 9.2.0. Pass the matching JavaScript module and WebAssembly file when initializing the codec. Update opentype.js to 2.0.1.
- db3de47: Update Rhino 3DM decoding to rhino3dm 8.35.0, mesh simplification to meshoptimizer 1.3.0, and OpenType outline parsing to opentype.js 2.0.0.
- Updated dependencies [d17c6de]
- Updated dependencies [98c0907]
- Updated dependencies [48cc7aa]
- Updated dependencies [4cd9f30]
- Updated dependencies [f5ee5a3]
- Updated dependencies [be1cb1a]
- Updated dependencies [c4e7f92]
- Updated dependencies [0db4c81]
- Updated dependencies [982aa48]
- Updated dependencies [d628bfb]
- Updated dependencies [f6f1f5e]
- Updated dependencies [57dca7f]
- Updated dependencies [0fe4910]
- Updated dependencies [9ac6c96]
- Updated dependencies [599e76b]
- Updated dependencies [c21cb06]
- Updated dependencies [46c6e82]
- Updated dependencies [f65fdf3]
- Updated dependencies [3ea1897]
- Updated dependencies [0e54ae5]
- Updated dependencies [40a655f]
- Updated dependencies [93fd453]
- Updated dependencies [6a08ac1]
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
- Updated dependencies [6a87a93]
- Updated dependencies [e5be895]
- Updated dependencies [31c8678]
- Updated dependencies [b9f2f21]
- Updated dependencies [3312def]
- Updated dependencies [de116a3]
- Updated dependencies [7edc094]
- Updated dependencies [eb88321]
- Updated dependencies [225d9ff]
- Updated dependencies [c5e1617]
- Updated dependencies [b2d0104]
- Updated dependencies [44f78c6]
- Updated dependencies [dc8ac75]
- Updated dependencies [a3e4e01]
- Updated dependencies [a5eafed]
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
- Updated dependencies [9dcddc3]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [b19b5cc]
- Updated dependencies [4bc5a0f]
- Updated dependencies [5aedc84]
- Updated dependencies [6279152]
- Updated dependencies [8d1a4dd]
- Updated dependencies [822b685]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [bb2e104]
- Updated dependencies [3617869]
- Updated dependencies [4052414]
- Updated dependencies [2a7549d]
- Updated dependencies [3e0b73f]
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
- Updated dependencies [cbca454]
- Updated dependencies [699866a]
- Updated dependencies [f5821b3]
- Updated dependencies [f494ffb]
- Updated dependencies [076f02d]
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
- Updated dependencies [225d9ff]
- Updated dependencies [e883a6c]
- Updated dependencies [8f19a6f]
- Updated dependencies [193a1dc]
- Updated dependencies [0fe3bb8]
- Updated dependencies [9adcc6a]
- Updated dependencies [422716e]
- Updated dependencies [0566056]
- Updated dependencies [aa5b060]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [ff905b1]
- Updated dependencies [0890d0d]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [77ab6a8]
- Updated dependencies [a3ff52e]
- Updated dependencies [3d653c1]
- Updated dependencies [7ea7f88]
- Updated dependencies [d430829]
- Updated dependencies [2f7db75]
- Updated dependencies [eb72dc6]
- Updated dependencies [d06a557]
- Updated dependencies [6e84052]
- Updated dependencies [79f42b3]
- Updated dependencies [385daef]
- Updated dependencies [19a75fc]
- Updated dependencies [61c27a4]
- Updated dependencies [1e91092]
- Updated dependencies [b5b374b]
- Updated dependencies [c3555b2]
- Updated dependencies [7f04afd]
- Updated dependencies [7c990a9]
- Updated dependencies [98ce2db]
- Updated dependencies [e4ab01d]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [8e66cef]
- Updated dependencies [bbeaa87]
- Updated dependencies [36ae4ac]
- Updated dependencies [6e5f54a]
- Updated dependencies [1809980]
- Updated dependencies [7cfdece]
- Updated dependencies [eafa071]
- Updated dependencies [37b60b9]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [95cf363]
- Updated dependencies [68c7746]
- Updated dependencies [6e035e2]
- Updated dependencies [b03d7e9]
- Updated dependencies [9283d64]
- Updated dependencies [caf5644]
- Updated dependencies [422d8f7]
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
- Updated dependencies [6e1e24d]
- Updated dependencies [4046de1]
- Updated dependencies [92f5f68]
- Updated dependencies [af378ce]
- Updated dependencies [0f77992]
- Updated dependencies [009f724]
- Updated dependencies [944e275]
- Updated dependencies [db3de47]
- Updated dependencies [e49b621]
- Updated dependencies [06d339c]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [397b378]
- Updated dependencies [f5b0654]
  - @fourjs/geometry@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Minor Changes

- 3f48b1d: Add waypoint planning and steering, opt-in HarfBuzz text shaping, GPU raster snapshots, CPU skinning integrated with picking/culling/serialization, shader composition and diagnostics, regional/host texture updates and preparation, and WebGL normal/occlusion maps with glTF factors. Preserve default entry-point WASM isolation and explicitly retain unfinished roadmap items.

### Patch Changes

- 5737b7e: Add bounded raw gzip asset loading through an injected streaming decoder. Isolate asynchronous texture residency by GPU allocation and preserve identity shaping for custom character atlases without glyph-ID maps.

  Skip winding tests for points outside ring bounds, preserving exact containment while reducing disjoint-path fill work.

- d9347f2: Restore harfbuzzjs 0.4.13, the supported ABI for the optional shaping adapter.
  The incompatible 1.x dependency update removed the explicit Wasm initialization
  and resource disposal APIs used by fourJS, preventing the adapter from loading.
- Updated dependencies [5737b7e]
- Updated dependencies [3f48b1d]
  - @fourjs/geometry@0.1.0
