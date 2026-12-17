# @fourjs/render-webgpu

WebGPU backend — §62 backend 1. Part of [fourJS](../../README.md).

Particle emitters can use a sprite texture, rotation and distance softness. The renderer selects the 40-byte stream for these options.
Compact emitters keep the 32-byte stream. [Skyreef](../../examples/skyreef/flock.ts) uses a radial alpha map for the manta trails.

Initialize the renderer with `{ canvas, reversedDepthBuffer: true }` to map camera near to 1 and far to 0. Camera passes use native zero-to-one clip coordinates and floating-point depth. Stencil passes use `depth32float-stencil8` on adapters that offer it and `depth24plus-stencil8` elsewhere. Material depth comparisons keep their authored near/far meaning. Shadow maps retain their own forward light-space depth. For particle collision inputs, supply a view-projection matrix in the attachment’s zero-to-one convention. Sampleable targets expose their last camera pass’s direction as `target.reversedDepthBuffer`.

Implements `@fourjs/render`'s `Renderer` over WebGPU (WP-R1.1–R1.9, 2026-08-21…29; the R-1 plan is complete). Applications select a backend at the edge — nothing in `@fourjs/scene`, `@fourjs/motion`, or `@fourjs/physics` may name anything in this package. **Calling `registerWebgpuRenderer()` moves an application off WebGL 2**, because `AUTO_RENDERER_ORDER` prefers WebGPU.

This package was a reserved stub until WP-R1.1 landed 2026-08-21. The barrel no longer exports only `PACKAGE_NAME`.

## What's here

- **`WebgpuRenderer`** — the one public entry point. Unlit / sprite / lit / standard families, opt-in §65 batching, textures + samplers, §67 clips + §57 stencil parity, render targets / §70 effects / `readPixels`, the §69 directional shadow tier, §36 instanced particles, §82 compute, §60 node materials + §70 graph effects behind `registerWebgpuNodeMaterialPipeline()`, and §71 picking behind `registerPickingPipeline()`.
- **`registerWebgpuRenderer` / `isWebgpuSupported`** — §62's opt-in registry seam.
- **Testing seams** — the structural device surface, pipeline cache, bind-group layouts, and WGSL builders, so the backend can be unit-tested against a fake device with no GPU and no browser (Node has no `navigator.gpu`; see `tests/integration/helpers/recording-gpu.ts`).

RFC 0003's skinned **shadow caster** compiles lazily through `acquireShadow()` on the registered colour pair. §71 picking is opt-in via `registerPickingPipeline()` (`createPickingService` throws until registered); particle systems pick as one id per emitter (CPU 8-float stream); trails stay skipped. Skinned items pick through a private ID pipeline with a read-only storage buffer. Each palette gets an aligned range of whole 48-joint blocks. This preserves the full pose of a `"texture"` rig even when it spans multiple texture rows in the colour pass.

Known parity gap: the standard family's surface group samples every map (metallic-roughness, normal, occlusion, emissive) through the first present map's sampler, so it differs from WebGL's per-unit §77 state only when a detail map's wrap/filter differs from the metallic-roughness map's.

Unit tests are colocated in `tests/` per §92. Browser-pixel coverage lives under `tests/browser/webgpu/`.

Workspace name `@fourjs/render-webgpu`; publishes as `@danielsimonjr/fourjs-render-webgpu`.

## Compressed textures (R-30c)

WebGPU: block-compressed 2D textures (`format` + `levels`) upload with `writeTexture` when the device has `texture-compression-bc` / `-etc2` / `-astc`; `capabilities.textureFormats` lists the engine names. Without the feature the texture allocates zero-filled RGBA8; transcode to the `rgba8unorm` fallback instead.

## Hardware visibility queries

After rendering a camera into a depth-bearing target, pass its projection × view matrix and world-space boxes to the backend's `queryBoundsVisibility(renderer, target, viewProjection, boxes)`. The promise resolves to booleans in input order. Both perspective and orthographic cameras use the engine's [-1, 1] projection-depth convention and the full target viewport.

