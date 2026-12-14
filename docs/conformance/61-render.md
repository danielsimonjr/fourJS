# Rendering and compute requirements

Evidence for [the specification](../SPECIFICATION.md) under #1641. In this review
`render/view-list` means `packages/render/src/view-list.ts`, and a matching test
means `packages/render/tests/view-list.test.ts`. Integration suites live in
`tests/integration` and browser fixtures in `tests/browser/fixtures`.
The tests establish behavior on their listed backends. Physical measurements
remain with #1414.

### 61. Renderer Interface

- **Capabilities, initialization, draw, resize and disposal.** `render/renderer` defines the contract and the recording `NullRenderer`. The matching suite checks view and resize arguments and lifecycle. Scene nodes own no context. Both GPU backends receive the same frame lists.
- **Texture and target factories.** The final paragraph expressly defers these members. Use CPU descriptors from `render/texture` and `render/render-target`, cached by the backend. See `texture-updates.test.ts` and `render-target.test.ts`.
- **Optional pixel reads.** `render/read-pixels` checks regions. The WebGL suite `async-pixel-read.test.ts` and WebGPU suite `wgpu-readback-region.test.ts` cover the backend paths.
- **WebGL context loss and restoration.** The integration suite `renderer-context-loss.test.ts` compares frames across restoration, including lazy resource uploads, repeated cycles and disposal. See also the browser test `context-loss.spec.ts`.
- **WebGPU device loss and restoration.** #1673 and #1681 add explicit `WebgpuRenderer.restoreDevice()`. The matching `webgpu-renderer.test.ts` checks reacquisition, failure and retry, retained textures, pending resize, event identity and disposal. A new device requires a fresh adapter request. Pipelines and targets rebuild on demand.
- **External resources and errors.** The [backend guide](../guides/custom-renderer-backends.md) describes rebinding through the `contextrestored` event. Both backend suites have `external-texture.test.ts`. Compute buffers and GPU-only simulation contents need an application source. Operations requiring live resources use §89 loss errors.

### 62. Rendering Backends and Capability Tiers

- **Supported backends.** Each of `render-webgpu`, `render-webgl`, `render-canvas` and `render-svg` has an explicit `register` module. The headless renderer records calls without drawing. Headless simulation can omit it. Software rasterization is listed as a later extension.
- **Automatic order and downgrade.** `render/renderer-registry` and its matching tests check WebGPU, WebGL 2, Canvas 2D and SVG preference, diagnostic reports, cleanup on failure and exclusion of headless from automatic selection.
- **Explicit selection.** The same suite checks named failures without fallback. `render-webgpu/webgpu-renderer` reports `RENDERER_INITIALIZATION_FAILED` on missing adapter, device or canvas support.
- **Texture dimensions, formats and compression.** `RendererCapabilities` in `render/renderer` exposes `maxTextureSize`, `textureFormats` and `compressedTextureFormats`. Both backend suites include `texture-dimensions.test.ts` and `texture-compressed.test.ts`.
- **Sampling, floating targets and shader precision.** `webgl-renderer.test.ts` and `webgpu-renderer.test.ts` check reported device support. See also `multisample-target.test.ts` on WebGL and `wgpu-render-target.test.ts` on WebGPU.
- **Timestamps, storage buffers, compute and indirect commands.** The two GPU timer suites check feature gating. `render-webgpu/wgpu-compute` and `indirect-draw.test.ts` exercise device paths. WebGL 2 reports no storage, compute or indirect draw.
- **Uniform and binding limits, joint limits.** The GPU renderers populate `maxUniformBufferBytes`, `maxBindings` and `maximumSkinningJoints`. The uniform palette budget and the separate texture palette limit are checked in `render/skin-palette` and its tests.
- **Required and optional declarations.** `renderer-capabilities-declaration.test.ts` checks conflicts and missing capabilities. A missing report cannot satisfy a required capability.

### 63. Render Graph

- **Directed dependencies.** `render/render-graph` accepts inputs naming earlier passes. Its suite checks duplicates, missing dependencies, sampling hazards and removal. Scene, custom and effect passes compose the illustrated world, depth, shadow, transparent, text, effects, UI and final stages. The diagram is a possible graph.
- **Transient targets and lifetime.** `render/transient-pool` reuses compatible slots after the last consumer. See `transient-targets.test.ts` and the integration suite `render-graph-transient.test.ts`. Persistent targets retain their slot.
- **Barriers and transitions.** `RenderGraph.usageTransitions` tracks write and sample usage. WebGPU separates passes and allocates the required texture usage. WebGL 2 validates feedback without a native barrier API. See the backend transient pool suites.
- **Enablement and viewport pipelines.** `setPassEnabled` gates execution and each scene pass has independent views. The matching graph suite records actual render calls.
- **Visualization.** `RenderGraph.describe()` lists pass kind, inputs, target and enablement. A copy effect displays intermediate output. See `graph-effect.test.ts`.

