# Security and untrusted content

§96 opens with a single sentence that decides everything else in this guide:

> Asset loaders and scene deserializers shall treat external content as
> untrusted.

A scene file, a replay recording, and a downloaded asset all arrive from
somewhere the application does not control — a CDN, a user's disk, a bug
report, a URL someone pasted. This guide states what the engine does about
that, what it does **not** do, and the content-security-policy posture a
deployer can write their headers from.

## Honest state first

§96 lists seven requirements. The bounded PNG path enforces its codec heap
ceiling before initialization. Native image callbacks remain uncapped unless a
strict policy refuses them; output-size estimates alone cannot cap those heaps.
Texture decoding and raw gzip loading also have bounded output/expansion checks.
Draco (`createBoundedDracoDecoder`) and Basis (`createBoundedBasisTranscoder`)
landed 2026-11-04 over the same raw codec ABI; the aggregate decompression row
stays **partial** only because native platform decoders cannot be pre-bounded.

| §96 requirement                                  | State                                                 | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| bounds checking                                  | **met**                                               | `validateSceneDocument` / `validateReplayRecording` rebuild a document field by field and drop every key they do not know; geometry validates index ranges; base64 is canonical-only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| no arbitrary code execution from scene files     | **met**                                               | the formats are JSON; `cloneJsonValue` refuses a `__proto__` key; nothing anywhere in the engine calls `eval` or builds a `Function` from a string (see "CSP posture", which is tested)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| input-size limits                                | **met**                                               | `AssetManagerOptions.maximumBytes` for transport; `maximumTextLength` on `decodeSceneDocument` / `decodeReplayRecording` for documents — all three finite by default                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| cancellation and timeouts for expensive decoders | **met**                                               | `AssetManagerOptions.timeoutSeconds` bounds a whole load, transport and decode together; `load(url, loader, { signal })` cancels one caller's load, and `AssetManagerOptions.abortController` extends both to the request itself (`canAbortTransport` reports whether a manager has it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| documented content-security-policy behavior      | **met**                                               | this guide's "CSP posture" section, enforced by `tests/integration/security-csp.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| decompression limits                             | **partial overall; bounded PNG and gzip implemented** | `createBoundedPngDecoder` caps the actual Wasm heap before initialization, checks PNG framing/checksums and output budgets, and refuses allocator failures. Image/texture/glTF `maximumWorkingBytes` rejects uncappable callbacks before loading. `createTextureLoader` and `createImageLoader` enforce finite decoded-byte and expansion-ratio limits, and `createGzipLoader` bounds streamed gzip output while cancelling on overflow. Draco and Basis decode through the same bounded raw-ABI seam (2026-11-04); native platform decoders still cannot be pre-bounded.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| safe shader/plugin boundaries                    | **met**                                               | the plugin half (2026-08-28, `A-3`/RFC 0002): a plugin is a **value** the application installs — `PluginHost.add` and `ApplicationOptions.plugins` accept no URL, no module specifier, and no name from a document, and `tests/integration/plugin-boundary.test.ts` fails if any deserializing package reaches the host. It is a boundary, **not a sandbox** — see "Plugins run with your authority". The shader half (2026-08-28, `R-14`/RFC 0001, spec revision 1.11): **shading is a graph of closed operators, never source text** — §60's shipped surface (`ShaderGraph`/`NodeMaterial`/`NodeMaterialBuilder`, `@fourjs/materials`) accepts no GLSL or WGSL anywhere, a graph is plain JSON whose every operator is a member of a closed union validated at construction (§85, with node and sampler caps), every texture it samples is enumerable (so §63's feedback/ordering checks still see a §70 graph effect's full sample set), and §57's `ShaderMaterial` — the name a source-string material would have had — is recorded **permanently unshipped**. An operator the engine has not implemented is a refused value, not an executed one |

Depth limiting is the sixth item's neighbour rather than one of the seven, and
it is met: both decoders bound JSON nesting. It matters more than its absence
from the list suggests — see "Deep documents are a denial of service", below.

## Assets: bytes and deadlines

`AssetManager` is the only thing in the engine that touches a network, so both
transport-side §96 limits live on it. Both defaults are **finite**; a limit
that defaults to `Infinity` is documentation, not a limit.

```ts
import { AssetManager, jsonLoader } from "fourJS/assets";

