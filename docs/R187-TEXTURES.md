# Public texture capabilities against Three.js r187

This inventory compares [r187 texture classes](https://github.com/mrdoob/three.js/tree/r187/src/textures) and [TextureUtils](https://github.com/mrdoob/three.js/blob/r187/src/extras/TextureUtils.js) with native fourJS operations. Per-material UV transforms allow two slots referencing the same texture to have different transforms.

| Area                          | Native behavior and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UV transforms and fitting     | `mapTextureUv` applies an affine matrix, wraps the two axes independently, then optionally flips V. `fitTextureUv` covers contain, cover and fill. Mirrored repeat stays continuous at exact odd tile boundaries, matching native sampling. Three's CPU `transformUv` returns zero there for odd integers outside [0,1]. [Wrap tests](../packages/materials/tests/map-texture-uv.test.ts)                                                                                                                                                                                                                              |
| Source dimensions and copying | `Texture.width/height/depth` report extent in texels, layers or faces. A 2D texture has one layer and a cube has six. `copyTextureSource` copies sampling settings and mip lists. `cloneDataTexture` creates an independent native resource with shared or independent CPU texels. Shared byte changes need `markDirty()` on each resident texture that should upload them. [r187 comparison](../packages/render/tests/copy-texture.test.mjs)                                                                                                                                                                          |
| Data, cube and array storage  | `TextureSource.dimension` selects 2D, cube, array, or 3D storage. Array layers keep their count across mips, while volume depth shrinks. `textureChainBytes` and `compressedLevelBytes` report the allocation layout. [Dimension tests](../packages/render/tests/texture-dimensions.test.ts)                                                                                                                                                                                                                                                                                                                           |
| Updates                       | `markDirty(rectangle)` tracks 2D edits across independent renderer revisions. `ArrayTexture.addLayerUpdate` identifies whole uncompressed layers. Compressed arrays patch the selected layer at every authored mip. A full invalidation refreshes the entire chain. [Versioned updates](../packages/render/tests/texture-updates.test.ts) · [Array tests](../packages/render/tests/array-texture.test.ts)                                                                                                                                                                                                              |
| Compressed data               | The renderers negotiate BC, ETC2/EAC and ASTC support. Compressed 2D, cube and array textures accept authored mips, including sub-block extents. The KTX2 block reader can select one face and layer. [Compressed layout tests](../packages/render/tests/texture-compressed.test.ts)                                                                                                                                                                                                                                                                                                                                   |
| Color and depth attachments   | Render targets own their sampleable color attachment. Depth is optionally sampleable. `cloneRenderTarget` creates independent attachments with matching dimensions, formats and sample count. Slice targets support array layers and volume slices. Point shadows use six atlas tiles. WebglDepthCube and WebgpuDepthCube render six independent faces for directional sampling in subsequent native passes. [r187 directional sampling comparison](../tests/browser/fixtures/depth-cube-page.ts) [Target options](../packages/render/src/render-target.ts) · [Slice targets](../packages/render/src/texture-slice.ts) |
| Canvas, video and drawables   | `CanvasTexture` supports raster invalidation and resizing. `ImageBitmapTexture` snapshots a host image. `VideoTexture` follows a video source and `VideoFrameTexture` accepts decoded frames. Their clones retain independent capture buffers and callback ownership. `HTMLTexture` captures a drawable DOM child, and `ExternalTexture` borrows a backend-owned sampling record. [Host tests](../packages/render/tests/host-texture.test.ts) · [Drawable tests](../packages/render/tests/html-texture.test.ts)                                                                                                        |

## Core texture module inventory

The pinned package contains 17 modules under `src/textures`. Each row identifies the storage a caller supplies or owns, the upload or sampling evidence, and the interchange boundary. The framebuffer row describes [the reviewed main revision](https://github.com/danielsimonjr/fourJS/tree/2c57dfec0185ef271c50bf4496302e704f5e9541).

| r187 module            | Native storage and GPU behavior                                                                                                                                                                                                                                                                                          | Serialization and limits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CanvasTexture          | A raster-backed map tracks painted pixels and resizing. [Raster tests](../packages/render/tests/raster.test.ts)                                                                                                                                                                                                          | Applications can retain captured pixels. The live drawing context belongs to the host.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| CompressedArrayTexture | Authored block mips retain the layer count. Selected layers update across mips. [GL uploads](../packages/render-webgl/tests/texture-compressed.test.ts) · [GPU uploads](../packages/render-webgpu/tests/texture-compressed.test.ts)                                                                                      | Preserve the compressed asset and format. The Three embedded image importer accepts pixel tables.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| CompressedCubeTexture  | Six block-compressed faces have explicit mip levels and device-format requirements. [Cube sampling](../tests/browser/fixtures/compressed-cube-page.ts)                                                                                                                                                                   | Rebuild from supported compressed bytes. The ordinary cube image importer expects decoded faces.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| CompressedTexture      | A 2D source owns block-formatted levels. [Native sampling](../tests/browser/fixtures/compressed-texture-page.ts)                                                                                                                                                                                                         | Container decoding and device format negotiation govern portability.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| CubeDepthTexture       | Backend depth-cube resources render six faces and support directional lookup. [Rendered reference comparison](../tests/browser/fixtures/depth-cube-page.ts)                                                                                                                                                              | Depth values are generated by rendering. Recreate the resource and render the faces.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| CubeTexture            | Native cube maps accept six faces or rendered cube-camera output. [Cube camera readback](../tests/browser/fixtures/cube-camera-page.ts)                                                                                                                                                                                  | The Three image-table reader converts six decoded faces into native cube orientation. [Reader](../packages/fourjs/src/three-texture.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Data3DTexture          | `Texture` with dimension `3d` stores a volume. Mip depth shrinks. [Slice comparison](../tests/browser/fixtures/texture-region-copy-page.mjs)                                                                                                                                                                             | `writeThreeTexture` embeds `{ data, width, height, type }` exactly as r187 `serializeImage`, then `depth` and a fourJS-only `dimension: "3d"` so `parseThreeTextureResources` restores a volume. r187 `ObjectLoader` ignores those extra keys and still builds a `DataTexture`. [Image JSON comparison](../packages/fourjs/tests/three-texture-json-image.test.mjs)                                                                                                                                                                                                                                                                                                   |
| DataArrayTexture       | `ArrayTexture` stores fixed-count layers across mips and tracks changed layers. [Layer tests](../packages/render/tests/array-texture.test.ts)                                                                                                                                                                            | Same image-table shape as `Data3DTexture`, with `dimension: "array"`. Six image definitions still denote cube faces. [Image JSON comparison](../packages/fourjs/tests/three-texture-json-image.test.mjs)                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| DataTexture            | 2D textures support explicit pixel formats and regional edits. [Narrow-format readbacks](../tests/browser/fixtures/narrow-texture-page.ts)                                                                                                                                                                               | Three DataTexture JSON imports supported channel layouts, filter settings, wrap modes and centered transforms. [Producer comparisons](../packages/fourjs/tests/three-texture.test.ts)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| DepthTexture           | A sampleable depth attachment is owned by its render target. [Attachment constraints](../packages/render/tests/render-target.test.ts)                                                                                                                                                                                    | Recreate the target and render depth. An image-table record cannot restore live attachment contents.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ExternalTexture        | A host supplies a backend-owned sampling record and keeps ownership. [Backend sampling](../tests/browser/fixtures/external-texture-page.ts)                                                                                                                                                                              | Rebind the host record. The Three reader accepts externally resolved resources by UUID.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| FramebufferTexture     | `RenderTarget` exposes a sampleable color result. Native texture-region helpers compare source-to-destination transfers for explicit textures. [Region copies](../tests/browser/fixtures/texture-region-copy-page.mjs)                                                                                                   | A target clone has independent storage. These transfer tests do not establish default-framebuffer copy semantics.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| HTMLTexture            | A host DOM child supplies drawable content and invalidation. [Browser capture](../tests/browser/fixtures/html-texture-page.ts)                                                                                                                                                                                           | Retain or recreate the DOM element and its state. A captured bitmap contains only one rasterized frame.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Texture                | The public map carries sampler state, color space, format and versioned changes. Material slots own their UV transforms. [UV transforms](../packages/materials/tests/map-texture-uv.test.ts)                                                                                                                             | `writeThreeTexture` writes the complete r187 `Texture.toJSON` record — mapping, channel, repeat/offset/center/rotation, the `wrap` pair, format, `internalFormat`, type, normalized, colorSpace, both filters, anisotropy, flipY, generateMipmaps, mipmapsAutoUpdate, premultiplyAlpha, unpackAlignment, the `image` source UUID with the embedded pixel table, and `userData` when non-empty — and caches a shared texture by UUID. Compared field by field against r187 on every row. [Sampler JSON comparison](../packages/fourjs/tests/three-texture-json-sampler.test.mjs) · [Image JSON comparison](../packages/fourjs/tests/three-texture-json-image.test.mjs) |
| TextureSource          | A structural source describes extent, storage, mip levels and sampler defaults. Native clones can share CPU bytes with independent upload revisions. [Source-copy comparison](../packages/render/tests/copy-texture.test.mjs)                                                                                            | The Three reader indexes shared image UUIDs separately from texture UUIDs. Its host-image and embedded-pixel paths have distinct row-orientation handling. `writeThreeTexture` serialises the source into the document's image table once per shared source, as r187's `TextureSource.toJSON` does.                                                                                                                                                                                                                                                                                                                                                                   |
| VideoFrameTexture      | Explicit frames are captured into owned pixels. The caller can close the decoded frame after capture. [GPU sampling](../tests/browser/fixtures/texture-upload-page.ts)                                                                                                                                                   | A captured image represents one frame. The decoder and future frames stay with the application.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| VideoTexture           | Frame callbacks invalidate the native map. Without callbacks each ready update captures the current pixels, including consecutive frames with an unchanged clock. [r187 update comparison](../packages/render/tests/video-texture-reference.test.mjs) · [GPU sampling](../tests/browser/fixtures/texture-upload-page.ts) | Restore the host video and frame subscription at runtime. Captured pixels do not describe playback state.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Three texture JSON writer

`writeThreeTexture(texture, meta, options)` in `packages/fourjs/src/three-texture.ts`
writes the r187 `Texture.toJSON` record for a native texture. Every row of
[`three-texture-json-sampler.test.mjs`](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)
and
[`three-texture-json-image.test.mjs`](../packages/fourjs/tests/three-texture-json-image.test.mjs)
authors the same state on an r187 texture and on a native one and compares every
field r187 writes, both key by key and as serialized JSON, so a dropped or
reordered key fails:

- the `metadata` header (version 4.7, type `Texture`, generator `Texture.toJSON`);
- `mapping` (default `UVMapping`, or `CubeReflectionMapping` for a cube),
  `channel`, and the `repeat`/`offset`/`center`/`rotation` quadruple, taken from
  the binding's authored parameters so a signed or zero repeat survives;
- `wrap` as the two-element `[wrapS, wrapT]` array — never two separate keys;
- `format`, `internalFormat`, `type` and `normalized`. `internalFormat` is
  written as an explicit `null` because fourJS names no GL internal format, and
  the key stays present: `ObjectLoader` reads a missing key and `null` the same,
  but a field comparison does not;
- `colorSpace` as r187's string — `"srgb"` for fourJS's `"srgb"` or a
  `"color"` role with no authored tag, `"srgb-linear"` for an untagged
  working-space texture (fourJS's resolved `"linear"`; r187's default
  `NoColorSpace` is `""`, which fourJS does not use for native textures unless
  `TextureSource.colorSpaceJson` is `""`, including after reloading r187
  `NoColorSpace`), or `""` for a `"data"` map with no authored tag;
- `minFilter` and `magFilter` across all six and both values respectively;
- `anisotropy`, `flipY`, `generateMipmaps`, `mipmapsAutoUpdate`,
  `premultiplyAlpha` and `unpackAlignment`.

A root call — a `meta` that is `undefined` or a string, matching r187's
`meta === undefined || typeof meta === "string"` — and a document call both
write the header; a document call records the result in `meta.textures` so a
second call for the same texture returns that exact object, as r187 does.

The image half matches r187's `TextureSource.toJSON` as well:
[`three-texture-json-image.test.mjs`](../packages/fourjs/tests/three-texture-json-image.test.mjs)
compares it the same way:

- `name` is `Texture.name`, which reads optional `TextureSource.name` (empty
  when omitted). There is no second name field on the texture object. The
  Three reader restores a non-empty `name` onto the source.
- `image` is the source UUID, written after `name` in r187's key order. fourJS
  sources are anonymous structural objects, so the writer assigns a
  `source-<n>` UUID the first time a source is exported and keeps it for the
  source object's lifetime — the UUID belongs to the source, not to the
  document, exactly as r187's construction-time UUID does.
- a document call serialises the source into `meta.images` — `uuid` plus a
  `url` of the data-texture pixel-table shape (`data` as a plain array,
  `width`, `height`, the typed-array name — r187 `serializeImage`'s four keys
  in that order). Array and 3D tables then add `depth` and a fourJS-only
  `dimension` key. r187 `ObjectLoader.deserializeImage` copies only
  `data`/`width`/`height`/`type`, so the extra keys do not break a reload
  there; they exist so fourJS can restore `"array"` versus `"3d"` instead of
  rejecting `width×height×depth` bytes. Cubes stay six face tables, in
  three's face order and orientation — and writes one record per **shared**
  source: two textures holding the same source object get two texture records
  pointing at one image entry, and a second write never replaces the cached
  record. A root call writes the UUID but no table, as r187 does.
- the embedded pixels are the texture's current CPU texels: R8, RG8 and RGBA8
  byte tables verbatim, and binary16 words for `rgba16float`. The closing row
  reloads one written document through r187's `ObjectLoader` and through
  `parseThreeTextureResources` and asserts the decoded pixels match on both
  sides, including the cube faces' three-to-native orientation conversion.
- `userData` is written from the caller-supplied binding option — fourJS
  textures carry no user data of their own — only when non-empty, as r187's
  `Object.keys(this.userData).length > 0` guard does, and as the record's last
  key. The record holds a copy, so editing the caller's object afterwards
  cannot change what the document carries.

The writer and reader support nearest-filtered 2D integer maps without mips.
The writer emits r187 `RGBAIntegerFormat` (1033). Unsigned `rgba8uint` uses
`UnsignedByteType` and a `Uint8Array` table. Signed `rgba8sint` uses
`ByteType` and an `Int8Array` table with components from −128 through 127.
The [image tests](../packages/fourjs/tests/three-texture-json-image.test.mjs)
reload native records with r187 and r187 records with fourJS.

The reader also accepts signed and unsigned byte tables with
`RedIntegerFormat`, `RGIntegerFormat` and `RGBIntegerFormat`. It fills missing
green and blue channels with zero and sets alpha to integer one. Export
keeps the expanded four-channel layout. The [integer image checks](../packages/fourjs/tests/three-integer-texels.test.mjs)
compare the source and expanded tables through r187 ObjectLoader for both
row orientations. This covers JSON import without requiring the r187
renderer to support these formats on a device.

For linear 2D `rgba32float`, the writer adds `fourJSFormat: "rgba32float"`
after the four standard `Float32Array` image fields. r187 ignores the extra
key. fourJS uses it to restore binary32 precision. To preserve unmarked
r187 2D float images, pass `{ preserveFloat32: true }` to
`parseThreeTextureResources`. The default for unmarked images remains
binary16, including the finite range check. Full precision imports require
finite components exactly representable as binary32. The writer rejects
non-finite values and negative zero because JSON serialization would change
them. The [image tests](../packages/fourjs/tests/three-texture-json-image.test.mjs)
cover unaligned storage, flipped rows, subnormals and values outside the
binary16 range.

### Divergences

r187's bare `Texture` wraps a host image, so its own defaults are `flipY: true`,
`unpackAlignment: 4` and a `LinearMipmapLinearFilter` min filter. Every fourJS
texture is CPU-backed, so the writer emits the `DataTexture` shape the rows
compare (`flipY: false`, `unpackAlignment: 1`) and reports the min filter the
texture actually resolves. A cube keeps `unpackAlignment: 4`, because r187's
`CubeTexture` subclasses the base `Texture` and only overrides `flipY`; a fourJS
cube is always RGBA8 or RGBA16F, whose row bytes are a multiple of four, so the
aligned value describes it exactly.

`premultiplyAlpha` and `mipmapsAutoUpdate` round-trip through `TextureSource`
and the Three reader, and both renderers honour them: WebGL sets
`UNPACK_PREMULTIPLY_ALPHA_WEBGL` and skips `generateMipmap` when auto-update is
false; WebGPU sets copy-external `premultipliedAlpha`, premultiplies RGBA8
`writeTexture` bytes, and skips the mip blit. `normalized` is JSON round-trip
metadata only — fourJS encodes unorm versus integer sampling in
`Texture.format` (`rgba8unorm` versus `rgba8uint` / `rgba8sint`) rather than a
separate unpack flag. An omitted JSON `colorSpace` key still imports as working
space `linear` (exported `srgb-linear`); only an explicit r187 `""` sets
`TextureSource.colorSpaceJson`.

Compressed storage is refused rather than approximated: r187 has no
`format`/`type` constant pair for a BC7, ETC2 or ASTC container, so
`writeThreeTexture` throws instead of writing a record that would reload as
uncompressed RGBA8. Supply the record and its compressed image for those.

The embedded source has its own documented limits, all of them refusals that
name the reason rather than omissions made to pass a test:

- fourJS never emits a data-URL string. r187 serialises a host image
  (`HTMLImageElement`, canvas or bitmap) through `ImageUtils.getDataURL`;
  every fourJS texture is CPU-backed, so the writer always emits the
  data-texture pixel-table shape instead — the shape the Three reader and
  fourJS's own reader restore identically. A `url` a caller resolves
  externally keeps its string form through `ThreeTextureImportOptions`.
- a texture with no CPU-side texels has nothing to embed, and a cube with
  authored `cubeMips` or `radianceMips` (including a GGX-prefiltered
  environment whose chain `Texture.cubeMips` reports) would embed only its base
  faces; both throw and ask for external records.