### 64. Render Preparation and Submission

- **Traversal, visibility and item generation.** `render/render-list` walks nodes once, filters invisible subtrees and writes pooled items including geometry, matrix and material. See its tests. This keeps node traversal out of draw submission.
- **Layers and frustum culling.** `render/view-list` selects items per viewport. The integration suites `view-culling.test.ts` and `scene-layers.test.ts` exercise differing cameras and masks.
- **Occlusion culling.** `render/bounds-visibility` conservatively projects boxes. Both `render-webgl/bounds-visibility` and `render-webgpu/bounds-visibility` supply asynchronous queries. The `gpu-readback-check.ts` fixture checks depth-passing visibility and color preservation. Consumers choose when to use the returned visibility, since a previous frame can be stale.
- **Sorting, batching and instancing.** See §§65–66. WebGL and WebGPU consume derived lists and compatible runs, with backend-specific geometry and pipeline caches.
- **Encoding and submission.** `render-webgl/webgl-renderer` issues native draws. `render-webgpu/webgpu-renderer` encodes passes and submits command buffers. Matching tests record backend operations including submission counts.

### 65. Batching and Instancing

- **Sprites, compatible shapes and glyphs.** `render/batch` checks compatibility before merging runs. See `batch.test.ts`, integration `render-batching.test.ts`, `text-rendering.test.ts` and `webgpu-sprites-text.test.ts`. The matching browser probe is `batching.spec.ts`.
- **Instanced meshes.** `batch-instanced.test.ts` and `batched-mesh.test.ts` exercise grouping and per-instance data.
- **Material and pipeline sorting.** `groupRenderListByPipeline` in `render/render-list` applies compatibility keys. See §66 for paint-order constraints.
- **Atlas grouping.** `render/texture-atlas` and the two GPU batch atlas suites cover grouping and UV handling.
- **Staged storage.** `render-webgl/gl-batch` and `render-webgpu/wgpu-batch` reuse upload buffers. See `geometry-ring.test.ts` and `wgpu-staging.test.ts`.
- **Indirect submission where available.** `render-webgpu/wgpu-geometry` uses device draw arguments. `indirect-draw.test.ts` checks offsets and direct fallback. The baseline WebGL 2 path uses merged or instanced draws.
- **Transparency to users and diagnostics.** Enabling a batcher makes run selection automatic. `render/statistics` counts actual draws and instances. Batching remains opt-in to preserve the lightweight default configuration.

### 66. Ordering, Transparency, and Composition

- **Five sorting keys.** #1659 and #1680 apply layer, opaque/blended class, pipeline/material, depth and explicit order to perspective GPU view lists spanning multiple depths. Stencil writes, depth mode and explicit group boundaries retain priority. See `render/render-list` and `render/view-list` tests.
- **Painter order exception.** Flat lists, orthographic views and the 2D backends preserve authored order within each layer and pass. Reordering coplanar material runs can repaint fills over strokes. Explicit `sortRenderListByDepth` applies all keys.
- **Transparency limits and extension.** The [graph guide](../guides/materials-and-render-graph.md) explains the origin-depth approximation. Custom passes can supply alternate compositors. #1649 and #1661 add `weightedTransparencyPass` in `render/depth-composite`. Tests check layer permutations, opaque rejection and coverage. This opt-in CPU pass consumes supplied depth images. It cannot recover fragments discarded before input.
- **Depth prepass and explicit ordering.** Use a depth-writing, color-disabled material for the first pass and retain depth for later draws. `materials/material`, `materials.test.ts` and the GPU renderer tests cover write masks. Layer and drawable priorities are checked in `render-list.test.ts`.
- **Alpha tests and multisample coverage.** Both GPU renderers support alpha cutoffs and alpha-to-coverage on multisampled surfaces. See their renderer suites and `shadow-cutout.spec.ts`.
- **Alpha representation.** Material blending and texture upload expose straight and premultiplied policies. See `custom-blending.test.ts` and the backend texture tests.
- **UI and world geometry.** Later UI layers or viewports composite over the world. World-space 2D items use ordinary material depth state unless overridden. See `render/renderable` and integration `scene-layers.test.ts`.