const assets = new AssetManager({
  maximumBytes: 8 * 1024 * 1024, // default: 64 MiB
  timeoutSeconds: 10, // default: 30 s — seconds, like every fourJS duration
});

try {
  const level = await assets.load("/levels/1.json", jsonLoader);
} catch (error) {
  // FourError, code "ASSET_LOAD_FAILED", context:
  //   { url, loader, limitName: "maximumBytes" | "timeoutSeconds",
  //     limit, observed? }
}
```

Two details are worth knowing because they change what an attacker can do:

- **The size limit is checked twice.** First against the response's declared
  `content-length`, before a single byte of body is read — an oversize download
  is refused while it is still a header. Then against what the body actually
  produced, because `content-length` is a claim by the same party that sent the
  bytes. The manager counts streamed bytes before passing a chunk to a loader
  or reporting progress. If a chunk crosses the limit, the manager cancels the
  transfer. One-shot text transports use the UTF-8 size of their decoded text.
  Standalone decoders with an encoded-byte limit also count streamed input
  before buffering it. For glTF, the loader’s limit covers external resources.
  The manager’s limit applies to the top-level glTF document.
- **The deadline covers decode, not just transport.** §96's phrase is
  "expensive decoders", and a decoder that never returns is exactly as fatal as
  a socket that never closes.

Either limit can be set to `Number.POSITIVE_INFINITY`, which is how an
application records in its own source that it has decided to trust an origin.

## Image decoder heap limits

Browser [`createImageBitmap`](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html#imagebitmapoptions)
and [`ImageDecoder`](https://w3c.github.io/webcodecs/#dictdef-imagedecoderinit)
provide no configurable allocator maximum. Header probes, resize options,
workers, and deadline checks therefore cannot promise a native heap ceiling.

For static PNG textures, use the actual bounded decoder:

```ts
import {
  createBoundedPngDecoder,
  createTextureLoader,
  createGltfLoader,
} from "fourJS/assets";

