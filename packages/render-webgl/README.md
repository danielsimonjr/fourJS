# @fourjs/render-webgl

WebGL 2 backend — the MVP renderer (§120). Part of [fourJS](../../README.md).

Implements §62 backend 2 of [`docs/SPECIFICATION.md`](../../docs/SPECIFICATION.md); shipped across Phases 3, 3a, and 9. Applications select a backend at the edge — nothing in `@fourjs/scene`, `@fourjs/motion`, or `@fourjs/physics` may name anything in this package.

## What's here

- **`WebglRenderer`** — the one public entry point, implementing `@fourjs/render`'s `Renderer`. It draws unlit geometry, textured sprites, and instanced particles (straight-alpha blended, a constant 6 GL calls per frame at any particle count).
- **§71 picking (RFC 0005)** — `registerPickingPipeline()` then `renderer.createPickingService()`. The id pass encodes one id per `Renderable`, **one id per particle system** (`ParticleIdProgram`), and a **deformed silhouette for skinned meshes** (`SkinnedIdProgram`). In `skinningMode: "texture"`, rigs above 48 joints use the same RGBA32F texel layout as the colour pass. The picking service allocates the palette lazily. Pair with `fourJS`'s `createPickProvider`. Calling `createPickingService()` without registering is refused.
- `readWebglPixelsAsync(renderer, target, { region, signal })` queues a pixel-pack buffer transfer and polls the GPU fence without blocking. The optional rectangle uses bottom-left texels. Read byte targets as `Uint8Array` and HDR targets as `Float32Array`, four components per texel. Concurrent reads each own their transfer buffer.
- **Testing seams** — `GL`, `WebglContext` (a 33-method structural context interface), `WebglCanvas`, the `UnlitProgram` / `SpriteProgram` / `ParticleProgram` pipelines, and the `GeometryCache` / `TextureCache` / `ParticleBatchCache` resource caches. These are exported so the whole backend can be unit-tested against a hand-rolled fake context with no GPU and no browser (see `tests/webgl-renderer.test.ts`); browser-pixel coverage runs under Playwright with SwiftShader.

## Notes

- **Error reporting** — WebGL shader compilation failures include the full shader in `context.source` and the driver log in `context.log`. Link failures also include the log. If you send telemetry, forward only the error code and stage by default. Keep source and logs local unless you have reviewed them for sensitive data.

- A material can sample a new or resized render target during a draw. The renderer restores the active framebuffer and texture bindings after allocation.

- Unlit draws currently run with `GL_BLEND` off, so alpha animation on unlit materials is invisible (recorded §60a/blending backlog); particles are the first blended non-sprite pass.
- The `core + math + scene + render-webgl` payload is gated by the §86 budget (≤150 kB gzip; currently ~32 kB).

Unit tests are colocated in `tests/` per §92.

Workspace name `@fourjs/render-webgl`; publishes as `@danielsimonjr/fourjs-render-webgl`.

## Joint palette textures

The renderer shares one texture and one staging array per palette row count
across lit, unlit and shadow draws. Each completed render releases sizes unused
since the previous completed render, counting all views and nested transmission
captures. Returning rigs recreate the texture on demand. Picking applies the same
rule independently on completed updates. Skipped passes leave the cache alone.
Dispose the service and renderer to release their remaining live resources.

## Dynamic geometry updates

A version bump with unchanged attribute/index presence retains the geometry's
VAO and buffer objects. Every stream still receives a full `bufferData` upload;
array resizing, primitive mode changes and 16/32-bit index changes do not need
new handles. Adding/removing a stream rebuilds the layout. Empty geometry evicts
its record, context loss forgets handles, and a disposed cache cannot allocate
again. Initial uploads and refreshes share one unrolled writer; a private
layout mask keeps compatibility checks cheap.

This reduces handle churn and attribute setup, not upload bandwidth or draw
count. See [`geometry-updates.mjs`](../../benchmarks/geometry-updates.mjs) for the
counting benchmark and its explicit CPU/GPU measurement boundary.

## Compressed textures (R-30c)

WebGL: block-compressed 2D textures (`format` + `levels`) upload via `compressedTexImage2D` when the matching `EXT_texture_compression_bptc` / `WEBGL_compressed_texture_etc` / `_astc` extension exists; `capabilities.textureFormats` lists them. Without it the texture allocates zero-filled RGBA8; transcode to the `rgba8unorm` fallback instead.

## Hardware visibility queries

After rendering a camera into a depth-bearing target, pass its projection × view matrix and world-space boxes to the backend's `queryBoundsVisibility(renderer, target, viewProjection, boxes)`. The promise resolves to booleans in input order. Both perspective and orthographic cameras use the engine's [-1, 1] projection-depth convention and the full target viewport.

The hardware tests a pixel rectangle at the nearest depth of each projected box. Partial coverage and near-plane crossings remain potentially visible. Fully clipped and empty boxes return false. The query preserves color, depth, and stencil. Use a result for the scene and camera configuration that produced it.

### Reversed camera depth

Pass `reversedDepthBuffer: true` to `initialize` to use `EXT_clip_control`. Read `renderer.reversedDepthBuffer` to see whether the context supports the request. An unsupported context renders with forward depth. Camera and picking passes preserve the authored projection, clear depth to zero, and reverse the ordered material comparisons. Shadow maps still use forward depth. Offscreen depth targets use floating-point depth when the mode is active; the browser selects the drawing buffer's depth precision. Render targets expose the depth convention of their most recent render for depth-based effects.

### Spatial light probes

Call `registerGlLightProbeGrids()` before initializing the renderer to sample visible scene `LightProbeGrid` volumes in Lambert and Standard materials. Fragments interpolate the eight surrounding probes, including the grid's normal bias. The highest priority containing grid supplies irradiance, with later traversal order breaking ties. Raw coefficient edits are visible on the next render.

WebGL2 uses an RGBA32F lookup texture when at least 17 fragment samplers are available. On devices exposing 16 samplers, the grid uses a uniform block. Its capacity is `MAX_UNIFORM_BLOCK_SIZE` bytes. Each probe consumes 144 bytes plus a 96-byte header per grid and a shared 16-byte header. A grid set exceeding device storage raises a range error.

`bindWebglBufferAttribute(gl, geometry, name, options)` binds a caller-owned packed vertex or instance buffer to a custom node-material input in that WebGL context. Supply the buffer, WebGL scalar type, component count (`itemSize`), element count and optional normalization or instance rate. Issue your own buffer updates; the next draw sees them directly. Call the release function to restore the geometry's CPU stream. The renderer keeps ownership of its own uploads and leaves the borrowed handle with the caller.

`copyWebglFramebufferToTexture(renderer, texture, { region, mipLevel, source })` copies bottom-left framebuffer texels into a linear 2D texture. Omit `source` to use the currently bound read framebuffer, pass `null` for the canvas, or pass a native render target for its resolved color attachment. The rectangle defaults to the selected mip's full dimensions. For an externally bound framebuffer the caller supplies an in-bounds rectangle and a compatible color attachment.

Indexed geometry can address vertex 65535 with a native Uint16Array. The backend widens that index buffer for upload because WebGL2 reserves the largest value of each index type for primitive restart. Draw ranges use the uploaded index width.

The native stereo unlit shader selects either eye projection using `gl_ViewID_OVR` on layered WebGL2 projection targets. [WebXR integration and driver limits](../../docs/guides/three-camera-functions.md#webxr-projection-layer-multiview)