The hardware tests a pixel rectangle at the nearest depth of each projected box. Partial coverage and near-plane crossings remain potentially visible. Fully clipped and empty boxes return false. The query preserves color, depth, and stencil. Use a result for the scene and camera configuration that produced it.

### Compute subgroup indices

On an initialized renderer, `renderer.supportsSubgroupIndex` reports whether a compute shader can read the current subgroup’s workgroup-local ordinal. A supporting device and WGSL implementation expose `@builtin(subgroup_id)` and `@builtin(num_subgroups)` with `enable subgroups;`. Use these inputs directly when grouping work by subgroup. The GPU chooses the relationship between local invocation indices and subgroup membership.

### GPU-driven mesh draws

`await renderer.readComputeBuffer(source)` returns an independent copy of the entire buffer. Supply `{ byteOffset, byteLength }` for a range. Both are in bytes and must be multiples of four. Omitting `byteLength` reads to the end. To fill an existing `ArrayBuffer`, pass it as `target`. The method returns that object and preserves any bytes after the copied range.

For repeated GPU readback, create `const staging = renderer.createReadbackBuffer(capacityInBytes)` and pass `{ target: staging }` alongside the source range. The returned `ArrayBuffer` is the mapped range and is also available as `staging.buffer`. Consume it before calling `staging.release()`, which detaches its bytes and makes the same GPU allocation available for another read. Each handle permits one pending or mapped read at a time and belongs to its creating device. `staging.dispose()` releases its storage, as do renderer disposal and device loss. The [Chromium comparison with Three.js r187](../../tests/browser/fixtures/compute-readback-page.mjs) dispatches its `computeKernel` with explicit workgroup counts and checks both renderers’ range and staging results against the same expected bytes across two frames.

Storage buffers accept `"read-only"` and `"read-write"`. Invalid buffer access is rejected during preparation or dispatch. Storage textures also accept `"write-only"`, which is their default.

For scalar compute arrays, `new ShaderComputeStorageNode("counts", "uint").toAtomic()` declares read-write integer counters. Pass the result of `counts.element(i)` to `ShaderAtomicFunctionNode`. Use `const { declaration, binding } = counts.bind(0, buffer)` to get the WGSL declaration and matching entry for slot zero in the dispatch binding list. Each call captures the current configuration. Use `setAtomic(false)` before switching to `toReadOnly()`. Scalar types are `uint`, `int` and `float`. Only read-write integer storage supports atomics. This API targets compute kernels. Material graphs retain read-only storage access.

`renderer.createStorageTexture({ width, height })` allocates a 2D image. Supply `depth` for a 3D volume or `layers` for a 2D array. For example, `{ width: 10, height: 6, layers: 3, mipLevelCount: 2 }` has three 5×3 images at level one. Use `texture_storage_2d_array` in WGSL and pass the zero-based layer as the readback slice. Array layer counts stay fixed across mip levels. Volume depth shrinks with each level. Bind the handle with `{ texture }` for a write-only WGSL storage binding, or set `access` to `"read-only"` or `"read-write"`. The image defaults to `rgba8unorm` and also supports `rgba8sint`, `rgba8uint` and `r32uint`. Readable storage requires the WGSL `readonly_and_readwrite_storage_textures` language feature. The `r32uint` format supports in-place updates, and RGBA formats also support them on devices with `texture-formats-tier2`.

Set `mipLevelCount` at allocation to reserve writable mip levels. Select a level on each compute binding with `mipLevel`. A node material can sample normalized RGBA texels directly from the computed image, or load integer values from a 2D image with `integerTexel`. A material graph converts integer components to float. Compute and byte readback preserve full-width integer values. `await renderer.readStorageTexture(texture, slice, mipLevel)` returns tightly packed bytes in texture-coordinate order. The slice and mip level both default to zero. `texture.dispose()` releases the allocation. The renderer releases outstanding images on disposal and device loss.