// Application-pinned executable bytes from @jsquash/png@3.1.1:
// codec/pkg/squoosh_png_bg.wasm. Load them through your trusted module pipeline.
const maximumWorkingBytes = 32 * 1024 * 1024;
const decode = await createBoundedPngDecoder({
  wasmBinary: trustedPngWasmBytes,
  maximumWorkingBytes,
  maximumDecodedBytes: 8 * 1024 * 1024,
  maximumExpansionRatio: 1000,
});
const pngLoader = createTextureLoader({
  decode,
  maximumWorkingBytes,
  colorSpace: "srgb",
});
const gltfLoader = createGltfLoader({
  decodeTexture: decode,
  maximumWorkingBytes,
});
```

The pinned binary's SHA-256 is
`263d6e658808a74b72a1a99c5cc1d619237e70c150db6e41d5d84d3d117ab9be`.
The application supplies trusted codec code; asset contents cannot select code or
module URLs. This factory owns its Wasm instance and its ABI bridge, with no
jSquash singleton JavaScript glue or new runtime dependency. It validates PNG
chunk framing and CRCs before invoking the codec. APNG is refused. Standard PNG
color types, palettes, transparency, row filters, and 16-bit-to-RGBA8 conversion
are tested with the real codec.

`maximumWorkingBytes` defaults to 128 MiB in the PNG factory and cannot be disabled.
It is a safe integer from 64 KiB through 4 GiB, rounded down to Wasm's 64 KiB pages;
a budget below the binary's initial heap is refused. The cap is set before
instantiation, so even startup code and guest `memory.grow` cannot exceed it.
The PNG, JPEG, WebP and AVIF adapters reuse their heaps across successful
synchronous calls. A codec trap or exception rejects the current input and
discards that Wasm instance. The next input that passes preflight uses a new
instance of the compiled module with the same memory ceiling. Header and budget
failures before codec execution leave the current instance usable.

Each decode has one bounded native heap plus at most one independently bounded
RGBA8 host copy. The caller's encoded buffer, already bounded by `AssetManager`,
lives outside the codec. Default texture row flipping temporarily needs another
RGBA8 buffer; returned assets and multiple decoder instances are separate
allocations. A 32 MiB heap and 8 MiB output limit consequently allow up to 48 MiB
of codec heap and RGBA buffers during a flip, plus encoded input and runtime
bookkeeping. These numbers describe live buffers, **not peak process RSS** or
when the garbage collector returns memory to the OS.

On image, texture, and glTF factories, `maximumWorkingBytes` is an opt-in strict
requirement. It checks a private factory-established capability before transport
or decode, rejects an insufficient cap, and rejects ordinary native callbacks.
Pass the bounded function directly: wrapping it in another callback loses that
capability. `createImageLoader` has no bounded native bitmap producer; its strict
option fails closed, and the PNG texture path is the supported alternative.
JPEG, WebP, and AVIF currently have no bounded adapter in this package, so a PNG
adapter rejects them rather than falling back to a native decoder.

Without this option, existing native callbacks remain available. Image loaders
now check a 64 MiB RGBA8-size estimate and 1000× expansion by default, and close
rejected bitmaps. These estimates are not actual native allocation measurements.
Texture loaders additionally check a returned view's full backing buffer.
Both preserve the original encoded size even if a worker transfers the input.
`requireProbe` can refuse unknown formats before native decoding, but a successful
probe is still not proof of bounded native memory.

Decoding remains synchronous inside Wasm; use an appropriately managed worker
when cancellation must interrupt computation. Neither this heap limit nor an
`AssetManager` deadline preempts a blocked JavaScript thread. WebAssembly use may
require `script-src 'wasm-unsafe-eval'` under a strict CSP, without permitting
JavaScript `unsafe-eval`.

## Compressed textures: KTX2 and Basis Universal (R-30c)

`parseKtx2` reads a KTX2 container's header, level index, DFD basics,
supercompression scheme and key/value block without decoding a texel. Every
declared offset and length is checked against the byte length, level ranges may
not overlap the header, and the file size plus the sum of declared uncompressed
level sizes must fit `maximumWorkingBytes` (default 128 MiB).

`createBoundedBasisTranscoder({ wasmBinary, maximumWorkingBytes?,
maximumDecodedBytes? })` follows the raw-codec pattern: no dependency, no glue,
no network; the application pins the Basis transcoder Wasm. The module must
import nothing and export `memory`, `malloc(len)`, `free(ptr, len)` and
`transcode(ptr, len, target, infoPtr) -> outPtr`. `target` is 0 rgba8, 1 bc7,
2 etc2-rgba8, 3 astc-4x4. The transcoder writes u32 `width`, `height`,
`levelCount` and then one u32 byte length per level at `infoPtr` (at most 16
levels) and returns the concatenated levels (0 on failure). The host verifies
every length against block arithmetic and the decoded-byte budget, copies, then
frees the buffers. A codec failure discards the Basis instance. The next input
that passes preflight uses a fresh instance with the original memory ceiling.
Only 2D, single-layer ETC1S/UASTC
files with no supercompression or BasisLZ are accepted (zstd/zlib are refused).
The result is a `TextureSource`-shaped record: `format` is the best of the
caller's `supportedFormats` (bc7, astc, etc2, in that order) with per-level
`levels`, else uncompressed `rgba8unorm` with `data` (and `mipmaps: true` for a
chain). Transcoding is deterministic. Run it off the main thread for large
files; the call is synchronous Wasm.

## Compressed meshes: Draco (`KHR_draco_mesh_compression`)

`createBoundedDracoDecoder({ wasmBinary, maximumWorkingBytes?,
maximumDecodedBytes? })` follows the raw-codec pattern: no dependency, no glue,
no network; the application pins a Draco decoder Wasm. The module must import
nothing and export `memory`, `malloc(len)`, `free(ptr, len)` and
`decode(ptr, len, infoPtr) -> outPtr` (0 on failure), where `ptr/len` is the
extension's buffer view. The host allocates 276 bytes for `info`; the decoder
writes u32 LE words: vertexCount, indexCount (0 = non-indexed), attributeCount
(1..16), indexByteLength, index component bytes (2 or 4), then per attribute
`{ id, componentCount, componentType, byteLength }` with `id` the Draco unique
attribute id and `componentType` 0 float32, 1 uint8, 2 uint16, 3 uint32.
`outPtr` addresses the attribute streams in declared order followed by the
index stream, tightly packed little-endian.

The host checks, before copying: every named attribute present once with the
component count and type its glTF semantic allows (POSITION/NORMAL f32x3,
TEXCOORD_0 f32x2, COLOR_0 f32x3/x4, JOINTS_0 u8/u16x4, WEIGHTS_0 f32x4), every
byte length equal to `vertexCount * components * size`, index bytes equal to
`indexCount * indexBytes` (Uint16 only up to 65536 vertices), the total within
`maximumDecodedBytes` and, with the input, within `maximumWorkingBytes`, and
all ranges inside the capped heap. Attributes the primitive does not name are
budgeted and skipped. Floats must be finite and every index below vertexCount.
Any failure poisons the instance. `createGltfLoader({ dracoDecoder })` routes
each primitive's extension through it and cross-checks the vertex and index
counts against the primitive's accessors; a document that lists the extension
in `extensionsRequired` without a decoder is refused, while an optional use
falls back to the uncompressed accessors. Decoding is deterministic and
synchronous Wasm: run it off the main thread for large files.

## Compressed textures: `KHR_texture_basisu`

`createGltfLoader({ basisTranscoder, supportedFormats? })` sends each texture's
`extensions.KHR_texture_basisu.source` KTX2 image through the bounded Basis
transcoder (`createBoundedBasisTranscoder`), so the container preflight, the
heap cap and the decoded-byte budget of that transcoder apply unchanged; the
glTF loader adds no second decode path. Without the option the texture's plain
`source` (the extension's fallback) is decoded by `decodeTexture` when present,
else the slot is dropped and listed in the material's `ignoredTextures`; a
document that lists the extension in `extensionsRequired` is refused with a
message naming `GltfLoaderOptions.basisTranscoder`.

Two further limits apply per document. **Orientation:** the glTF loader flips
every `TEXCOORD_0` (`v -> 1 - v`) to match the row flip of the image tier, and
BC7/ETC2/ASTC blocks cannot be flipped in place, so a KTX2 is transcoded only
when its `KTXorientation` key/value is `ru` (rows bottom-up; `toktx
--lower_left_maps_to_s0t0` writes it). `rd`, or a missing key (counted as
`rd`), would sample vertically mirrored: the loader falls back to
`textures[i].source` when present, else drops the slot and records
`... (KHR_texture_basisu: KTX2 orientation 'rd' would sample mirrored; ...)` in
`ignoredTextures`. An application that has pre-flipped its KTX2 rows opts out
with `basisOrientation: "trust"`. **Budget:** each transcode is capped by the
loader's `maximumDecodedBytes` (passed as a per-call `maximumDecodedBytes`,
honoured as the smaller of the transcoder's own and the call's), and the bytes
transcoded across one document may not exceed `maximumWorkingBytes`.

## Documents: length and depth

```ts
import { decodeSceneDocument } from "fourJS/serialization";
import { decodeReplayRecording } from "fourJS/diagnostics";