### 67. Clipping, Masks, and Stencils

- **Rectangles and paths.** `render/scissor` intersects screen rectangles. A drawable path can write a clip plane in the stencil buffer. See `scissor.test.ts` and `clip-render-list.test.ts`.
- **Alpha and stencil.** Sprite cutoffs discard uncovered pixels. The remaining mask fragments write a stencil bit. See `render/clip`, `render-webgpu/wgpu-sprite`, integration `stencil-masking.test.ts` and the browser stencil probes.
- **Nesting, limits and UI overflow.** `clip.test.ts` checks accumulated bit tests, the eight-plane budget and diagnostic on refusal of a ninth clip. `ui/tests/panel.test.ts` covers UI clipping.
- **3D planes and section views.** `render/world-clipping` and `render/clipping-group` cut geometry and interpolate vertex data. `world-clipping.test.ts` and fixture `world-clipping-page.ts` cover moving cuts, color, depth, picking and shadows.

### 68. Lighting

- **Ambient and hemisphere.** `render/lights` collects the scene ambient term and hemisphere sky/ground colors. The matching tests cover both.
- **Directional, point and spot lights.** `scene/light` defines color, intensity, position or direction and cone controls. See integration `multi-light.test.ts` and `webgpu-lighting.test.ts`.
- **Rectangular area lights and units.** `RectAreaLight` specifies dimensions and linear radiance. See `scene/tests/rect-area-light.test.ts` and `light-power.test.ts` for area and power conventions. These tests do not establish calibrated display brightness.
- **Light layers.** `collectSceneLights` filters lights by mask in `render/lights`. See `lights.test.ts`.
- **Environment and image-based lighting.** `render/environment-light` and `render/prefilter-environment` cover environment sources and filtered radiance with matching suites.
- **Tone mapping and exposure.** `shader-tone-mapping.test.ts` covers six display curves and live exposure changes.
- **Many lights.** `render/clustered-lights` and `render/standard-light-clusters` provide the clustered path. See `clustered-lights.test.mjs` and both backend standard cluster suites.

### 69. Shadows

- **Directional and cascaded maps.** `scene/light` configures cascade count, split and range. `sun-cascades.test.mjs` and integration `shadows.test.ts` exercise camera-fitted slices.
- **Point and spot lights.** The same integration suite checks six point faces, one spot map and three sun cascades sharing a single atlas.
- **Resolution and atlas management.** `render/shadow-atlas` and `render/shadow-refresh` manage tile layout and refresh. See their matching tests.
- **Bias, normal bias and PCF.** The WebGL and WebGPU `shadow-bias.spec.ts` and `shadow-pcf.spec.ts` probes cover depth offset and filtering.
- **Transparent masks.** `render/render-list` snapshots cutout state. Browser tests `shadow-cutout.spec.ts` and `rig-shadow.spec.ts` cover material and skinning variants.
- **Contact extension.** #1651 and #1661 provide `contactShadowPass` in `render/depth-composite`. Its suite checks bias, thickness, coverage and bounded ray traversal. This screen-space CPU path accepts projected directional segments in orthographic views and only sees the front surface.

### 82. GPU Compute

- **Optional dispatch and named bindings.** `fourjs/compute-pass` maps named buffers to ordered descriptors and workgroups. See `compute-pass.test.ts` and `render/compute`. `supportsCompute` gates the optional path. Core drawing and physics work without compute.
- **Particles and image processing.** `wgpu-particle-simulation.test.ts` and `storage-textures.test.ts` exercise particle integration and storage image access.
- **Procedural geometry and physics preprocessing.** Writable compute buffers feed later vertex and indirect commands. See `skinning-compute.test.ts` and `gpu-sort.test.ts`. Physics preprocessing is an optional use of the generic dispatch API.
- **Cellular automata, fields, matrix operations and scientific visualization.** `render/compute-workloads` registers application kernels with storage resources. `wgpu-compute.test.ts` checks the dispatch interface. The listed applications do not prescribe individual built-in solvers.
- **Read-only stage use and bounds.** Browser fixtures `computed-storage-page.ts` and `cube-background-check.ts` cover reflected stages, clamped indexing and same-device compute-to-draw without CPU transfer. Vertex displacement and fragment shading can share one binding. WebGL 2 omits storage-dependent draws.