Create a compute buffer with `renderer.createComputeBuffer({ size: 20, indirect: true })` and attach it with `renderer.setIndirectDraw(geometry, buffer, byteOffset)`. Both CPU uploads and WGSL storage writes can populate the buffer. Non-indexed commands use four 32-bit words: vertex count, instance count, first vertex and first instance. Indexed commands use five: index count, instance count, first index, signed base vertex and first instance. Use zero for first instance on a baseline device. Offsets must be four-byte aligned. All mesh draws using the attached geometry on that renderer consume the command, including shadows and GPU picking. A zero count suppresses a draw without a CPU readback.

Attach the command to the geometry actually drawn, including any CPU deformation or clipping output. Rebind after switching between indexed and non-indexed geometry. A disposed command buffer suppresses that draw. Pass `null` to restore the full geometry, then dispose the command buffer when finished. Draw-call statistics include indirect submissions. Vertex-dependent primitive and instance totals include only direct submissions.

For packed indirect draws, the optional fourth argument to `setIndirectDraw` gives the command count. The renderer submits consecutive 20-byte indexed arguments or 16-byte non-indexed arguments starting at the byte offset. Draw statistics count each submitted command, including commands whose GPU-written count is zero.

`copyDepthToComputeBuffer(target, storage)` transfers a full `depthTexture: true` target to GPU storage and returns the row stride in floats. Allocate at least `Math.ceil(target.width / 64) * 64 * target.height * 4` bytes. Rows are top-first and contain the hardware depth values. No CPU mapping is involved.

### Spatial light probes

Call `registerWebgpuLightProbeGrids()` before initializing the renderer to sample visible scene `LightProbeGrid` volumes in Lambert and Standard materials. A fragment storage buffer holds transformed grid headers and RGB spherical harmonics. Each fragment selects the highest priority containing volume and interpolates its eight surrounding probes. Direct edits to probe coefficients take effect on the next render.

`WebgpuBitonicSort(renderer, input, count, type)` sorts a storage buffer in place in ascending order. Choose `u32`, `i32` or finite `f32` elements. Call `compute()` for the entire network, or `computeStep()` until it returns true. Zero, singleton and non-power-of-two counts are supported. Elements after the selected count are preserved.

`WebgpuCountingSort(renderer, count, binCount)` takes a GPU-generated or uploaded unsigned key buffer in `compute(keys)` and writes sorted source indices to its `order` storage buffer. Keys above the last bin map to that bin. Equal keys have unspecified GPU ordering. `countingSortIndices(keys, binCount)` provides a stable CPU permutation for the same keys. Counts and bin counts are bounded by the portable single-axis dispatch limit of 4,194,240 elements. Both sorters may be reused; calling `dispose()` releases their own scratch and output buffers. Input buffers remain caller-owned.

`copyWebgpuFramebufferToTexture(renderer, source, destination, { region, mipLevel })` copies the resolved color attachment of a native render target into the selected mip of a matching linear RGBA8 or RGBA16F texture. Source coordinates and destination rows use fourJS's bottom-left convention. To capture the canvas, initialize with `{ canvas, canvasCapture: true }`, then pass `null` as the source after drawing and before the browser presents that frame. This requests the standard `rgba8unorm` canvas format and `COPY_SRC` usage. The default initialization retains the device-preferred presentation format.

`new WebgpuSkinningCompute(renderer, mesh, output?)` computes the skinned positions from a mesh's authored vertex positions, joints, weights and active skeleton. Call `compute()` after posing the bones. It returns a native GPU storage buffer that another compute pass or node material can consume. Its vec3 elements have a 16-byte stride. Use `renderer.readComputeBuffer()` for readback and `dispose()` to release the pass. A caller-supplied output buffer stays owned by the caller.