const scene = decodeSceneDocument(text, {
  maximumTextLength: 1_000_000, // default: 33_554_432 UTF-16 code units
  maximumDepth: 64, // default: 1024 nesting levels
});

const recording = decodeReplayRecording(replayText);
```

A refused document raises `FourError` with code `UNTRUSTED_INPUT_REJECTED` and
a `context` naming the `limitName`, its `limit`, and the `observed`
measurement — so a host can log which policy fired without parsing a message.
That code is deliberately distinct from the `TypeError`s the validators throw
for a malformed field: those say "this is not a scene", this says "this is not
something we are willing to look at".

The two `validate*` entry points (`validateSceneDocument`,
`validateReplayRecording`) are **not** guarded, and that is deliberate: they
take a value the caller already built or vouched for — `ReplayRecorder.finish`
and `ReplayPlayer.load` both go through them — and bounding an in-memory object
the process just produced would refuse nothing an attacker controls. The guard
belongs at the text boundary, which is where the untrusted content is.

### Limiting live nodes and authored points

For untrusted documents, set `maximumNodes` and `maximumPoints` on
`instantiateScene` or `instantiateSceneNodes`. Each limit is inclusive and
independent. Omitting either option or passing `Infinity` leaves that count
unlimited, so existing applications can still open large drawings. Choose
nonnegative safe integers based on the largest assets your application
supports and the memory available on its target devices.

For example, a viewer could apply these limits to a decoded JSON document
or to the `document` returned by `decodeFourBinaryPackage`.

```ts
import { registerSceneNodeTypes } from "fourJS";
import { instantiateSceneNodes } from "fourJS/serialization";

