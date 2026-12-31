# @fourjs/assets

Use `AssetManager` to load models, images and data in [fourJS](../../README.md).
Choose a loader for the format and keep the loader object for as long as you
need the asset. See [the glTF example](../../examples/gltf-model/main.ts) for
a complete scene.

```ts
import { AssetManager, textLoader } from "fourJS/assets";

const assets = new AssetManager();
const url = "./message.txt";
const message = await assets.load(url, textLoader);
try {
  console.log(message);
} finally {
  assets.release(url, textLoader);
}
```

Loads share work when both the URL and the loader object match. Pair each
successful load with one release. The last release disposes disposable assets.
For a dependency graph, see [asset loading](../../docs/Architecture/DATAFLOW.md#asset-loading).
For implementation details, see [asset manager internals](#asset-manager-internals)
and [§76–78 of the specification](../../docs/SPECIFICATION.md).

## What's here

- **§96 untrusted-content limits** — `maximumBytes` (default `DEFAULT_MAXIMUM_BYTES`, 64 MiB) checked against the declared `content-length` _and_ against the body a loader reads, plus `timeoutSeconds` (default `DEFAULT_TIMEOUT_SECONDS`, 30 s) over transport and decode together, through an injectable `TimerLike`. Both finite by default; see [`docs/guides/security-and-untrusted-content.md`](../../docs/guides/security-and-untrusted-content.md).
- **PCD point clouds** — `createPcdLoader()` reads ASCII, interleaved binary, and LZF-compressed field-major records. Pass `{ littleEndian: false }` for big-endian field values. The LZF size prefix stays little-endian. It retains organized grid dimensions, positions, normals, linearized RGB/RGBA, intensity, and signed or unsigned integer labels in file order. Encoded input and total decoded attribute and LZF storage have independent 64 MiB limits by default.
- **Cancellation (§76)** — `load(url, loader, { signal })` takes any `AbortSignalLike` (the DOM's `AbortSignal` fits with no adapter). An aborted load rejects with `ASSET_LOAD_FAILED` / `context.reason === "aborted"` and hands back the reference it took, so it must not be released; a coalesced load survives one waiter's abort and is abandoned only when the last one goes; `release` is not `abort`. Pass `abortController: () => new AbortController()` to extend cancellation to the request itself (`canAbortTransport` reports whether it was), which also cancels a request that outran `timeoutSeconds`.
- **Progress (§76)** — `load(url, loader, { onProgress })` receives `{ loaded, total, url }`. `total` comes from `content-length` or `FetchResponse.contentLength` when the transport exposes one, otherwise `null`. Incremental events fire when `body.getReader` exists.
- **Streaming (§76)** — `assets.stream(url)` yields `Uint8Array` chunks from `body.getReader`, or the whole buffer once. A loader may also implement `loadStream(chunks, url)`.
- **Dependency graphs (§76)** — `registerDependency(parent, child)` plus `loadWithDependencies` (children first) and `loadGraph` (walks registered edges and `{ dependencies: string[] }` on a loader result). Cycles refuse with `context.reason === "dependency-cycle"`.
- **Worker decoding (§76)** — `load(..., { decodeInWorker: true })` posts the body to an injected `workerFactory` (`WorkerLike`); without one, decode stays in-process. Tests inject a fake — no real `Worker` is required. `canDecodeInWorker` reports the capability.
- **Worker reply size** — `maximumWorkerReplyBytes` defaults to `maximumBytes`. For example, `new AssetManager({ workerFactory, maximumBytes: 2 ** 20, maximumWorkerReplyBytes: 4 * 2 ** 20 })` accepts up to 1 MiB fetched and 4 MiB returned by the worker. The manager checks the reply after transfer and before invoking the loader. Configure memory limits inside the worker separately. An oversized reply rejects with `ASSET_LOAD_FAILED` and `context.limitName` names the configured limit (`maximumBytes` when inherited).
- **Hot reload (§76)** — `watch(url, listener)` forwards to an injected `watch: (url, cb) => unsub` (a dev-server file watcher). Without it, `watch` throws `INVALID_APPLICATION_STATE`. There is no built-in websocket protocol. `canWatch` reports the capability.
- **Content hashing (§76)** — `load(url, loader, { hashContent: true })` records a hash readable through `contentHash(url, loader)`; `{ expectedHash }` verifies it and **refuses** a mismatch (`context.reason === "hash-mismatch"`), which is the §96 integrity feature. SHA-256 over `crypto.subtle` by default, overridable through `digest`; `canHashContent` reports whether the runtime has one, and a hash that cannot be computed refuses rather than passes. See `src/content-hash.ts` for the algorithm argument.
- **The §79 manifest** — `manifestLoader` / `parseAssetManifest` (a manifest is untrusted content too), `loadFromManifest(assets, manifest, key, loader)` resolving logical key → URL → verified bytes, and `manifestUrl` for the matching `release`.
- **Loaders** — `textLoader`, `jsonLoader`, `binaryLoader`, `createImageLoader` (over an injectable `ImageDecodeLike`), and `createTextureLoader`; `AssetLoader` is the contract a custom loader implements.
- **KMZ models** — `createKmzLoader()` reads the first KML placemark model, or the first DAE if the archive has no manifest. `readResource(uri)` resolves packaged textures relative to the model and supports KML resource aliases.
- **COLLADA geometry libraries** — `createColladaMeshLoader()` reads triangles, lines, triangle fans, triangle and line strips, and simple polygons and polygon lists in authored coordinates from DAE files. Both COLLADA loaders accept decoded XML with `parse(xml)`. The KMZ loader accepts encoded archives with `parse(buffer)` and retains its own bytes for model-relative resources. Draws retain their geometry ID, material symbol and separate float attribute streams, including numbered texture-coordinate and color sets. Use `createColladaSceneLoader()` to select the active visual scene, resolve shared node instances, and read local transforms and per-instance material symbols. Coordinates retain the document’s up axis and units, exposed as `upAxis` and `metersPerUnit`. Camera and light instances share library definitions. Cameras expose both projection axes and clip planes. Lights preserve RGB intensity, attenuation coefficients and spot falloff. Scene nodes expose morph controllers. `sampleColladaMorph(controller, draw, weights)` applies normalized or relative position targets using original vertex indices, including targets without faces. Animation clips expose target paths and timed scalar, vector or matrix channels. `sampleColladaTrack(track, time)` evaluates STEP, LINEAR and BEZIER keys in document seconds. Common-profile materials expose shading channels, authored image URIs, sampler settings and per-instance UV bindings. COLLADA scene nodes expose skin controller instances in `node.skins`, including material bindings and skeleton root IDs. Call `sampleColladaSkin(scene, instance, draw)` to obtain posed XYZ positions in draw corner order and document world coordinates. The sampler reads current node matrices, normalizes all authored influences and applies the bind shape to unweighted vertices. Skins targeting a morph controller use its posed positions first. Pass a fourth argument to override its morph weights. COLLADA scenes expose authored kinematic axes in `kinematics.joints` and the active scene's visual transform targets in `kinematics.bindings`. Joint definitions retain their normalized axis and movement limits. Parameter references resolve through articulated systems and kinematic model instances.
- **VTK surface geometry** — `createVtkLoader()` reads classic ASCII and big-endian binary POLYDATA, plus single-piece XML PolyData with inline ASCII, binary, or appended base64 arrays. For asynchronous `parse(data)` and `load`, compressed VTP uses the host deflate `DecompressionStream`. The synchronous `parseSync(data)` method accepts an ArrayBuffer or a Uint8Array view, uses the built-in zlib decoder for up to 65,536 blocks and charges temporary block output to the decoded budget. Polygon fans and alternating triangle strips produce native triangles. The loader preserves point normals, UVs and legacy RGB/RGBA colors, and expands cell attributes across triangle corners. Encoded and decoded limits default to 64 MiB.
- **PLY geometry** — `createPlyLoader()` reads ASCII and both binary byte orders. Call its `parse(bytes)` method to process an in-memory byte array with the same configuration. Canonical attribute names take precedence when a file also declares aliases. Polygon faces produce triangle geometry and vertex-only files produce point clouds. It preserves normals, texture coordinates and linear RGBA vertex or face colors. Face-local texture coordinates expand triangle corners. Configure `maximumBytes` and `maximumDecodedBytes` to bound encoded input and typed-array storage.
- **Radiance environments** — `createRgbeLoader()` decodes RGBE scanlines into bottom-row-first linear RGBA and retains header exposure and gamma as metadata. Use `parse(buffer)` for in-memory files and `sampleType: "half"` for packed binary16 samples. The default is float32. Half storage uses eight bytes per pixel plus any RLE scratch and saturates finite radiance at 65,504. `exportRgbe(image)` writes native linear RGBA floats back to a Radiance HDR file, preserving row orientation and metadata. Negative or oversized radiance raises a range error. Alpha is discarded. `equirectangularToCube(image, { faceSize })` bilinearly samples a full-sphere panorama into six packed float faces in +X, -X, +Y, -Y, +Z, -Z order. The longitude seam wraps and the poles clamp. The input and output byte limits default to 64 MiB.
- **`ImageAsset` / `TextureAsset`** — disposal wrappers (§83) around a decoded image and around decoded RGBA8 texels. `TextureAsset` is shaped as `@fourjs/render`'s `TextureSource` **structurally** (no dependency edge; `tests/integration/texture-manifest.test.ts` keeps the two spellings honest), carries §60a/§77 `colorSpace`/`filter`/`wrap`, and flips the codec's top-first rows so row 0 is `v = 0` (§7a).
- **§96 decompression limits** — `createTextureLoader` bounds decoded output (`maximumDecodedBytes`, default 64 MiB = 4096²) _and_ expansion ratio (`maximumExpansionRatio`, default 1000×), post-decode by default and pre-decode when an optional `probe` reads the header.

Use `createXyzLoader()` to read ASCII XYZ or XYZRGB point clouds with the asset manager. For text already in memory, call `parseXyz(text, maximumDecodedBytes?)` to build the same attributes synchronously. Pass the result to `new BufferGeometry(cloud)` and use a vertex-color unlit material for colored clouds. The loader converts 0–255 sRGB into linear RGBA, and fills missing colors with white in mixed files.

## Asset manager internals

Start in [asset-manager.ts](src/asset-manager.ts) for public methods, cache keys, waiter cancellation and reference ownership. A named record or a failed graph traversal can release only the cache entries it acquired. Clearing the cache and loading the same URL again creates a separate entry.

[asset-dependencies.ts](src/asset-dependencies.ts) walks registered children before each parent and declared children afterward. Shared descendants count once per traversal. A failed traversal releases its references in reverse order and discards any newly discovered edges. A successful `loadGraph` result holds one reference for every URL in `loaded`. Release each URL with its corresponding loader.

[asset-transport.ts](src/asset-transport.ts) checks response metadata, applies deadlines and composes byte limits, progress and hashing. [bounded-body.ts](src/bounded-body.ts) counts bytes across reads and handles reader cleanup. A raw stream's deadline includes time spent waiting for chunks and pauses between pulls. Finish the stream or return its iterator when done. To cancel a stalled read immediately, abort its signal or call `assets.abort()`.

## Named URL records (§76)

Pass a loader registry to the manager. URL handlers take precedence over lowercase file extensions. The manager resolves every URL before fetching and releases successful acquisitions if another entry fails.

```ts
import {
  AssetLoaderRegistry,
  AssetManager,
  jsonLoader,
  textLoader,
} from "@fourjs/assets";

const loaders = new AssetLoaderRegistry()
  .register("txt", textLoader)
  .register("json", jsonLoader);
const assets = new AssetManager({ loaders });
const files = await assets.load({
  caption: "/title.txt",
  settings: "/settings.json",
});
try {
  // Validate the unknown values before applying them.
  if (typeof files.caption === "string") console.log(files.caption);
} finally {
  assets.releaseRecord(files);
  assets.dispose();
}
```

For §77 texture dimensions, mipmaps, sampling, compression, video, targets and residency, see the [texture evidence](../../docs/conformance/76-assets.md#77-texture-system).

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/assets`; publishes as `@danielsimonjr/fourjs-assets`.

## PLY attributes

Use `createPlyLoader({ vertexProperties: ["temperature"] })` to retain authored scalar vertex data. The returned `asset.properties.temperature` follows the same vertex order as positions, including duplicated vertices at face UV seams. To pack components into a vector, pass `vertexProperties: { velocity: ["vx", "vy", "vz"] }`. The result includes `properties.velocity` in vertex-major order and `propertySizes.velocity`. Matching component types retain their scalar width. Mixed component types use float64 to preserve their values. Requested streams count toward the decoded byte limit.

Each requested PLY property retains its declared integer or floating-point type. Unsigned 32-bit labels and double-precision measurements retain their original values.

Use `propertyNames` to map vendor field names to their PLY equivalents before decoding. For example, `{ Xpos: "x", diffuseRed: "red", corners: "vertex_indices" }` maps coordinate, color and face-list fields. Custom property requests use the mapped names.

## MaterialX

`createMaterialXLoader()` reads named MaterialX surface materials linked to
`standard_surface` definitions. Authored scalar and color values may be literal
inputs or references to top-level constant nodes.
Named graph outputs may use interface inputs, constant colors and component-wise
add, subtract, multiply, divide, power, minimum and maximum operations. Scalar
operands broadcast across color components. Constant graphs also evaluate vector magnitude, normalization, distance, dot and cross products. The `mix` node blends scalars, vectors or colors with either a shared weight or one weight per component.

Use `combine2`, `combine3` and `combine4` to pack components, and `extract` to read a vector element or a column of a serialized `matrix33` or `matrix44`. The matching `separate2`, `separate3` and `separate4` nodes expose named scalar outputs such as `outg` or `outy`. A connection without an output selector uses the first separated component.

MaterialX image nodes retain the resolved image URL, declared color space and
primary or secondary texture coordinates. A constant factor can tint an image
inside a named node graph. `surface.expressions` retains sampled arithmetic,
vector operations and channel routing as a typed graph. Shared inputs reference
the same image descriptor.

## HDR JPEG XL

Import `createJxlLoader` from `@fourjs/assets/jxl`. The returned first-frame
asset can be passed directly to `new Texture(asset)`. Its `rgba16float` pixels
use linear sRGB, straight alpha, and bottom-row-first storage with linear filtering.

The default decoder uses native JPEG XL with linear float16 Canvas2D and
unlimited HDR headroom where supported. Otherwise it loads the portable JPEG XL
decoder on demand, converts source primaries to linear Rec.709, and packs binary16
components. PQ and HLG use 203 cd/m² as extended-sRGB reference white. Select `decoder: "native"` or `"portable"` to require one path.
The portable decoder accepts enumerated color encodings and supported RGB/gray
ICC profiles. Unsupported profiles produce a decode error.

The loader checks the encoded byte count and the codestream dimensions before
decoding. `maximumBytes` and `maximumDecodedBytes` each default to 64 MiB;
`maximumExpansionRatio` defaults to 1,000 output bytes per encoded byte. The
decoded limit counts eight output bytes per texel. Browser and JavaScript
decoder intermediates can use more memory. Requesting a hard
`maximumWorkingBytes` fails at loader creation.

### Portable JPEG XL limits and comparison

The TypeScript decoder handles Modular and VarDCT frames. It reads up to 256
frames to find the first displayed image. A plane has at most 16,777,216
samples and neither dimension may exceed 1,048,576. The decoder checks the
canvas and each frame against 33,554,432 samples before reading frame
sections. This counts three color planes plus every extra channel at the
rendered resolution, including subsampled channels. Modular streams support
up to 4,096 channels. ICC data is limited to 16 MiB and 4,096 tags. Matrix
and curve profiles and recognized full-range RGB cICP encodings are supported.

Per frame the decoder allows 262,144 patch blending records, 67,108,864
patch sample operations, 16,384 splines, 65,536 control points, 262,144
interpolated spline samples, 67,108,864 visited spline pixels and 8,388,608
noise pixels. Raising output limits leaves these internal limits in place.

The migration compared 84 inputs against the previous hdrify 2.2.0 loader
with identical bottom-up RGBA16F output across 1,473,484 components. These
included the four local HDR fixtures, the two libjxl ramps, a 512×256 RGB
gradient and the JPEG XL samples in hdrify's assets/jxl, color and features
directories. The comparison allowed a higher expansion ratio for synthetic
images. Tests retain 21 output digests and independent libjxl ramp values.
The lossless ramp must be exact in 8-bit sRGB. The lossy ramp allows one
code value per channel after linear half-float conversion.

On one shared Linux host, Node 24.22.3 ran five warmups and 30 alternating
timed loads per implementation with a fresh response prepared before each
call. Median times changed from 113.1 to 122.2 ms for the VarDCT gradient
and 64.7 to 66.0 ms for the 300×150 lossless multigroup image. Bun 1.4.2
`build --minify --target browser` on `packages/assets/src/jxl.ts` followed
by `gzip -nc` produced 46,004 bytes, down from 48,335. These are local
measurements. The browser tests cover the native-first and portable paths.

## 3MF build packages

`createThreeMfLoader()` resolves the package’s internal start relationship and reads indexed meshes, build items, nested component transforms, named base materials, per-corner color groups, and embedded PNG/JPEG texture files with their UV groups, U/V tile styles and filter declarations. Geometry coordinates and transform translations are in metres. The loader preserves model axes, the declared unit, mesh sharing, and contiguous material ranges. The texture records retain encoded bytes for a caller’s chosen texture decoder.

Supply a `ThreeMfExtension` through the loader's `extensions` option or register one with `addExtension`. For each mesh in a declaring model part, handlers receive the namespace prefix, source XML, local object ID, part path and decoded geometry in metres. They can edit typed streams or return a replacement geometry. Registration order determines the order of application, and repeated build instances share the transformed geometry. `parse(bytes)` accepts an in-memory archive under the same limits as `load`.

Stored and deflated ZIP and ZIP64 parts use per-entry length and CRC checks. Encoded files default to 64 MiB and the cumulative model and geometry working budget defaults to 256 MiB. Beam lattices retain tapered struts, butt or spherical joint caps, minimum-length thresholds, explicit joint balls, and the largest sphere at each shared endpoint. The optional clipping mode is reported and the lattice renders unclipped. Cross-model production components use declared package relationships. Implicit-function definitions are available in `implicitFunctions`, with part-local IDs, ordered operations, typed ports, references, constants and display names. The printable mesh supplies display geometry. Required volumetric solid definitions are refused. Optional extension namespaces are listed in `ignoredExtensions`. A referenced material property group must be supported to render the surface.

## Bounded PNG decoding (§96)

`createBoundedPngDecoder({ wasmBinary, maximumWorkingBytes })` creates a PNG to
RGBA8 decoder with a Wasm heap ceiling set before initialization. Supply trusted
`codec/pkg/squoosh_png_bg.wasm` bytes from `@jsquash/png@3.1.1`; no runtime codec
fetch or singleton glue is used. Pass the returned function directly to
`createTextureLoader` or `createGltfLoader` with `maximumWorkingBytes` to require
that enforced cap. Ordinary native image callbacks fail that strict requirement.

Default PNG limits: 128 MiB linear heap, 64 MiB output, 1000× expansion. Native
heap limits do not include encoded input retained by the caller, host output
copies, row flipping, or total process memory. PNG CRC/framing and real allocator
failures are tested; APNG and other formats are refused. See the
[security guide](../../docs/guides/security-and-untrusted-content.md#image-decoder-heap-limits)
for complete accounting, trusted-code setup, native callback behavior, and CSP.

The bounded PNG, JPEG, WebP, AVIF and Basis adapters reject a failed decode
and discard its Wasm instance. The next call that passes header and budget
checks creates a fresh instance from the same compiled module, with the same
heap ceiling. The adapter never retries the failed input. Calls run synchronously
after setup. Each successful result owns its pixel or block data. The ceiling
applies per instance and does not guarantee when discarded heaps are collected.

## KTX2 and Basis Universal (R-30c, §96)

Call `registerExtendedTextureFormats()` from `@fourjs/render` before querying capabilities for advanced block formats. Constructing the KTX2 block loader also registers the extended set. BC7, ETC2 RGBA and ASTC 4×4 are available by default.

Use `createKtx2BlockLoader({layer, face, supportedFormats})` for precompressed BC1 RGBA, BC2/3 RGBA, signed and unsigned BC4/5 and BC6H, BC7, ETC2 RGB/RGB-A1/RGBA, EAC R/RG or ASTC files with any of the 14 standard 2D block footprints (4×4 through 12×12). Pass the returned asset to `new Texture(asset)` and its `uvTransform` to the material’s corresponding texture slot. The loader keeps each native mip intact and accounts for leftward or top-down file orientation in UV coordinates. The optional format list can come directly from a renderer’s capabilities.

Pass `renderer.capabilities.compressedTextureFormats` to the loader’s `supportedFormats` after initialization. WebGL2 reports the enabled BPTC, RGTC, S3TC, ETC and ASTC extensions. S3TC formats require both the linear and sRGB extensions. WebGPU requests the corresponding adapter features and reports the formats enabled on its device. Basis selects a supported 4×4 block format for aligned images and falls back to RGBA8 otherwise.

`createKtx2ImageLoader({level, layer, face})` selects a raw Vulkan-format image and returns bottom-row-first R, RG or RGBA texels, retaining complete volume slices. Byte, binary16 and float32 sources retain their storage type. BC1 RGB/RGBA, BC2 and BC3 sources expand to RGBA8 on the CPU, including partial edge blocks. BC1 RGB preserves opaque black where BC1 RGBA specifies transparent black. RGBA16_UNORM and packed RGB9E5 or R11G11B10 HDR expand to Float32Array. The loader supports uncompressed, zlib and Zstandard levels. Supply `decompressZstd` when the host lacks native Zstandard streams. The returned `info` includes the original data format descriptor.

`parseKtx2(buffer, { maximumWorkingBytes })` is a bounds-checked KTX2 parser
(header, levels, DFD, supercompression, key/value). `createBoundedBasisTranscoder`
runs an application-pinned raw-ABI Basis transcoder and returns a texture source
in `bc7-rgba-unorm`, `etc2-rgba8unorm` or `astc-4x4-unorm` (per the caller's
`supportedFormats`) with a mip chain in `levels`, or `rgba8unorm` data as the
fallback. ABI and limits: `docs/guides/security-and-untrusted-content.md`.

glTF primitives with `COLOR_0` multiply their base colour by RGB or RGBA vertex colours. Materials with `alphaMode: "MASK"` use the authored `alphaCutoff`, defaulting to 0.5.

## Standalone Draco geometry

Register `createDracoLoader(module, { maximumBytes, maximumDecodedBytes })` with an initialized Google Draco decoder module to read a `.drc` file. Pass the result to `new BufferGeometry(asset)`. The loader discovers positions, normals, texture coordinates and RGB/RGBA colors by Draco attribute type. It preserves mesh faces and point-cloud topology, and converts standalone sRGB colors to linear RGB. The byte limits cover the encoded file and native geometry arrays. Configure the decoder's own memory ceiling separately when accepting untrusted files.

## Draco mesh compression (glTF `KHR_draco_mesh_compression`)

`createBoundedDracoDecoder({ wasmBinary, maximumWorkingBytes?,
maximumDecodedBytes? })` runs an application-pinned raw-ABI Draco decoder
(`memory`, `malloc`, `free`, `decode(ptr, len, infoPtr) -> outPtr`) and returns
the primitive streams the glTF loader already builds (positions, normals, uvs,
colors, joints, weights, indices). Pass it as `createGltfLoader({ dracoDecoder })`;
without it a required extension is refused and an optional one uses the
uncompressed accessors. Counts, sizes and budgets are verified and any ABI
failure poisons the instance. ABI: `docs/guides/security-and-untrusted-content.md`.

For Google Draco JavaScript bindings, pass the result of
`createDracoPrimitiveDecoder(module, options)` as the glTF decoder. The bindings
must support `GetAttributeByUniqueId`. Standalone DRC files use
`createDracoLoader(module, options)` and discover attributes by semantic. The
application supplies both the bindings and the codec. To cap Wasm memory, pass
`limitWasmMemory(bytes, 128 * 1024 * 1024)` to the module factory as
`wasmBinary`. Use only trusted decoder binaries.

The glTF loader passes the normalized accessor names to a Draco decoder as
an optional third argument. The Google adapter checks the Draco attribute's
own normalization flag to avoid scaling its float output twice. This preserves
raw integer UVs from `KHR_mesh_quantization`. When called directly with just
the bitstream and attribute IDs, it assumes core glTF normalization for
integer colors, weights and texture coordinates.

## MagicaVoxel models and scenes

`createVoxLoader()` reads version 150/200 VOX chunks. It meshes exposed voxel
faces into same-color rectangles, preserves the custom or default palette and
converts sRGB face colors to linear RGBA. Each centered model uses voxel units
in the native Y-up convention. Transform, group and shape nodes retain names,
signed-permutation rotations, translations, layer visibility and shared model
references. Pass `{ frame: n }` to sample transform and shape animation at a
nonnegative integer frame. Legacy multi-model files retain every model.

`maximumBytes` bounds the file and `maximumDecodedBytes` bounds modeled working
storage, including voxel grids, face records and mesh streams. Palette index
remapping (IMAP) is unsupported. Material definitions, cameras and editor
metadata are skipped. Surface colors and opacity come from the palette.

For volume rendering, `createVoxVolumeLoader()` decodes directly to a dense R8
occupancy source for each model. Pass `asset.models[i]` to `new Texture(...)`
from `@fourjs/render`. Voxels preserve the file's X-fastest, Z-up ordering.
Occupied cells are 255 regardless of palette color or opacity. Empty cells are
zero. Each grid costs one decoded byte per voxel, including its interior.

## Photometric profiles

`createIesLoader()` reads LM-63 photometric profiles into a linear, peak-normalized float image. X spans the polar angle from 0° to 180°. Azimuth wraps along Y, with one row for rotationally symmetric lamps. The result includes the measured peak in candela and any embedded tilt table.

## OpenEXR images

`createExrLoader()` imports a version 2, single-part scanline or tiled image with
uncompressed, RLE (one-line run-length encoding), ZIPS (one-line zlib), ZIP (sixteen-line zlib), PIZ (32-line wavelet and Huffman), PXR24, B44, B44A, DWAA, or DWAB storage. B44 and B44A use lossy 4×4 tiles for HALF channels. PXR24 keeps HALF and UINT samples lossless and reduces FLOAT precision.
DWAA uses 32-row scanline blocks and DWAB uses 256-row blocks. Both also support tiled input. The decoder reconstructs lossy DCT channel groups and reads lossless alpha and auxiliary channels according to each block’s channel rules. Legacy DWA blocks use the original suffix conventions.
It retains signed data and display windows and defaults to bottom-row-first float32 RGBA. Pass `sampleType: "half"` for packed binary16 words and `outputFormat: "r"`, `"rg"` or `"rgba"` to select the channels per pixel. Use `parse(buffer)` to decode a file in memory. Ordinary images allocate the selected layout directly. Deep images composite in float32, and luminance/chroma reconstructs all four channels. Read `image.channels` for the resulting stride. Half and float input channels may be mixed.
Missing RGB components default to zero, and missing alpha defaults to one.
A Y channel supplies grayscale when the selected layer has no RGB channels. When both RY and BY are present, the loader reconstructs RGB from luminance and color differences using the header’s primary chromaticities and white point, defaulting to Rec. 709 weights. Scanline sample grids expand by nearest-sample replication.
Pass `{ layer: "beauty" }` to select names such as `beauty.R`. Other
channels are skipped. Stored alpha and channel values,
including negatives, HDR, NaN and infinity, pass through without compositing
or color-primary conversion.

`await exportExr(image, { sampleType: "float", compression: "zip" })` returns
an ArrayBuffer. Source texels may be Float32Array values or Uint16Array binary16 bit patterns. Half output preserves the original binary16 bits, including NaN payloads. The defaults are half and ZIP. Half export rejects finite
values outside ±65504. The input file and decoded storage have independent
`maximumBytes` and `maximumDecodedBytes` limits. Export bounds its worst-case
uncompressed container with `maximumBytes` and temporary storage with
`maximumWorkingBytes`. ZIP requires the host's zlib compression streams.
Tiled input may use a single level or a mip pyramid with either rounding mode. The loader returns the full-resolution level. Ripmaps are unsupported.

## Meshopt-compressed glTF buffer views

Pass `MeshoptDecoder` from `meshoptimizer/decoder` as `createGltfLoader({ meshoptDecoder: MeshoptDecoder })` to read `KHR_meshopt_compression` and `EXT_meshopt_compression`. Decoded bytes flow through the usual geometry, skin, animation and image accessors. The loader uses available fallback data for optional compression when the decoder is omitted or unsupported. `maximumDecodedBytes` caps the sum of decoded views in a document and defaults to `maximumBytes` for meshopt.

## Instanced glTF meshes

The glTF loader decodes `EXT_mesh_gpu_instancing` node transforms, instance colors and application-defined attributes. Integer rotation accessors use their normalized values.

## Quantized glTF meshes

`createGltfLoader()` recognizes `KHR_mesh_quantization` and expands the supported integer position, normal, tangent and UV encodings to native float streams. Node transforms, inverse bind matrices and texture transforms carry authored dequantization. Signed position, normal and tangent morph offsets are applied to the base geometry.

## glTF Gaussian splats

Pass `{ gaussianSplats: decodeGltfGaussianSplats }` to `createGltfLoader` for `KHR_gaussian_splatting` ellipse primitives. Each decoded primitive exposes local covariance, RGBA, the authored Rec.709 display encoding and unquantized RGB spherical harmonics through degree three. `instantiateGltf` builds a native `GaussianSplatMesh`; call its `updateSplats(camera, width, height, depthRange)` before drawing each camera view. An optional extension falls back to ordinary points when the decoder is omitted.

## glTF height maps

The glTF loader supports `EXT_materials_bump`, including signed bump factors and transformed texture coordinates. An authored tangent-space normal texture takes precedence when the material specifies both.

## glTF WebP and AVIF images

Pass `decodeWebp` or `decodeAvif` to `createGltfLoader` to enable
`EXT_texture_webp` or `EXT_texture_avif`. The existing bounded decoder factories
supply these callbacks. Each source uses its format-specific header probe and
the ordinary texture limits, row flip, sampler and material color-space rules.
Without a decoder, an optional extension uses the core image when present. A
required extension needs its decoder. If multiple supported formats are offered,
the loader prefers a usable Basis source, then WebP, AVIF and the core source.

## glTF `KHR_texture_basisu` and morph-weight clips

`createGltfLoader({ basisTranscoder, supportedFormats? })` routes a texture
whose `extensions.KHR_texture_basisu.source` names a KTX2 image through the
bounded Basis transcoder into a compressed `TextureSource` (`format` +
`levels`, sampler filter/wrap folded in; `GltfAsset.textures` is
`TextureAsset | GltfCompressedTexture`). Without a transcoder the plain
`textures[i].source` fallback is used, else the slot is dropped and recorded in
the material's `ignoredTextures`; `extensionsRequired` without a transcoder is
refused. A KTX2 is routed only when its `KTXorientation` is `ru` (rows
bottom-up, matching the loader's flipped UVs; toktx
`--lower_left_maps_to_s0t0`); `rd` or a missing key falls back to `source` or
is recorded in `ignoredTextures`, unless `basisOrientation: "trust"` is set by
an application that pre-flipped its rows. Transcodes are capped per call by
`maximumDecodedBytes` and per document by `maximumWorkingBytes`. `weights`
animation channels parse (SCALAR output, N values per key)
and bind at `morphWeights.<node>.<k>`. `CUBICSPLINE` transform and morph channels
use explicit per-key incoming and outgoing derivatives; rotations normalize after
interpolation. A mesh supports up to four morph targets. Sparse accessors overlay ordered index
and value records on zero-filled or strided dense bases. The per-document
`maximumSparseBytes` limit defaults to 64 MiB and bounds expanded typed arrays
across all sparse reads, including repeated references and RGB-to-RGBA conversion.
Every use of an accessor decodes its own typed array, so `maximumAccessorBytes`
(16 times `maximumBytes` by default) bounds the total across one document, and
`maximumTextureBytes` (32 times `maximumDecodedBytes` by default) bounds the decoded
pixels of all its image textures. Pass `Infinity` to lift either limit.

glTF morph targets support `POSITION`, `NORMAL`, and `TANGENT` deltas. Tangent targets use VEC3 accessors and require a VEC4 base tangent. The importer keeps the base handedness for every pose.

## Bounded WebP and AVIF decoding (§96)

`createBoundedWebpDecoder` and `createBoundedAvifDecoder` take the same options
as the JPEG one (`wasmBinary`, `maximumWorkingBytes`, `maximumDecodedBytes`,
`maximumExpansionRatio`) and return the same strict `TexelDecodeLike`: heap cap
pinned before init, complete header preflight (`probeWebp` VP8/VP8L/VP8X;
`probeAvif` requires an `avif`/`avis` `ftyp` brand and reads the largest `ispe`),
finite output/expansion limits, and fresh bounded instances after codec traps.
No runtime dependency and no version pin: the application supplies the wasm bytes.
The codec lineage is libwebp / libavif (the codecs behind `@jsquash/webp` and
`@jsquash/avif`), but those packages ship Emscripten that cannot be bounded host-side, so the bytes must be a build of the same
codec to the glue-free raw ABI (no imports; exports `memory`, `malloc(len)`,
`free(ptr,len)`, `decode(ptr,len,infoPtr) -> outPtr`, writing u32 LE width and
height at `infoPtr` and RGBA8 at `outPtr`). Tests use a hand-assembled stand-in.

The glTF loader converts uncompressed line loops, line strips, triangle strips and triangle fans into native indexed line or triangle lists. The expanded indices share a document-wide byte bound equal to `maximumBytes`. Vertex, skin and morph streams retain their original indexing.

When the sampled slots of a glTF material share one coordinate set, the loader selects that primitive's corresponding `TEXCOORD_n` stream, including overrides from `KHR_texture_transform`. Different primitives may select different sets.

A primitive can sample two distinct glTF UV sets across its material slots. The loader orders the used sets by index, converts them to bottom-origin `uvs` and `uvs1`, and records the slots that select the secondary stream. Both uncompressed and Draco attributes use this mapping.

`createTgaTextureLoader()` loads direct-color, grayscale and palette-indexed TGA textures, including RLE packets. It converts the file's horizontal and vertical origins to the native texture orientation and accepts the texture loader's decoded-size and expansion limits. The decoded image compares texel for texel with the r187 add-on `TGALoader` on direct colour in all four stored origins, greyscale, palette and RLE files (including cross-row packets); the loader guide records the six r187 decode behaviours it does not copy. [r187 comparison](tests/tga-r187.test.mjs)

Use `createBvhLoader()` to load text BVH motion capture. The returned
`BvhAsset` retains the source hierarchy, local joint offsets, ordered motion
channels and frame interval in seconds. `instantiateBvh(asset)` from `fourJS`
returns a root bone, skeleton and animation clip. Add the root to your scene
and call `new AnimationMixer(skeleton).play(clip)` to animate the hierarchy.

Use `createMddLoader()` to load LightWave MDD vertex animation, or call `parseMdd(buffer)` for bytes already in memory. Use `copyFrame(index)` to obtain editable absolute XYZ coordinates for one morph target. Call
`cache.sample(timeInSeconds, positions)` with a reusable XYZ buffer matching the
original mesh's vertex order, then assign the result to `geometry.positions`.
Sampling interpolates between the file's timestamps and holds the endpoints.
The parsed cache compares with the r187 add-on `MDDLoader` on clip duration
(the last frame time), morph-target and point counts, stored frames and every
point sampled through r187's own `AnimationMixer` (uniform and non-uniform
frame times). [r187 comparison](tests/mdd-r187.test.mjs)

An omitted glTF accessor buffer view initializes a native stream to zero. These streams share the aggregate decoded byte budget with sparse accessors. Optional Draco primitives still require usable uncompressed data when no decoder is supplied.

The glTF loader recognizes optional and required `KHR_materials_unlit`. Imported unlit materials combine the linear base-color factor, the base-color texture and vertex RGBA. They retain the selected UV set and texture transform. Opaque draws ignore base alpha, masked draws apply the cutoff, and blended draws use the native material blending path.

`createImageLutLoader({ decode })` reads a color-grading image containing a
horizontal or vertical strip of square slices and returns a native RGBA8 3D
texture source. The decoder supplies top-row-first texels. Use
`flipSliceRows: true` for images with the green axis reversed.

For decoded inputs, use `parseImageLut(pixels, width, height)`, `parseCubeLut(text)`, or `parse3dlLut(text)`.

Load a 3D `.cube` color grade with `createCubeLutLoader()`. Use
`sampleCubeLut(lut, rgb)` for float output, including values outside 0–1.
`cubeLutTextureSource(lut)` creates a normalized RGBA8 volume. For GPU sampling,
normalize each channel over its input domain, clamp it to [0, 1], then sample
at `(normalized * (size - 1) + 0.5) / size` to align with texel centers.

`create3dlLutLoader()` reads uniformly spaced Autodesk 3DL tables into the
same representation. Both formats work with the float sampler and 3D texture
conversion.

### Unstructured grids

`createVtkLoader()` accepts legacy `UNSTRUCTURED_GRID` (.vtk) and single-piece
XML `UnstructuredGrid` (.vtu). The primary native primitive is also available
as `asset.primitives[0]`. Iterate `asset.primitives` to draw all triangle,
line and point streams in a mixed grid. Indexed streams share point data.
Cell colors and normals follow the owning cell onto its exposed faces.

Supported cells are empty, vertex, polyvertex, line, polyline, triangle,
triangle strip, polygon, pixel, quad, tetrahedron, voxel, hexahedron, wedge,
pyramid and pentagonal/hexagonal prism. Shared volume faces are removed by
point ID. Simple concave polygon cells are triangulated up to 512 vertices.
Parallel/multiple pieces, polyhedra with explicit face streams and higher-order
cells are unsupported. Legacy 4.2 and 5.1 connectivity can be ASCII or binary.
VTU arrays can be ASCII, inline binary, or appended base64/raw, with optional
zlib block compression. Encoded and decoded byte limits apply.

### VRML97 indexed scenes

`createVrmlLoader()` reads UTF-8 VRML 2.0 `.wrl` scenes containing Group, Transform, Shape, IndexedFaceSet and IndexedLineSet. Scene instances retain DEF names and share geometry and appearance resources across USE references. Independent color, normal and texture indices, face winding, concave polygons and generated crease-angle normals are supported. Appearance colors are linear RGB and ImageTexture URLs are retained in authored order. The encoded and decoded byte limits both default to 64 MiB.

PointSet retains per-point colors. ElevationGrid lays out row-major heights along authored X and Z dimensions, with generated or explicit UVs and per-cell or per-vertex colors and normals. Box, Sphere, Cone and Cylinder retain their dimensions and component flags for shared native tessellation.

The loader accepts decoded scenes through `createVrmlLoader().parse(text)`. It imports Anchor and Collision hierarchies, inline perspective and orthographic cameras, document WorldInfo, and solid or graduated sky and ground backgrounds. Pass the output aspect ratio as the third argument to `instantiateVrml` when importing an authored camera. Its default is 1. The native loader preserves all three authored position coordinates, including the camera’s Z coordinate.

On a rectangular ElevationGrid the native loader places sample `x + z * xDimension` at `(x * xSpacing, height, z * zSpacing)`, following VRML97. The r187 loader transposes the X/Z sample indices. Native cone and cylinder component flags also allow cap-only geometry.

### LightWave object meshes

`createLwoLoader()` reads LWO2 and LWO3 IFF geometry, including point and line polygons, triangle fans, named polygon surfaces and a primary UV map with discontinuous seams. `instantiateLwo(asset)` from `fourJS` creates native layer groups, preserves rotation and scale pivots, and computes triangle normals. Subdivision surfaces load as control meshes. LWO2 constant diffuse colour is supported. LWO3 shader graphs, texture images, morph maps and legacy LWOB files are outside the mesh importer’s scope.

### LDraw models and parts

`createLdrawLoader({ colors, readPart })` reads LDR, DAT and multipart MPD files. Supply LDConfig text through `colors` for the full library palette. Embedded parts resolve first. For external libraries, return text or bytes from `readPart(path)`, or return `undefined` to try the next candidate. Encoded and decoded budgets apply to the full expansion.

`instantiateLdraw(asset)` from `fourJS` builds a native scene in LDraw units. Rendering selects type-5 edges for each viewport automatically. Call `instance.updateConditionalLines(camera)` to inspect visibility in the source mesh indices. Call `instance.dispose()` to release the instance and its per-view geometry. Surface smoothing operates within individual part records. Glitter, speckle and texture-map decorations have no native surface effect.

The r187 packed TIE Interceptor example expands into 925 instances. A comparison against Three.js matched world-space vertices for all 10,410 triangles, 5,032 ordinary segments and 3,128 conditional segments. [Reference model](https://github.com/mrdoob/three.js/blob/r187/examples/models/ldraw/officialLibrary/models/6965-1-TIEIntercep_4h4MXk5.mpd_Packed.mpd)

### Additive Manufacturing File Format

Register `createAmfLoader()` to read AMF XML or ZIP/ZIP64 archives containing one
`.amf` document. Positions are converted to metres, and each named object retains
its indexed volumes, optional vertex normals and material assignments. Colors
may be bound to materials, objects, volumes, vertices or triangles. Undefined
material IDs retain the object tint or the original AMF loader's default blue.
The loader bounds input with `maximumBytes` and cumulative decoded storage with
`maximumDecodedBytes`. Constellations, textures, composite materials and curved
edges are unsupported. AMF names may combine escaped XML text and literal CDATA sections.

## TIFF images

`createTiffTextureLoader()` reads the first image of classic TIFF files. It supports tiled and stripped storage, separate planes, grayscale, RGB, palette and CMYK pixels, associated alpha, and 1–16-bit unsigned integer samples. Raw, PackBits, LZW and Deflate blocks are supported, including horizontal prediction and image orientation.

`createTiffTextureLoader().parse(encoded)` accepts an in-memory ArrayBuffer and applies the same resource limits and texture options as a response load. Four-bit ThunderScan grayscale files support run, absolute and delta codes, including odd-width rows. The supplied JPEG decoder also accepts baseline TIFF 6.0 JPEG images with a complete interchange stream, self-contained JPEG strips, shared frame headers or separately stored component tables. YCbCr images honor TIFF luminance coefficients and per-channel black and white references.

IEEE float32 grayscale, RGB and alpha samples may be stored in strips or tiles, in either file byte order, with optional floating-point prediction. Normalized values are clipped and converted to RGBA8. RGB output uses the caller's requested `colorSpace` (linear by default). Alpha stays linear, and associated samples are unpremultiplied at float precision.

Bilevel TIFFs can also use CCITT RLE, Group 3 (1D or mixed 2D), or Group 4 compression. The decoder supports either TIFF bit fill order.

For TIFF compression 7, pass a JPEG-to-RGBA8 decoder as `decodeJpeg`. The loader joins any shared JPEG tables and verifies the JPEG block dimensions before calling the decoder. Grayscale and YCbCr JPEG blocks are supported.

## DDS textures

`createDdsTextureLoader({ face, level })` loads a selected surface as a native RGBA8 texture. It supports ETC1 RGB, DXT1, DXT3, DXT5, 24-bit RGB/BGR and 32-bit RGBA/BGRA DDS files, including complete cubemaps. Face order is +X, −X, +Y, −Y, +Z, −Z. Both selectors default to zero. The loader checks the complete mip and face layout before decoding the selected surface.

## KTX 1.1 textures

`createKtx1TextureLoader({ face, level })` decodes 2D and cubemap surfaces stored as RGB/BGR, RGBA/BGRA or BC1/2/3 or ETC1 blocks. It reads both byte orders and normalizes explicit `KTXOrientation` metadata. Without orientation metadata it preserves the stored row order. Select the sampling color space with the native texture loader's `colorSpace` option.

Load an attached 3D NRRD scalar volume with `createNrrdLoader()`. The loader also accepts an in-memory ArrayBuffer through `parse`. Access original NRRD field values such as axis labels and units through `header`, and case-sensitive application key/value pairs through `metadata`. Enable `segmentation` at construction or call `setSegmentation(true)` for subsequent loads. `sliceNrrdDisplay(volume, plane, index)` uses file-axis order for segmentation labels and anatomical orientation for intensity volumes. Omit the window argument to `renderNrrdSlice` to use the full volume’s finite intensity range. Raw, hexadecimal, text and gzip payloads retain their signed, unsigned or floating-point scalar type. `sliceNrrd(volume, axis, index)` copies a 2D plane in file-axis order. Use `sliceNrrdAnatomical(volume, plane, index, maximumBytes?)` for cardinal RAS intensity views of oblique scans. Each pixel retains its nearest voxel value, with zero outside the acquired field. Segmentation display views keep their authored file-axis placement. `renderNrrdSlice(volume, axis, index, window, threshold)` maps scalar values to grayscale RGBA pixels. Use `nrrdSlicePlane(volume, axis, index)` to place those pixels in physical space using the first pixel center and the column and row step vectors. `nrrdWorldPoint(volume, x, y, z)` maps voxel coordinates into the file's physical space using the recorded origin and direction vectors.

Use `createTdsLoader()` to decode static 3D Studio meshes. Each mesh supplies indexed triangles, optional UVs and a material name for each contiguous index range. Positions use file-space coordinates. Apply the file's `masterScale` once. The local frame and smoothing masks are available separately. Material records include diffuse, specular, opacity and bump texture names with their UV transforms. The loader's `parse(buffer)` reads in-memory 3DS bytes under the same limits as a fetched file. Both single-byte and floating-point wire widths are recognized.

Use `createGcodeLoader()` to display linear G0/G1 toolpaths. An advancing extruder deposits material on either linear command. Both `travel` and `extrusion` feed directly into `BufferGeometry` as independent Z-up line segments in millimetres. Draw a single deposition layer with the vertex ranges in `layers.travelStart` and `layers.extrusionStart`. The parser handles coordinate resets, relative extrusion, inch units, and modal linear moves. Linearize G2/G3 arcs before import.

Use `createMd2Loader()` to load a Quake II MD2 model with named frames and skin references. Pass the asset directly to `BufferGeometry` for its first pose. To animate any pair of frames, call `asset.sample(first, second, weight, geometry.positions, geometry.normals)` and then `geometry.markDirty()`. Sampling decodes packed keyframes on demand and preserves UV seams.

`exportKtx2({ width, height, data })` stores a native bottom-row-first RGBA image as uncompressed KTX2. It also accepts one or two channels, 3D textures with `depth`, top-row-first images, binary16 bit patterns, and linear float32 samples.

`createSplatLoader()` reads standard fixed-width Gaussian splat files. Each record yields a center, six independent entries of its rotated 3D covariance, and four color/opacity bytes.

Load PVRTC1-compressed PVR textures with `createPvrLoader()`. Each entry in `faces` contains its mip levels from largest to smallest. The entries retain their compressed bytes for upload on devices that support PVRTC.

`createSpzLoader()` loads gzip-compressed SPZ versions 1–3. Version 4 uses the host’s Zstandard DecompressionStream when available. Supply `decompressZstd(encoded, expectedBytes)` on hosts that need an external decoder. The result retains the source harmonic degree and packed RGB coefficients alongside Gaussian centers, colors, and covariances.

`createGaussianSplatPlyLoader()` reads GraphDeco 3DGS vertex properties from ASCII, little-endian and big-endian PLY. It returns the same center, covariance and RGBA streams as the binary splat loader. Its `sphericalHarmonicsDegree` ranges from 0 to 3. The `sphericalHarmonics` Float32 array stores each splat's coefficients in increasing basis order, beginning with DC, with adjacent RGB channels. Coefficients retain their signed floating-point values.

Binary USD `int64` and `uint64` attributes retain values outside JavaScript's safe integer range as `bigint`, including compressed arrays and time samples. Safe integer values retain their `number` representation.

`createUsdLoader()` reads USDA 1.0 text or a USDZ package with a text root
layer. It exposes nested prims, absolute paths, attributes, relationships and
metadata. Packaged resources can be read by name through `asset.readFile()`.

`createKsplatLoader()` reads version 0.1 GaussianSplats3D KSPLAT files at compression levels 0–2, including section capacity, full and partial spatial buckets, and spherical harmonics through degree three. It returns Gaussian positions, covariances and RGBA bytes. The `harmonics` array holds interleaved RGB coefficient bytes for each splat through `harmonicDegree`. Lower-degree sections receive neutral coefficients for missing bands. The encoded and decoded byte limits apply across the entire file.

The USD loader also accepts binary PXR-USDC layers with compressed structural tables, standalone or as the root of a USDZ package. It decodes prim hierarchy, typed attributes, relationships, connections, dictionaries, transforms and time samples into the same layer model. Binary variant sets retain separate overlays for each choice until composition selects a branch. Binary opinions preserve explicit, added, prepended, appended, deleted and ordered list items. Crate versions before 0.4, multi-chunk (multi-gigabyte) compression, array edits, splines and relocates are outside the current binary reader. Unsupported value codecs report a parse error.

`composeUsd(asset, options)` resolves sublayers, internal and external
references, payloads and inherited prims before scene assembly. Subordinate
layers may be USDA or USDC. Packaged references stay inside the archive.
Standalone layers can provide a `readExternalLayer` resolver. A standalone layer loaded from a URL may name other layers only by references relative to itself: a reference that carries a scheme, is protocol-relative or is root-relative is refused, and a resolved reference never leaves the layer's origin. Pass `allowAbsoluteUris: true` to `composeUsd` for a trusted layout, as `createGltfLoader({ allowAbsoluteUris: true })` does for glTF. Composed prims may nest at most 256 levels deep. Relationship targets and metadata lists preserve explicit, add, prepend, append, delete and reorder operations.

USD prims expose authored variant sets separately. Composition applies the
authored selections, and `variantSelections` can override a set by prim path. Layer time offsets, scales and different time code rates compose into the stage timeline.

`createPdbLoader()` reads fixed-column PDB atom coordinates and CONECT bonds. Call `createPdbLoader().parse(text)` for a PDB string already in memory. The encoded limit counts UTF-8 bytes, including non-ASCII remarks. Its `atoms` and `bonds` streams can each construct a native BufferGeometry. Atom serials and element names retain file order. Use `model` to select a numbered MODEL from a multi-model structure.

Atom colors use the [Jmol element palette](https://jmol.sourceforge.net/jscolors/) in linear RGB, with opaque alpha.

### Ultra HDR JPEG

`createUltraHdrLoader({ decodeJpeg, displayBoost })` reconstructs SDR-base and HDR-base gain-map JPEGs as bottom-row-first, linear sRGB `rgba16float` texels. Use `sampleType: "float"` to retain four float32 radiance samples per pixel. Pass either result directly to `new Texture(source)`. On WebGPU, exact base-level shader texel loads work on every adapter. Ordinary material sampling of RGBA32F requires the optional `float32-filterable` feature. Both modes accept an in-memory JPEG with `parse(buffer)` and clamp output to 0–65,504. Bright highlights retain their radiance above one. The default uses the full authored HDR headroom. Set `displayBoost` to the ratio of peak display luminance to diffuse white to adapt the reconstruction.

The loader reads ISO 21496-1 binary and Adobe XMP gain metadata, single- and three-channel gains, and MPF image offsets. The gain map uses bilinear sampling at base-image pixel centers. RGB matrix ICC primaries are converted to native linear sRGB, applying gain in the indicated color space. Supply a JPEG decoder that returns unrotated RGBA8 samples without applying an ICC conversion, such as `await createBoundedJpegDecoder({ wasmBinary })`. An untagged base uses sRGB transfer. Tagged full-range RGB CICP supports linear, sRGB, PQ and HLG. PQ uses 203-nit diffuse white and HLG uses a 1000-nit reference display. For an HDR base, full headroom preserves the base. Lower headroom progressively applies the inverse gain in the authored working primaries. The loader supports RGB matrix ICC profiles.

`maximumBytes` limits the encoded file. `maximumDecodedBytes` limits the combined two decoded JPEGs and output texture before invoking the decoder. Both default to 64 MiB.

### Rhino 3DM

`createRhinoLoader()` decodes 3DM archives in TypeScript, without a codec or a
WebAssembly file. It reads the archive layouts of Rhino 2 to Rhino 8. Rhino 1
files are refused. Tests compare archives in the layouts of Rhino 2, 4, 5 and 8,
and SubD surfaces in those of Rhino 5 to 8, with results recorded from rhino3dm
9.2.0.

Native triangle meshes retain their indices, normals and UVs. Point clouds retain positions, normals and linearized vertex colors. The loader uses stored display meshes for Brep faces and extrusions. For SubD surfaces, pass `{ subdivisionLevel: 0 }` to display the authored control cage, or a positive level to apply Catmull-Clark refinement. The default is three steps. The loader checks the potential display triangles, including split normals at creases, against the remaining decoded-byte budget before it refines a surface. Single points use the object's Rhino display color. Model units, axes, names, layer visibility and hierarchy are preserved. Objects without supported display geometry appear in `asset.skipped` by UUID. Lines, polylines, arcs, NURBS and composite curves retain model-space line segments. Placed block references retain their column-major affine transform and point to ordered children in `asset.definitions`. Point, directional, spot and rectangular world lights retain their color, intensity, model coordinates and emitter settings. Use `parse(buffer)` for an in-memory archive. Material texture conversion and CAD surface tessellation remain open.

`maximumBytes` limits the input archive. `maximumDecodedBytes` bounds the numeric attribute storage of the asset, including color conversion. A compressed buffer that does not fit the remaining budget is refused before it is expanded. Damaged archives are refused with `UNTRUSTED_INPUT_REJECTED`.

For SubD faces with 32–1,024 edges and distinct vertices, the refiner checks
each coordinate axis independently. It reuses the face total only when all
three axes can represent every partial sum exactly. Otherwise it keeps
the original addition order for bit-for-bit compatibility with openNURBS.

For ordered sums on faces with 256–1,024 edges, the refiner caches coordinates
and prefix sums for up to two faces at a time. The cache holds up to 96 KiB
of typed arrays and 2,048 vertex offsets. Repeated endpoints and evicted
faces use the original traversal. Summing the remaining terms for every edge
can take quadratic time in the number of edges on one face. This ordered
calculation is limited to 1,024 edges per face. Larger faces keep the
existing rule of subtracting the two endpoints from the face total.

The [closed pyramid fixture](tests/rhino-subd-hostile.test.ts) exercises both wide faces and sectors at a high-valence apex. Both runs below passed the sector checks with the default 64 MiB decoded budget. Input sizes cover the SubD class data. Output sizes count positions, normals and indices.

| Base edges | Subdivision level | Input bytes | Display triangles | Output bytes |
| ---------: | ----------------: | ----------: | ----------------: | -----------: |
|      1,024 |                 3 |     262,397 |           131,072 |    3,146,232 |
|     16,384 |                 1 |   4,194,557 |           131,072 |    3,145,944 |

At level three the larger cage would require a preflight allowance of 176,160,768 bytes for potential split triangles. Lower `subdivisionLevel` or increase `maximumDecodedBytes` for such a cage. The separate sector walk limit is fixed and counts topology traversal steps.

The decoder follows the [openNURBS toolkit](https://www.rhino3d.com/features/developer/opennurbs/), and its SubD refinement is ported from it. openNURBS is copyright 1993–2026 Robert McNeel & Associates, which permits free use, modification and redistribution and provides it "as is" without warranty. openNURBS and Rhinoceros are registered trademarks of Robert McNeel & Associates.

## Wavefront material libraries

Load an MTL file with `createMtlLoader()` and look up each OBJ draw range’s `material` in the returned map. Materials retain authored RGB values, shininess, opacity, optical density and illumination model. Set `normalizeRGB` for libraries that write ambient, diffuse and specular colors as 0–255 values. `ignoreZeroRGBs` treats black entries in those channels as unspecified, and `invertTrProperty` reads Tr as opacity. These options also apply to external libraries loaded by `createNativeObjLoader`. Texture bindings preserve filenames relative to the MTL file, UV offsets and scales, clamp mode, bump strength and sample range. Each binding also carries the colour space r187 `MTLLoader` assigns it: `"srgb"` for the diffuse and emissive maps and `"linear"` for every other slot. [r187 comparison](tests/mtl-r187.test.mjs)

## Autodesk FBX meshes and transforms

Use `createFbxLoader()` to read object-space mesh definitions from ASCII or binary FBX 7.x.
Each mesh carries its FBX identifier, name, control-point positions and triangulated
indices. Binary meshes support 32-bit and 64-bit record offsets and raw or zlib-compressed arrays. Use `instantiateFbx(asset)` from `fourJS` to create model groups and mesh instances. Model IDs preserve exact integer identity, even when names repeat. The native hierarchy applies Euler rotation order, pre/post rotations, rotation and scaling pivots and offsets, and FBX scale inheritance. Geometry-only transforms affect each draw independently of its model’s children. Animation and deformers require further decoding.

FBX meshes with geometry layers expose `renderGeometry`. Its indexed vertices split at authored normal, UV or colour seams. `controlPoints` maps every split vertex back to its original control point. The native scene consumes the first two named UV sets, supplied normals and linear RGBA vertex colours. `materialIndices` contains one FBX material slot per triangle when the file supplies a material layer.

FBX `morphChannels` associates each mesh ID with its blend-shape channels. Each channel retains its authored percentage and progressive targets. Target positions and available normals are absolute streams aligned with the mesh’s rendered vertices. `instantiateFbx(asset).setMorphPercent(modelId, channelId, percent)` applies a channel across every material draw for that model. Up to four shapes use native geometry morph streams. Larger sets blend on the CPU.

FBX animation stacks expose the first connected layer's transform and blend-shape curves. Tracks retain their target object IDs, scalar values and independent axis times in seconds. Morph curve values use FBX percentages.

FBX skins expose four normalized influences per original mesh control point and each joint’s authored TransformLink matrix. Native FBX instances expand influences at UV and material seams and use the live bone hierarchy to deform standard materials.

glTF primitive records expose application vertex semantics such as `_TEMPERATURE` in `customAttributes`. The decoder retains signed or unsigned BYTE/SHORT storage, FLOAT storage, element width and the accessor’s normalization flag. Shared, interleaved and sparse accessors follow the same bounds and sparse expansion budgets as built-in vertex streams. A Draco decoder handling a compressed custom semantic returns that typed stream in its `customAttributes` map.

Pass `{part: index}` to `createExrLoader` to select a zero-based scanline or tiled image from a multipart OpenEXR. The default is the first part. Channel-layer selection applies within that part.

For a `deepscanline` or `deeptile` part, the loader reads uncompressed, RLE or ZIPS count and sample streams and returns flat RGBA. It composites premultiplied samples front-to-back in stored order. Empty pixels remain transparent. A selected layer uses its own alpha, then the unqualified A channel if present. A sample with no alpha is opaque. Luminance/chroma reconstruction uses the part’s primary chromaticities for each sample before compositing.

VRML97 `Extrusion` sweeps a 2D cross section along a 3D spine, with optional per-ring scale and
axis-angle orientation. The loader preserves open profiles, independent end caps, crease normals,
winding and texture seams. Concave cap polygons use the bounded mesh triangulator. Native scene
materials honor the geometry’s `solid` flag.

VRML97 `PixelTexture` accepts packed decimal or hexadecimal `SFImage` texels. One through
four components expand to bottom-row-first RGBA8, preserving intensity and alpha channels.
The loader checks dimensions, component ranges, texel count and the decoded-byte budget before
allocating the image. `USE` retains shared image identity.

MaterialX loaders also accept stored or DEFLATE-compressed `.mtlx.zip` packages with one material document. `asset.documentPath` identifies that document. A packaged `MaterialXImage` exposes its member path in `url` and caches a lazy `readBytes()` promise for the image. External images retain their ordinary URL. Package entries, XML and images share the loader's cumulative decoded-byte allowance.

The configured STL and G-code loaders also expose synchronous parsing. Pass decoded STL text or an ASCII or binary `ArrayBuffer` to `createStlLoader().parse(buffer)`, or decoded toolpath text to `createGcodeLoader().parse(text)`. Both apply the configured geometry allocation limit.

Use `createPcdLoader(options).parse(bytes)` and `await createVtkLoader(options).parse(bytes)` with an ArrayBuffer or a Uint8Array view. The in-memory and managed loaders share their encoded and decoded byte limits.

`createDdsBlockLoader()` preserves DDS mip chains for GPU upload, including signed and unsigned BC6H from DX10 headers, BC1/2/3 and ETC1 RGB. Call `new Texture(asset)` on the result. Complete cubemaps retain all six faces at each mip. Pass `face` for a 2D face or `mipmaps: false` for the base level. Block data stays in file orientation. Standalone surfaces can share the supplied buffer when using `.parse(buffer)`. Use `supportedFormats` to check the renderer’s enabled formats and `colorSpace` to specify the authored transfer function. BC6H is linear. The direct GPU path requires a 4×4-aligned base level.

Use `createKtx1BlockLoader()` to keep KTX 1.1 mip chains and complete cubes in the renderer’s registered BC, ETC2, EAC and ASTC block formats. Pass the returned `uvTransform` to the corresponding 2D material slot to account for KTX orientation. Both KTX and DDS block loaders accept renderer capability lists, single-face selection and base-level-only output.

### Texture loader failures

Direct calls to `load` on JPEG XL, PVR, KTX2 block and image loaders, and
`parse` or `load` on the shared texture and legacy block loaders now preserve
`FourError` and wrap other failures in `ASSET_LOAD_FAILED`. This includes DDS,
KTX1, TGA, TIFF and custom texture decoders. As with `AssetManager.load`, catch
by `isFourError(error)` and `error.code`. If you previously caught a
`RangeError` directly, check `error.cause` on a wrapped failure. The wrapper
retains the original message, loader name and, for responses, URL and status.
Loader construction and standalone low-level decoders keep their existing errors.

### Relative glTF resources on disk

glTF models may share buffers or images in a parent directory. For example,
`models/car.gltf` may reference `../textures/paint.png`. A same-origin URL
check allows that reference. When supplying a file-backed fetch function, map
requests to an authorized asset root, resolve each final path including symbolic
links and enforce containment on path components before opening it. Apply the
same policy to nested loads. A directory containing a single model only limits
access if the transport enforces that boundary.

### Local ZIP archives

Use `readModelArchive(bytes)` to list `names` and lazily `await archive.read(name)`
for each local model or companion. Paths are relative to the archive root. The
reader checks sizes and CRCs, caps the directory at 4096 entries and charges
repeat reads against the same decoded byte budget (64 MiB by default).
`writeModelArchive([{ name, data }])` stores up to 65535 unique canonical
paths in a deterministic ZIP32 file with 64-byte aligned payloads for USDZ.
Both helpers accept UTF-8 names up to 4096 bytes.