const io = registerSceneNodeTypes();
const roots = instantiateSceneNodes(scene, io.components, {
  ...io.read,
  maximumNodes: 10_000,
  maximumPoints: 50_000,
});
```

The [scene count tests](../../packages/fourjs/tests/scene-point-counts.test.ts)
exercise these example limits with 100 polylines of 500 points each and 9,900
groups. Reducing either limit by one rejects the document before the first
factory call. A larger drawing with 100 polylines of 501 points each and
9,901 groups loads with the defaults. Either viewer limit alone rejects it.
The Periapsis and Skyreef examples use 11 and 13 nodes respectively and no
shape points.

Include many small shapes in your workload tests. In the
[scene measurements](https://github.com/danielsimonjr/fourJS/issues/1806),
10,000 five-point lines took over five times as long to instantiate on Node
and Bun as the mix of 100 long lines and 9,900 groups. Both documents have
exactly 10,000 nodes and 50,000 points. The counts alone cannot guarantee a
frame budget.

Every root and descendant counts once. The point total includes each polygon
and polyline vertex, each path move or line endpoint, each quadratic or cubic
endpoint and control point, and each arc center. Closing a path adds no
authored point. Generated geometry has separate work limits.

A finite point limit requires the `pointCountOf` hook supplied by
`registerSceneNodeTypes` or `registerShapeSerializers`. Custom node readers
can supply a pure counter for their own payloads. Return a nonnegative safe
integer for a known type and `undefined` to let the next reader handle an
unknown type. A `null` count raises `INVALID_APPLICATION_STATE`.
Compose readers in priority order with `composeSceneNodeTypes`.

The checks run after document decoding and before any node factory runs.
Keep the text and depth limits above to bound parsing. An exceeded count
raises `UNTRUSTED_INPUT_REJECTED` with the first over-limit total in
`context.observed`. An invalid policy raises `INVALID_APPLICATION_STATE`.

### Copying a binary package manifest

A `.four` manifest can contain an asset named `__proto__`. The decoder
preserves that name as an own data property. To make a shallow copy, use
`const copy = { ...manifest }` or `new Map(Object.entries(manifest))`.
Avoid `Object.assign({}, manifest)` and assigning keys one by one into an
ordinary object. Both can invoke the target's inherited `__proto__` setter
and change its prototype.

### Deep documents are a denial of service

`JSON.parse` is not the vulnerable step. V8 parses a hundred thousand levels of
`[[[[…]]]]` without complaint. The vulnerable step is the engine's own:
`validateSceneDocument` recurses once per `children` generation,
`cloneJsonValue` once per level of a metadata payload. A few kilobytes of
nested brackets therefore buys a `RangeError: Maximum call stack size exceeded`
thrown from deep inside a validator, on a stack too short to say what happened,
in a host that shares that stack with everything else on the page.

So the depth check runs before any recursive consumer sees the value, and the
check is itself **iterative** — breadth-first, one level at a time. A recursive
depth checker would be the same defect wearing the guard's name: it would
overflow on precisely the input it exists to refuse.

The default of 1024 levels admits a node subtree roughly 500 generations deep
(a §79 node costs two JSON levels per generation), which is far past any
authored scene and far short of the recursion depth at which a validator dies.

## EXR channels and TIFF float scratch storage

OpenEXR charges the uncompressed bytes of every decoded channel in the selected
part, even when the output uses a single layer. The default `maximumChannelBytes`
is 256 MiB. Deep data includes sample counts. Raise this limit for known large
multi-AOV images after checking their channel counts and sampling. Keep separate
limits on encoded input, decoded output and block working storage.

TIFF limits the combined predictor row and planar alpha scratch buffer to
64 MiB by default. Set `maximumFloatScratchBytes` for a different budget.
Interleaved alpha comes directly from the decoded block.

## Shadow maps in imported scenes

Both the Three object reader and the fourJS scene node factory preserve a
single shadow map at 8,192 or 16,384 texels per edge. To preserve existing
scenes, the file readers keep the scene limit of 16,384. Above that limit,
Three imports clamp the larger dimension to 16,384 and the scene node factory
restores the default of 1,024. Clamp each light's `shadow.mapSize` to an
application budget before the first render or disable `castShadow` on imported
lights. For example, 2,048 bounds a single square color and 32-bit depth pair
to 32 MiB of texel data. A supported texture dimension does not guarantee
enough GPU memory.

The renderers allocate a color attachment even for the depth-only shadow
pass. These are per-target estimates from the requested formats, excluding
padding, copies, driver overhead and other scene resources.

| Square edge | RGBA8 color |       WebGL 2 DEPTH_COMPONENT24 | WebGPU depth32float |
| ----------: | ----------: | ------------------------------: | ------------------: |
|       8,192 |     256 MiB |   192 MiB packed, often 256 MiB |             256 MiB |
|      16,384 |   1,024 MiB | 768 MiB packed, often 1,024 MiB |           1,024 MiB |

WebGL with floating-point depth also uses 32 bits per texel. The recorders
in the WebGL and WebGPU tests verify requested formats and dimensions,
without measuring physical GPU memory. Multi-tile atlases have a separate
8,192 edge limit. The renderer further reduces tile sizes to fit the device.

## CSP posture

fourJS is designed to run under a strict Content-Security-Policy with **no
`'unsafe-eval'` and no `'unsafe-inline'`**. Concretely, no package in this
repository:

- calls `eval`, or builds a function from a string (`new Function`, or a
  string argument to `setTimeout` / `setInterval`) — so `script-src` needs no
  `'unsafe-eval'`;
- writes markup into the document (`innerHTML`, `outerHTML`,
  `insertAdjacentHTML`, `document.write`) or assigns a raw `style.cssText` — so
  neither `script-src` nor `style-src` needs `'unsafe-inline'`;
- injects a `<script>` or `<style>` element of its own. The renderer draws into
  a canvas the application supplies; `@fourjs/ui` is a scene-graph widget tier
  that renders through that same canvas, not a DOM component library.

A workable starting policy for an application built on fourJS:

```
Content-Security-Policy:
  default-src 'self';
  script-src 'self';
  style-src 'self';
  img-src 'self' data: blob:;
  connect-src 'self' https://your-asset-origin.example;
  worker-src 'self' blob:;
```

Widen `connect-src` to the origins `AssetManager` fetches from, and `img-src`
to wherever textures come from. `worker-src 'self' blob:` is there for §88's
[worker modes](workers-and-cross-origin-isolation.md). Allow only the script origins your deployment needs.

**This section is tested, not merely asserted.**
`tests/integration/security-csp.test.ts` greps every `packages/*/src` file and
every example for those constructs and fails if one appears. A package that
genuinely needs one does not silence the test — it changes this guide first,
because this guide is the document a deployer's policy is written from.

Two related deployment headers are covered elsewhere: WebGPU and shared-memory
worker modes need COOP/COEP, which
[Workers and cross-origin isolation](workers-and-cross-origin-isolation.md)
explains.

## Plugins run with your authority

§81's plugin system landed on 2026-08-28 (`A-3`, RFC 0002), and §96's _"safe
plugin boundaries"_ is the requirement it had to answer. The honest answer has
two halves, and only one of them is good news.

**There is no sandbox, and none is claimed.** A plugin is JavaScript your
application imported. It runs with your authority: your network, your DOM, your
globals. Isolation would mean Workers or realms plus a serialisable message
boundary for every registry a plugin registers into, which is a project in
itself rather than a flag. Install a plugin exactly as carefully as you would
add any other dependency.

**What is enforced is how a plugin can arrive.** A plugin is a _value_:

```ts
import { gridPlugin } from "@vendor/grid"; // your import, your module graph

const app = new Application({ plugins: [gridPlugin] });
await app.initialize();
```

`PluginHost.add` and `ApplicationOptions.plugins` take a `FourPlugin` object.
They take no URL, no module specifier, and no name — so there is no expression
in this API that turns a _string_ into running code, which means no
deserialization path can reach it. A scene document names a **registered type
name** (§79); a name it has not registered gets the existing error, not a load.
Plugins named in a scene file (`"plugins": ["@vendor/thing"]`) were considered
and rejected outright rather than staged, because that is arbitrary code
execution from a scene file in the plainest possible form.

Both halves are checked, not asserted: `tests/integration/plugin-boundary.test.ts`
fails if any source file under `@fourjs/serialization` or `@fourjs/assets` so much
as mentions the plugin host, and pins the fact that `add`'s parameter type
admits no string.

## What is not covered

Being explicit about the holes is the point of the honest-state table; these
are the ones that most affect how you deploy:

1. **Native platform heaps and total process memory.** The bounded PNG adapter
   limits its Wasm linear heap, including input, temporary allocations, and native
   output. It separately checks the host RGBA copy before allocation. It cannot cap
   browser/OS bookkeeping, Wasm compilation, other decoder instances, retained
   assets, or an arbitrary native decoder. Texture and gzip output bounds do not cap
   their host decoder's internal memory. Draco and Basis are bounded through the
   raw codec ABI, but a transcoder's own Wasm heap is what `limitWasmMemory` caps,
   not the host's allocator.
2. **Shader boundaries left this list on 2026-08-28 (`R-14`/RFC 0001).** There
   is no path by which a scene file — or anything else — can name shader
   source, and spec revision 1.11 makes that permanent: shading is a graph of
   closed operators (§60), validated at construction, and §57's
   `ShaderMaterial` row is recorded permanently unshipped. What was settled is
   the _arrival_ rule, exactly as with plugins: a document can carry a
   picture (a graph), never a program (source text). A data-declared
   custom operator now lowers through `ShaderFunction` into the same validated
   closed union (2026-09-11); no source-code execution is introduced.

   (The **plugin** half of this item left the list the same day with `A-3`.
   See "Plugins run with your authority" for what was actually settled — a
   boundary on how a plugin can arrive, not isolation once it has.)

(Transport-level cancellation left this list on 2026-08-09: `load(url, loader,
{ signal })` cancels a caller's load, and `AssetManagerOptions.abortController`
aborts the underlying request — for the `timeoutSeconds` deadline too. A decode
that has already begun still runs to its end — no signal reaches inside a
loader — but its result is discarded and its cache slot freed.)

Beyond §96's list, two ordinary web-application responsibilities remain the
application's, not the engine's: fourJS never validates that a URL points
somewhere you meant (do that before calling `load`), and it never sets response
headers — `Content-Type`, `X-Content-Type-Options: nosniff`, and CORS policy
are your server's.

## Raw gzip assets

```ts
import { createGzipLoader } from "fourJS/assets";

const gzip = createGzipLoader(
  (bytes) =>
    new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"))
      .getReader(),
  { maximumDecodedBytes: 64 * 1024 * 1024, maximumExpansionRatio: 1000 },
);
const bytes = await assets.load("/scene.json.gz", gzip);
```

The limits are finite and positive. The loader validates the header, checks each
chunk before copying it, cancels on overflow, and releases the reader. It publishes
bytes only after stream completion, so a checksum failure never returns a partial
asset. The host decoder must validate the gzip checksum and trailer, as required by
the [Compression Standard](https://compression.spec.whatwg.org/#gzip).

This is raw file decompression; do not apply it to HTTP `Content-Encoding: gzip`
responses already decoded by fetch. `AssetManager` bounds the encoded body and the
load deadline. Its deadline rejects the load; it does not preempt host decoder CPU
work. Output buffer growth and the final trimmed copy retain at most twice the
configured decoded limit, plus encoded input and host-owned decoder buffers.
