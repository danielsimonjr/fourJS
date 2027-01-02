# @fourjs/render

## 0.5.0

### Minor Changes

- ed2da1b: Draw compatible shapes in one batch with per-instance transforms, visibility, picking and color. Support opt-in reuse of deleted numeric IDs in native batches and retain the existing increasing IDs by default.
- ed2da1b: Capture and sample cube faces through compatibility cameras and targets. Share native face unpacking and expose bounded synchronous WebGL readback.
- ed2da1b: Set the canvas drawing-buffer size, viewport and scissor independently on WebGL2 and WebGPU. Native `Viewport.scissor` clips clears and per-object draws while preserving camera projection and shader viewport dimensions.

  Use `EffectRenderPass.scissor` to limit output conversion to one pane and preserve earlier panes when changing exposure. WebGPU now honors destination rectangles for built-in effects as well as shader graphs.

- ed2da1b: Draw into volume and array texture slices, access individual mip levels and sample textures from typed material graphs on WebGL and WebGPU. Expose the native texture chain size calculation for bounded allocations.
- ed2da1b: Shade lines, dashes, points, sprites and shadow catchers with typed material nodes on WebGL and WebGPU. Support projected point centers, size attributes and camera-facing sprites with custom clip coordinates.
- ed2da1b: Attach and sample depth textures from 2D and cube render targets on WebGL or WebGPU. Toggle native depth sampling while preserving the color texture identity.
- ed2da1b: Expose instanced buffer geometry and geometry-driven attribute rates for custom vertex inputs. Honor draw counts and repeated instance attributes on WebGL2 and WebGPU.
- ed2da1b: Allow standard and physical materials to override scene lighting with their own environment map, intensity and rotation. Release GPU cube uploads when the source texture is disposed.

### Patch Changes

- 396846b: Release generated Gaussian splat footprints and materials on updates and disposal while preserving caller-supplied replacements.
- 53e2a9c: Reduce repeated work when loading models, filling paths and filtering environment maps.
- bfbf982: Reuse sample angles and weights across cube faces to speed up PMREM generation.
- Updated dependencies [3929d7f]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [53e2a9c]
- Updated dependencies [ed2da1b]
  - @fourjs/geometry@0.6.0
  - @fourjs/scene@0.4.0
  - @fourjs/math@0.4.0
  - @fourjs/materials@0.3.0
  - @fourjs/core@0.2.2

## 0.4.2

### Patch Changes

- Updated dependencies [5b7d2f5]
  - @fourjs/geometry@0.5.2

## 0.4.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/geometry@0.5.1
  - @fourjs/materials@0.2.3
  - @fourjs/math@0.3.1
  - @fourjs/scene@0.3.1

## 0.4.0

### Minor Changes

- 8dbf01c: Security review fixes for content that an application loads.

  - glTF and manifest references such as `\\host/x` or `" https://host/x"` no longer pass as relative. A backslash in a relative glTF URI resolves as `/`.
  - The glTF loader has two new limits: `maximumAccessorBytes` (default 16 × `maximumBytes`) for all accessor reads of one document and `maximumTextureBytes` (default 32 × `maximumDecodedBytes`) for all decoded textures. `Infinity` turns either off.
  - A TIFF's size budget covers all its tiles together. LUT, USDA and XML text is read in linear time. A ZIP entry cannot declare more than deflate can produce.
  - An animation track path cannot name `__proto__`, `constructor` or `prototype`. One `advance` walks at most 10,000 loop wraps of a clip.
  - Rapier, Box2D and PhysJS adapters check a snapshot before they replace the live world, and cap the per-step iteration counts a snapshot may set. A replay may declare at most `MAXIMUM_REPLAY_STEPS` steps. A soft body from a file is limited in particles and solver passes.
  - Renderer `resize` throws a `RangeError` for a non-finite size and clamps the buffer edge to `MAXIMUM_SURFACE_DIMENSION`. Shader programs and pipelines that no live shader graph uses are released. Shader snippet expressions are limited to 256 nesting levels and 1024 operands.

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

- dea2ce0: Refresh batch uploads when geometry changes at the same version. Preserve the screen fallback across skipped effects and return transient targets after pass removal or incomplete compilation. Respect outline options and camera tiles, and refresh reflection, denoising and ambient occlusion settings when inputs change.
- 89e52d9: RenderTarget rejects dimensions above 16,384 texels on creation and resize. AssetManager uses the configured text decoder for worker responses.
- Updated dependencies [89e52d9]
- Updated dependencies [4699504]
- Updated dependencies [d07084d]
- Updated dependencies [4734b27]
- Updated dependencies [654e54c]
- Updated dependencies [9868dad]
- Updated dependencies [fa21a21]
- Updated dependencies [44b8847]
- Updated dependencies [075fa77]
- Updated dependencies [1ca3ec0]
- Updated dependencies [8dbf01c]
- Updated dependencies [cd754e0]
- Updated dependencies [dea2ce0]
- Updated dependencies [5cb4989]
  - @fourjs/geometry@0.5.0
  - @fourjs/scene@0.3.0
  - @fourjs/materials@0.2.2
  - @fourjs/core@0.2.1

## 0.3.4

### Patch Changes

- Updated dependencies [4fdcda6]
  - @fourjs/geometry@0.4.1

## 0.3.3

### Patch Changes

- fefa8df: Validate transient graph inputs against their actual producers. Select sprite sheet cells from normalized age. Add offline audio attenuation, guard suspended contexts and clean up failed audio and XR setup.
- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/geometry@0.4.0
  - @fourjs/core@0.2.0
  - @fourjs/materials@0.2.1
  - @fourjs/scene@0.2.1

## 0.3.1

### Patch Changes

- Updated dependencies [925e39c]
  - @fourjs/geometry@0.3.0

## 0.3.0

### Minor Changes

- 15a5021: Compile compatible static draws once with `compileStaticBatch`. Cache environment filter samples and avoid redundant layout writes.

## 0.2.0

### Minor Changes

- 9c289c0: Accumulate diffuse lighting from multiple visible hemisphere emitters with independent orientations.
- 420afc2: Support sheared and non-uniformly scaled volumes in emission mode on WebGL2 and WebGPU.
- dab3949: Accept registered physics world options, managed input and GPU context preferences in Application. Add typed wheel, double-click, gamepad and two-pointer events for scene nodes.
  Add indexed scene snapshots, an oblique camera, viewport depth clears and expanded accessibility state.
- 87e6418: Preserve authored depth conventions during lens rebuilds and stereo or planar captures. Allow array-camera viewports to share a culling frustum while retaining per-eye projection and layers.
- 88b478f: Upload changed layers of CPU-backed ArrayTexture resources independently on WebGL 2 and WebGPU.
- a6ff13b: Add animated atmospheric cloud banks with adjustable coverage, density, elevation, drift and solar-disc occlusion.
- 7fae5cc: Bake adjustable atmospheric daylight, twilight and a solar disc into live HDR background and lighting cubes.
- b38af71: Upload and sample authored block-compressed cube faces and mip levels on WebGL2 and WebGPU.
- f5ee5a3: Render backlit dielectric surfaces with independently textured diffuse transmission and preserve KHR_materials_diffuse_transmission through glTF import and GLB export.
- 065e6f6: Capture rigid batch velocity using stable per-instance history and camera ordering.
- 632fdba: Add a 41-sample camera-aware bokeh effect with signed defocus and four aperture ring scales.
- 1f02aa4: Sample application-owned 2D textures using `importWebglTexture` or `importWebgpuTexture`. The wrapper checks its originating context or device and leaves allocation, pixel updates, and destruction to the caller.
- faf907d: Expose r187's BSDF family as graph helpers — `BRDF_GGX` with its isotropic and
  anisotropic branches, `BRDF_Lambert`, `BRDF_Sheen`, `D_GGX`,
  `D_GGX_Anisotropic`, `F_Schlick`, `Schlick_to_F0`, the two Smith visibility
  terms, `DFGLUT`, `getGeometryRoughness` and `getRoughness` — and ship r187's
  16×16 RG16F DFG table as `GGX_DFG_LUT_HALVES` / `ggxDfgLutBytes()`.
- 2538455: Render cube-map backgrounds through each viewport's camera while preserving the scene's foreground depth ordering. Assign a six-face Texture with setCubeBackground(scene, texture).
- f6f1f5e: Add camera-facing textured sprites with anchored screen rotation, perspective scaling, and matching CPU and GPU picking.
- 8977dbc: Bind live camera transforms, projection, clipping planes and viewport state to surface shaders. Preserve each WebGPU graph's named uniform bindings when multiple graphs share compiled shader code.
- 951ab1f: Present floating-point scenes with Cineon filmic and Khronos PBR Neutral tone mapping on WebGL and WebGPU.
- d09c278: Support homogeneous clip-space vertex outputs and camera-facing billboards with world-space center overrides and independent axis tracking.
- f5e13c8: Add a clustered Lambert surface with per-fragment point and spot light assignment on WebGL and WebGPU.
- 09cf246: Assign point and spot lights to a camera-relative 3D grid with logarithmic depth slices.
- 074af67: Enable per-view clustered overflow lights on Standard materials, including point and spot radiometry in the native physical shading pipeline.
- 7d228e3: Grade scenes with loaded 3D LUTs. Both GPU backends interpolate the table in its authored domain, preserve alpha and support adjustable intensity.
- e9bffd0: Add RGBA opacity scaling to copy and blend effects and visualize red-channel or packed shadow depth in either depth convention.
- 413fe64: Sample block-compressed 2D array textures with independent layers and authored mip levels.
- 05280d1: Copy external textures into individual compute generations and export GPU results without advancing the simulation.
- c51a19c: Run dependent RGBA texture computations on WebGL2 and WebGPU with synchronized ping-pong targets.
- a9cad28: Connect the live color grading inspector to an existing render graph effect pass and restore its original rendering when bypassed or disconnected.
- 7b714e9: Add a contrast-adaptive sharpening screen effect with adjustable attenuation, optional noise reduction and preserved alpha.
- a54be4e: Copy CPU texture descriptors and mip chains, clone render-target attachments, and clone live video or decoded-frame textures with independent capture state.
- 0a0b9cc: Compose rendered scenes with an RGBA crossfade or a hard- or soft-edged texture mask.
- 71054f7: Support per-root intensity, Euler rotation and blurriness for cube backgrounds on both GPU backends.
- b3d89fb: Capture independent cube mip levels in RGBA8 or half-float and apply the cube camera's layer mask to every face.

  Build off-center perspective projections directly in the native clip-depth convention with Matrix4.setPerspectiveFrustum.

- 4525575: Capture the scene from six directions into a reusable RGBA8 cube texture on WebGL 2 and WebGPU.
- 67dafde: Project native linear HDR cube faces and CPU-backed cube textures into diffuse spherical harmonics coefficients.
- 3e0be1b: Add custom material blending with independent color and alpha equations, factors, and a dynamic RGBA constant on WebGL2 and WebGPU.
- 378df9b: Fit directional shadow cascades to asymmetric camera frusta, support authored split distances, and blend adjacent cascades and the far shadow boundary on WebGL and WebGPU.
- 68bf477: Add DecodedImageSource for bounded, copied or borrowed RGBA8 input to CanvasTexture. Regional invalidations now follow the source row order before conversion into texture coordinates.
- d70e6ef: Accept decoded WebCodecs frames as restorable textures.
- e08331d: Depth-test scalar volume projections against opaque scene geometry, preserving color and depth on empty rays.
- b61073a: Add opt-in weighted transparency and screen-space contact-shadow passes for CPU depth images.
- 2aef0a7: Add configurable depth-limited RGBA blur and fragment coverage for screen graphs on both native GPU backends.
- 875870d: Add camera depth-of-field post-processing and nearest-sampled scene-depth inputs to native screen graphs.
- 32391b8: Add a screen-space reflection graph pass that traces visible geometry using scene color, depth and optional view-space normals on WebGL2 and WebGPU.
- 225d9ff: Support dielectric specular tint, strength and maps in glTF import, GLB export and both native GPU renderers.
- 51c6f52: Add diffuse spherical harmonics light probes to scenes. Both GPU backends evaluate the probe against world-space surface normals, and scene documents preserve the coefficients and intensity.
- 6802baf: Add a frame-scheduled digital glitch pass with displacement bands, RGB separation, snow and caller-seeded randomness.
- 187bce1: Add arbitrary one-dimensional convolution, Gaussian kernel construction and nine-tap horizontal and vertical blur effects.
- 26f3fcd: Apply FXAA to a scene color target with a native full-screen effect on WebGL 2 or WebGPU.
- 44f78c6: Render anisotropic GGX highlights and import and export glTF KHR_materials_anisotropy factors, direction maps and rotations.
- e58eb4d: Sample directional shadow visibility in native surface node graphs. Sunlit water receives shadows on its scattering and diffuse lighting while preserving reflected light.
- 4572332: Add DotScreenPass and FilmPass screen effects with animated grain, grayscale conversion, pixel-sized halftones and source alpha preservation.
- ef24b1b: Support per-object depth overrides in color and picking passes and preserve them in scene documents.
- 8977dbc: Read the live rendered model or an explicit scene node's transforms, world-space radius, and per-camera matrices in surface shader uniforms. Interpolate mesh positions and directions in local, world, view and clip coordinates. Read flat, smooth and authored mesh normals in view and world space and transform them with an inverse-transpose normal matrix. Access the original tangent attribute and its handedness, and read mesh tangents and bitangents in local, view and world space.
- c4015b0: Sample painted drawable HTML children as native textures. Each element updates on its own canvas paint events, supports resize and mipmaps, and retains caller-owned DOM and event listeners when disposed.
- f9008d0: Edit and reorder color grading stages in the diagnostics inspector. Floating-point LUT effects can now replace their samples while retaining the same graph and texture.
- 6a06c31: §46 post-processing inclusion: `EffectRenderPass.inclusionMask` lets a render graph skip a full-screen effect unless the sampled scene pass drew content on a matching layer bit.
- 79b80d1: Light standard materials with six-face cube maps using setEnvironmentLight. Both GPU backends support diffuse illumination and roughness-dependent specular reflection independently of the background.
- e9e1a6b: Sample native BC1–BC6H, ETC2 RGB and punch-through alpha, signed and unsigned EAC, and ASTC 6×6 textures. Native KTX2 import preserves their integer, signed and HDR storage and authored mip chains.
- 5e68046: Render independent fixed or cascaded shadow maps for secondary directional lights. WebGL applications without a registered caster pipeline omit atlas construction and cascade fitting from their lighting collector.
- c9bcb12: Add AgX, ACES filmic and clamped linear output operators on WebGL2 and WebGPU. The existing aces operator retains its Narkowicz fit.
- 75b286f: Generate a flake normal map on a host canvas with a caller-supplied random source.
- 412ca72: Allow flake normal maps to use the default random source while retaining deterministic seeded generation.
- 6ab6dcb: Add axis-selective tilt shift and radial focus screen effects on WebGL and WebGPU.
- 37d1f40: Add pooled multi-camera frustum queries for native renderables, sprites and world-space bounds, and plane assignment and copying for individual frusta.
- 510b851: Add configurable full-resolution Gaussian bloom with alpha-weighted additive composition.
- 7459e1f: Rasterize projected anisotropic Gaussians with depth-ordered alpha blending into a native texture source.
- 88d2f6b: Decode KHR_gaussian_splatting point primitives with full floating-point harmonics, then instantiate them as camera-dependent native Gaussian meshes.
- 2645d42: Preserve double-sided glTF materials on scene import and export, and honor material sides in triangle-ray and GPU ID picking, including reflected geometry.
- b275866: Dispatch compute work from GPU-written argument buffers and validate device ownership and byte ranges before submission.
- 9e14d83: Draw depth-sorted anisotropic Gaussian splats in the mesh rendering pipelines.
- 58f2367: Clip mesh subtrees with inherited world or local planes, matching GPU picking and depth, with independent shadow clipping.
- aa86b77: Add inherited group draw ordering to scene traversal, material sections and static batching. The optimizer keeps groups independently editable by default and can combine rigid groups at the same priority with `toBatchedMesh({ groupOrder: "static" })`. Preserve authored and inherited group orders through Three.js ObjectLoader JSON, native scene files and scene copies.
- 1f8a1ca: Query conservative world-space box visibility against rendered depth using asynchronous WebGL2 and WebGPU hardware occlusion queries.
- 724dc3e: Render linear HDR scenes to half-float targets and present them using exposure, Reinhard or ACES fitted tone mapping with sRGB encoding.
- d159d8d: Add ground-truth ambient occlusion with angular horizon integration, world or screen-space radii, clip bounds, bilateral Poisson denoising and diagnostic outputs on WebGL2 and WebGPU.
- a86cb3a: Apply full-resolution IES angular photometry to spotlights on WebGL2 and WebGPU, including asymmetric emission, emitter roll, distance attenuation and cast shadows.
- e01bf57: Add Sobel and Frei-Chen screen-space image edge detection.
- 9ad26b7: Preserve independent signed tangent-space X and Y scales on standard and physical material normal maps, including clearcoat, across Three material import and both GPU renderers. glTF normal textures require equal axis magnitudes.
- 571bf8f: Support independent sampler addressing along texture axes and preserve glTF wrapS and wrapT.
- 7a843da: Support adjustable shadow intensity per directional, point and spot light, including imported Three scenes and native scene documents.
- 02afaed: Clear selected color, depth and stencil attachments of native render targets independently.
- 987525a: Allow lights to freeze their shadow maps and request one refresh while other lights continue updating their own atlas tiles.
- 766a6d1: Inspect resource memory, frame rate and nested CPU/GPU timings. Expose the portion of texture memory used by render target attachments.
- a9cad28: Save and restore editable grading projects with their curves, imported tables, LUT resolution and renderer output controls. Resizing a floating-point LUT retains its bound effect and texture.
- ee3ed12: Apply per-instance matrices, normal transforms, colors and motion history to surface graphs, including data selected per mesh.
- b5bd0ef: Read, sum and search signed and unsigned integer storage buffers in WebGPU node materials. CPU arrays preserve all 32 bits and three-component vectors use the same layout as WGSL compute buffers.
- 7d26fb6: Add signed and unsigned RGBA8 texture storage and exact pixel-coordinate loads in native surface shader graphs.
- 7f1cb98: Render view-dependent mesh outlines from expanded back faces, including per-group ink styles and active morph and skeleton poses. Surface shader graphs can read the current model-to-clip transform.
- 822b685: Render thin-film iridescence with independent strength and thickness maps, and round-trip KHR_materials_iridescence in glTF scenes.
- 557c08d: Prefilter sRGB and linear RGBA8 cube textures into HDR environment radiance levels.
- fad9ac2: Select level-of-detail subtrees independently for each camera. Nested LOD groups support interpolated world transforms, CPU and GPU picking, and shared shadow maps.
- 3060da8: Render cell-centered spherical harmonic probe grids on Lambert and Standard materials in WebGL2 and WebGPU.
- bb4b754: Add transformed spherical harmonic probe grids, trilinear irradiance queries and a helper that displays the directional lighting at each probe.
- 732ceef: Add the r187 lighting-node constructor mirror for explicit lighting contexts:
  `lights()` builds a `LightsNode` over an explicit light array, and
  `shaderLightingContext()` evaluates it the way r187's `LightingContextNode` and
  `LightsNode.setup` do — per-light `PointLightNode` radiance and
  `getDistanceAttenuation` falloff over `ShaderLightBindings`-bound lights, the
  `ShaderAONode` / `ShaderIrradianceNode` material lightings under the
  `ShaderLightingNode` base contract, a `LightingModel`-shaped direct and
  indirect pair, and the `LightsNode.setup` backdrop blend with and without an
  alpha. `ShaderLightBindings` gains the `color`, `range` and `decay` live
  members. Both GPU backends match r187's named constructors texel for texel in
  the new lighting-node fixture against an independent CPU oracle, and the host
  package checks construct each r187 class through the named `three/tsl` import
  and assert its constructor contract against the mirror.
- 8977dbc: Bind live object properties, scene metadata, renderer settings and textures to shared node materials per draw.
- 4052414: Edit individual marching cubes samples and refresh an existing mesh as the isosurface grows, shrinks or disappears. Scene ray queries return per-splat ellipsoid intersections independently of the projected Gaussian mesh.
- 8dd05c5: Project live HTML texture elements onto mesh bounds and deliver texture-coordinate pointer and XR hits on interactive mesh groups.
- 16ebef8: Evaluate procedural wood grain in local 3D coordinates at each PBR fragment, with live camera-distance filtering and adjustable species, transform, and finish.
- 61c44da: Bake irradiance volumes from live HDR scene captures, with ranged updates and additional full-grid bounce passes.
- 8977dbc: Refresh indexed shader uniform arrays from live application and scene-object properties on each draw.
- e10ab51: Add a luminance high-pass graph effect with a smooth transition and configurable fallback RGBA.
- 0c4f4c1: Lit and unlit materials now accept a shadow-only `alphaCutoff` for their base map.
  Both GPU backends also project masked sprite quads with their atlas UVs.
  `alphaToCoverage` uses the r187 shadow threshold of 0.5. Sprites without
  a mask remain excluded from the shadow pass.
- 8a0488a: Support live per-material visibility, including shared materials, individual mesh groups and Three material JSON.
- b87d30d: Clip mesh draws against world-space material planes with union or intersection semantics across color, depth, shadows and picking.
- eab9b0f: Read render time and frame numbers in unlit MaterialX graphs, derive tangent-space normals from scalar heights and UVs, and decode sRGB image inputs in linear Rec. 709 documents.
- 7f512dd: Add depth-of-field filtering with a per-pixel bias on mipmapped color textures.
- fd5a55b: Snapshot local mesh positions and normals after morphing and skinning. Keep morphs active on a mesh whose skeleton has no vertex joint streams.
- ee3ed12: Import RGB and RGBA morph targets and blend vertex positions, normals and colors with live mesh or per-instance weights in surface shaders.
- 5e17d9d: Capture morph and skeletal vertex velocities with independent pose history for each view.
- 8d51613: Write independent fragment outputs into multiple native color render targets in one WebGL 2 or WebGPU draw.
- 3ce3afd: Add five-level Gaussian HDR bloom with independent scale tints, threshold, strength and radius controls.
- 15942f9: Bind typed vertex and instance attributes to surface shader graphs on WebGL and WebGPU, including normalized integer data and versioned updates.
- c70b135: Add temporal afterimage compositing with per-channel decay, independent GPU history, reset and automatic resizing.
- e8accc7: Draw indexed and non-indexed geometry intervals with public material groups and per-mesh material arrays.
- d69eb39: Add typed integer constants and packing operations for half, normalized and signed or unsigned byte lanes, including packed dot products on both backends.
- b960a70: Add world-space planar mesh shadows for directional and point lights, including morphed or skinned caster geometry and stencil-controlled overlap.
- 51c7e5e: Add indexed point clouds with perspective or fixed sizing, textured vertex colors and alpha-tested ID picking on both native backends.
- fc57d68: Add projected lens-flare elements with camera-relative placement, viewport clipping and sampled GPU depth occlusion.
- ee3ed12: Deform node material vertex inputs with the active skeleton and track prior vertex poses for motion vectors. Add a WebGPU compute skinning pass with reusable storage output.
- 42b4657: Support native R8 and RG8 normalized byte textures, partial uploads, mips and slice operations. Atlas pages, CPU alpha picking, cube light probes and material image export preserve sampler channel defaults.
- f494ffb: Reconstruct Three.js BatchedMesh scene records with sparse handles, full-precision transforms, per-instance RGBA, visible draw ranges and per-camera frustum selection.
- 8977dbc: Resolve named shader vertex and instance streams from each drawn object. WebGPU preserves separate stream versions when a buffer changes between encoded draws.
- 1d5897c: Add native multisampled offscreen render targets with color resolve on WebGL 2 and WebGPU, including mixed-format color attachments, effects, cube capture, mip and layer writes, and resolved readback.
- 4b67899: Support optical bokeh apertures beyond 40 gathers with an ordered floating-point accumulation pass chain.
- 22d41bc: Add thin-lens and manual optical bokeh, autofocus, aperture sampling, and view-depth visualization.
- 225d9ff: Render dielectric absorption with green-channel thickness maps and preserve KHR_materials_volume through glTF import and GLB export.
- 5ec02a6: Submit ordered compute kernels in a single WebGPU command buffer, including GPU-written indirect dispatches.
- c3b3c1b: Blend double-sided transparent triangles in back-to-front face order on WebGL and WebGPU, with a forceSinglePass option for flat surfaces.
- 60f6997: Add the r187 `nodes/display` pass constructors as native helpers: `PassNode`
  with `COLOR` and `DEPTH` scopes, the `pass`, `depthPass` and `passTexture`
  factories, and `toonOutlinePass` / `ToonOutlinePassNode`, which paint an
  inverse-hull silhouette behind meshes shaded by `ToonMaterial` or
  `createToonShaderMaterial`. `createToonShaderMaterial` materials are now
  recognised through `isToonShaderMaterial`.
- 88068a6: Add triangulateFringe and optional Shape2D fringeWidth for antialiased fills using a transparent vertex-colour material.
- 9601ff2: Batch different rigid meshes into one indexed draw per camera, with stable shape and instance handles, independently mutable transforms, visibility, primitive ranges and view-specific sorting.
- cb5f8b3: Expose geometry-adjusted surface roughness, clearcoat roughness and the anisotropic shading frame in material graphs.
- 225d9ff: Render screen-space physical transmission on WebGL and WebGPU and exchange its factors and textures through glTF.
- e2e6189: Add viewport-relative rectangular GPU picking and retain the originating frame's candidate IDs during asynchronous point and region reads.
- 4bf9118: Added `PmremGenerator` and `createPmremCube`, the native counterpart of the `PMREMGenerator` class `three/tsl` exports. The generator captures a scene through the cube render target and prefilters its six faces with r187's VNDF GGX arithmetic — importance sampling for the sharp levels, a source-mip integration for the three roughest — and publishes a cube texture whose level 0 is the unfiltered capture and whose `radianceMips` hold the rough levels, continuing to the 1×1 faces because a fourJS cube chain must reach them.
- ee3ed12: Read coordinates inside one-pixel point primitives and shade sized PointCloud sprites with a surface shader graph.
- 35716f4: Add an independent RGB Poisson denoising compositor pass with luminance, view-space depth and normal guides.
- cae2745: Bake roughness-prefiltered HDR environment cubes and sample their GGX radiance levels on WebGL 2 and WebGPU.
- 9d59d01: Bake a progressive UV1 irradiance atlas for static meshes from a world-space lighting callback and optional direct emitters.
- 3f6e4d3: Project RGB spotlight images with nearest or bilinear sampling, sRGB decoding and per-light optics on both native GPU backends. Round-trip image references in native and Three scene documents.
- 9b68795: Support authored point and spot attenuation with configurable decay, smooth cutoff and spot penumbra, including lights imported from Three.js Object JSON.
- 556a8ac: Added `QuadMesh` and `CubeRenderTarget`, the fullscreen-triangle and cube-capture primitives of the r187 `renderers/common` family. `QuadMesh` draws r187's fullscreen triangle attribute data through a per-instance orthographic camera into an explicit render target; `CubeRenderTarget(size)` captures a scene into six faces in GL cube face order and publishes a cube texture, refusing non-positive sizes and incomplete readbacks.
- bd578b4: Use BundleGroup to reuse eligible WebGPU unlit draws with live transforms and colors. Preserve the group across scene copies and document round trips. Choose explicit depth predicates in nearest planar and cube shadow graphs.
- 7ea7f88: Preserve untextured physical layers, blend state and vertex usage hints in Three Object JSON. Import signed and unsigned integer byte textures and premultiplied blending on basic materials. Support explicit WebGL2 allocation hints, flat and centroid graph interpolation, and correct WebGPU render pass end timestamps.
- 9bb8d2d: Upload linear RGBA16F textures and create filterable HDR environment cubes from float panorama samples.
- 14fb2da: Render one-sided rectangular area lights on Lambertian and physically based materials, with world-space transforms and scene serialization.
- 99938b6: Render rectangular spotlight footprints with lens aspect and penumbra and preserve their settings in native scene documents.
- 169b231: Expose ordered before- and after-execution callbacks on render graphs.
- 9ec09ee: Render screen shader graphs into reusable textures with fixed or scaled dimensions and explicit cache invalidation.
- 5af729d: Render ordinary scenes and copy MRT outputs into selected color texture array layers and volume mip slices, with native readback on both GPU backends.
- 760d6fe: Add the host renderer utilities r187 keeps in `src/renderers/common/`:
  `Color4` (four linear-light components, alpha defaulting to one), `ChainMap`
  (weak, object-keyed paths), `RendererBlendMode` (a mode plus blend factors),
  `InspectorBase` (lifecycle and typed `dispose` event) and the frozen
  `rendererUtils` namespace of save/reset/restore helpers for a renderer and a
  scene. The state helpers take a structural `RenderStateHost`, so any fourJS
  `Renderer` is assignable and a backend reports only the members it can.
- aa86b77: Inspect retained geometry, sampled texture and render-target counts for one WebGL2 or WebGPU renderer. MemoryInspector displays allocated target color bytes, including multisampling and the resolve image. Preparing a disposed texture now releases its stale upload on either backend.
- 49407c5: Refresh a caller-owned cube texture when prefiltering an environment.
- eb72dc6: Support reversed zero-to-one camera projections for picking, culling, frustum guides, wide lines, planar reflections, and CPU Gaussian projection.
- 162fdef: Add an RGB halftone graph chain with five mark shapes, independent screen rotations, scattered cell sampling, five blend modes, greyscale and bypass.
- 193a32f: Capture signed per-pixel screen-space velocity from rigid mesh and camera transforms.
- d06a557: Add native EON diffuse reflection with independently transformed roughness textures on both GPU renderers and glTF import and export through KHR_materials_diffuse_roughness.
- 9b42307: Add scalable ambient obscurance with randomized spiral samples, camera-space guides and separable depth-limited Gaussian filtering.
- 4bafe52: Project native scalar volume textures into render targets using maximum intensity or gradient-lit isosurfaces on WebGL2 and WebGPU.
- 8977dbc: Read live scene background intensity, blurriness and rotation in surface shaders. Preserve untextured background levels during scene import, cloning and serialization.
- 841489e: Author named linear and exponential fog, clone their parameters, and serialize them in Three scene JSON format.
- 5e636bc: Select native mesh subtrees and identify individual sparse batch and imported instance handles inside a drag rectangle.
- 2edbb85: Expose word spacing and vertical alignment on Text and Label. Preserve these controls, wrapping widths, sprite frames and UV transforms across scene reloads.
- 2729700: Schedule node-material callbacks per draw, render or animation frame on WebGL2 and WebGPU, with independent before, update and after phases and elapsed and delta times in seconds.
- 32d1d97: Add object, render, frame and manually refreshed uniform groups to node material draws. Application steps and standalone multi-pass frames now provide a shared frame boundary for scheduled uniforms.
- 695ebd3: Add scoped and inverse masking for fullscreen effect sequences, preserving color across buffer swaps and restoring full-frame processing when cleared.
- e0b1aed: Support draw-range and material-group scoped snapshots of morphed and skinned vertex streams.
- ff13d2e: Add a depth-derived screen-space ambient occlusion pass for perspective and orthographic camera views.
- 227367b: Sample a screen graph's depth attachment with nearest or bilinear-filtered depth comparisons on both native backends.
- bba247c: Gather diffuse voxel irradiance and ambient visibility at visible scene pixels from camera depth and optional view normals.
- 68668b8: Add vignette, mirror, and kaleidoscope screen effects on WebGL and WebGPU.
- 7b5a70e: Add a screen-space motion blur pass for signed per-pixel velocity fields.
- 3d4f60d: Apply scalar or RGB shadow transmission to one directional, spot or point light in a classic material graph. The binding follows the light across changes in scene order, viewport layers and shadow atlas allocation.
- 8b5f618: Build composable bloom passes with luminance thresholding, separable blur and alpha-preserving additive composition.
- ee3ed12: Expose per-instance batch color, stable unsigned draw ID and authored tangent to node material shaders. Preserve named vertex streams across camera-specific batch sorting.
- 0f3ddde: Count set bits, leading zeros, and trailing zeros in signed and unsigned scalar and vector shader expressions on WebGL2 and WebGPU.
- 8977dbc: Read live light positions, targets and shadow projections in surface shaders for point, spot and directional lights.
- 8977dbc: Read a material’s refraction ratio, effective environment intensity and inverse environment rotation in surface shaders. Preserve scene environment strength when a lighting texture is absent.
- 8977dbc: Expose live physical and classic material factors, texture channels and shading normals to shader graphs.
- be526b1: Run material callbacks around visible node-material draws on both GPU renderers, with per-frame, per-view and per-object updates.
- 8977dbc: Compute shader motion vectors from previous camera, model and vertex positions, with an optional unjittered projection.
- 8977dbc: Expose typed vertex and instance buffer fields, matrix columns and indexed vertex colors in shader graphs. Missing color sets resolve to opaque white.
- 43f41c7: Snapshot a `StandardMaterial` caster's §69 shadow-mask cutoff onto the render
  item (`ShadowCutout`) and consume it in the WebGL2 caster pass: the depth-pass
  alpha test is the material's `alphaCutoff`, or r187's fixed 0.5 approximation
  of `alphaToCoverage` (which overrides an explicit cutoff, as r187's
  `WebGLShadowMap` overrides `material.alphaTest` when copying it onto the shadow
  depth material). r187's cloned depth material keeps opacity 1, so the caster
  pass multiplies map alpha by the constant 1 rather than a snapshotted surface
  factor. A fragment whose map alpha sits below the test now writes no shadow
  depth, so the receiver texel under the hole stays lit; a caster with no test
  still writes the whole silhouette. The new browser fixture compares the
  cut-out, above-test, opaque-control and no-test rows against r187's
  `WebGLRenderer` and a CPU expectation with bias 0.
- 0c2f150: Display live shadow-map depth for a selected light, cascade or point-light face in a destination rectangle on WebGL and WebGPU.
- 760aa3f: Add `shaderShadowNode`, the native mirror of r187's `shadow(light, shadow)` and
  `pointShadow(light, shadow)` shadow-node constructors (light first): the bound
  light's shadow-visibility node for a surface graph, evaluated from the engine's
  own shadow map, with the fragment's world position as the default lookup
  (r187's `shadowPositionWorld` assignment in `ShadowBaseNode.setupShadowPosition`)
  and an optional explicit position operand mirroring r187's
  `receivedShadowPositionNode` displaced lookup. Both GPU backends match r187's
  named constructors texel for texel in the new shadow-node fixture against an
  independent CPU oracle of the compare and point-depth semantics, and the host
  package checks pin the constructors' argument order, stored records and class
  relationships through the named `three/tsl` imports.
- 6b87df9: Expose the world-space frustum, view-projection matrix and atlas viewport of individual collected shadow views.
- bda2ca1: Light furnished glazing with the active scene's cube environment, and sample baked masonry soot and pane dust in world space as towers move.
- 747ece9: Add SMAA 1x medium with local-contrast edge detection, bidirectional searches using the reference area and search textures, and a gamma-correct neighborhood resolve.
- 7d28ca4: Scale the direct solar disc continuously in native atmospheric skies while preserving scattering and cloud attenuation.
- ef529cd: Update selected compressed array layers across their authored mip chain on WebGL2 and WebGPU while retaining unchanged layers.
- 7f802a3: Render one to 32 fresh subpixel views per frame with spatial supersampling, optional unbiased weights, and support for camera tiles.
- ae4b93b: Support spatial hold-frame supersampling and switching between fresh spatial frames and progressive temporal accumulation.
- 3af90e7: Support angular Gaussian preblur on captured radiance before roughness filtering.
- 19c2f6e: Shade Gaussian splats using view-dependent RGB spherical harmonics in CPU and GPU renders.
- 4689a3c: Set focus and aspect on spotlight shadow cameras, including authored rectangular maps and changing light ranges.
- f277544: Render sprite alpha cutoffs and object-space hashed transparency on both GPU backends and restore these settings from Three.js SpriteMaterial JSON.
- 5a28e4b: Add physical-pixel sizing and cylindrical orientation to CameraFacingSprite. NineSliceSprite preserves texel borders across resizes. NormalMappedSprite uses the lit standard pipeline for world-space quads. Canvas 2D now passes drawing dimensions to view-dependent geometry.
- 8077076: Add baked RGB irradiance light maps to StandardMaterial with independent UV selection, intensity and native WebGL2/WebGPU sampling.
- 01f83c0: Add full-frame red/cyan anaglyph composition and row-interleaved parallax-barrier display passes for native stereo cameras.
- 44b3317: Compute world-space subtree bounds from cached geometry boxes or posed vertices, including batched instances and GPU-skinned or morphed meshes.
- 55990c8: Report effective canvas antialiasing separately from offscreen multisampling. Preserve WebGPU canvas dimensions across device recovery and validate raster source dimensions even on clean updates.
- 4e3155b: Import and export glTF tangent morph targets and apply weighted tangent directions before skinning. Standard materials now render position, normal and tangent morphs consistently on WebGL and WebGPU.
- 6885b7f: Add a texture overlay effect with premultiplied source-over blending and full-opacity replacement.
- f71b130: Copy rectangular or layered GPU texture regions between explicit source and destination mip levels.
- 3ce73d9: Copy source texture mip regions directly into single-sample render targets on both GPU backends.
- 006d454: Import textured Three Object JSON scene backgrounds and environment lighting, including cube and panorama sources, screen UV transforms, and independently oriented cube lighting on WebGL and WebGPU.
- f3ed3c1: Import Three.js Sprite and SpriteMaterial JSON as native camera-facing sprites, including texture transforms, tint, authored centers, screen rotation and distance attenuation.
- b6daf78: Add front, back and double-sided triangle materials with reflected winding, two-sided lighting and independent shadow caster sides. Triangle materials now default to front-sided.
- e880317: Add scene-selectable variance shadow filtering with adjustable radius, variance floor and light bleed suppression on both native rendering backends.
- e618f35: Use camera zoom and independent hysteresis bands for scene LOD selection in rendering and picking. Support explicit per-camera updates and threshold-based level removal.
- 0f0c456: Add camera-depth scene fog to WebGL and WebGPU. Choose a linear range or an exponential-squared density to blend mesh, sprite and particle colors into a linear RGB fog color.
- 49c4c10: Share raster viewport resolution between rendering, capture and picking. Adjacent normalized views meet at the same pixel on odd-sized targets, and a failed pick update invalidates earlier results.
- 2c1aaf9: Add an emission–absorption march to the scalar volume pass: `mode: "emission"` marches the camera-to-exit ray in an authored `steps` count (1–887) with a per-channel `scattering` tint multiplying the sampled field into both the per-step attenuation and the emission, accumulated back to front exactly as r187's volumetric lighting model does. `steps` and `scattering` are refused outside emission mode, `steps` must be an integer in range, and emission marching requires a uniformly scaled similarity `matrixWorld` (general affine is a recorded follow-up). The WebGL2 and WebGPU scalar-volume shaders now pack eleven uniform `vec4`s (the step count, the voxel world scale and the camera position in voxel space join the existing block).
- ca3eeda: Cache diffuse indirect voxel radiance and expose stratified world-space cone gathering.
- d605b10: Inspect voxel radiance and axis opacity at a selected mip along visible camera rays.
- 45d6799: Capture renderer shadow maps and sample them while injecting directional, point and spot lights into scene voxel fields.
- c9cff1a: Enable WebGL2 reversed camera depth through EXT_clip_control, with floating-point offscreen depth, matching GPU picking, forward shadow maps and fallback on unsupported contexts.
- 2c6b769: Copy rectangular regions of resolved WebGPU render targets into authored 2D texture mips.
- 55dfb53: Support reversed camera depth on WebGPU, including GPU picking, meshlet visibility, depth-aware effects and floating-point attachments.
- 29383ef: Bind 2D and 3D WebGPU storage textures in compute passes, read image slices, and sample GPU-written texels directly from node materials.
- 7864afe: Build world-space convex hulls from posed scene subtrees.

### Patch Changes

- 17f99e0: Compare the blur-family shader add-ons per uniform against r187 on WebGL2 and WebGPU: `HorizontalBlurShader` (`h`), `VerticalBlurShader` (`v`), `HorizontalTiltShiftShader` (`h`, `r`), `VerticalTiltShiftShader` (`v`, `r`) and `ConvolutionShader` (`cKernel`, `uImageIncrement`). Each uniform is drawn at two values over one known input against a renderer-free CPU oracle; axis-only rows over flat images and a single-tap delta kernel pin the tap axis, the focus band and the increment direction. No package behaviour changed: the five modules already matched r187 on every row, so this release only adds the comparisons that prove it.
- 3be954c: Compare the colour-family shader add-ons per uniform against r187 on WebGL2 and WebGPU: `BrightnessContrastShader` (`brightness`, `contrast`), `HueSaturationShader` (`hue`, `saturation`), `ColorCorrectionShader` (`powRGB`, `mulRGB`, `addRGB`), `ColorifyShader` (`color`) and `ExposureShader` (`exposure`). Each uniform is drawn at two or three values over one known input against a renderer-free CPU oracle, and four of the five modules agree with r187 bit-for-bit. `HueSaturationShader` is the one exception: fourJS bakes its rotation weights on the CPU while r187 evaluates `sin`/`cos` on the GPU, so those rows carry the measured GPU trig error as an explicit term. No package behaviour changed — the five modules already matched r187 — so this release only adds the comparisons that prove it.
- c476c96: Compare the film-family shader add-ons per uniform against r187 on WebGL2 and WebGPU: `FilmShader` (`time`, `intensity`, `grayscale`), `DotScreenShader` (`tSize`, `center`, `angle`, `scale`), `DigitalGlitch` (`byp`, `amount`, `angle`, `seed`, `seed_x`, `seed_y`, `distortion_x`, `distortion_y`, `col_s`) and `AfterimageShader` (`damp`, `tOld`, `tNew`). Each uniform is drawn at two values over one known input against a renderer-free CPU oracle. No package behaviour changed: the four modules already matched r187 on every row, so this release only adds the comparisons that prove it.
- 4e3d290: Compare the screen-space shader add-ons per uniform against r187 on WebGL2 and WebGPU (#1409d-a): `BleachBypassShader` (`opacity`), `BlendShader` (`mixRatio`, `opacity`), `CopyShader` (`opacity`), `KaleidoShader` (`sides`, `angle`), `LuminosityHighPassShader` (`luminosityThreshold`, `smoothWidth`, `defaultColor`, `defaultOpacity`), `MirrorShader` (`side`), `RGBShiftShader` (`amount`, `angle`), `SepiaShader` (`amount`), `UnpackDepthRGBAShader` (`opacity`) and `VignetteShader` (`offset`, `darkness`). Each uniform is drawn at two values over one known input against a renderer-free CPU oracle; every row compares bit-for-bit between the engines, and the kaleidoscope fold carries the measured GPU angular deviation as an explicit term. `BasicShader`, `GammaCorrectionShader`, `LuminosityShader` and `TechnicolorShader` declare no uniforms and now carry explicit no-uniform notes. No package behaviour changed — the ten modules already matched r187 — so this release only adds the comparisons that prove it.
- aa1c1e2: Compare the last remaining screen-space and output shader add-ons per uniform against r187 on WebGL2 and WebGPU (#1409d-b, Part of #1409): `FocusShader`, `FreiChenShader`, `SobelOperatorShader`, `NormalMapShader`, `TriangleBlurShader`, `ACESFilmicToneMappingShader` and `OutputShader` (23 rows, eleven uniforms). Five filters plus `TriangleBlurShader` compare bit-for-bit between the engines; the CPU oracle fits each engine's tap offset from its pixel to pin the triangle kernel because GPU `rand()` is not replayable on the CPU. ACES rows use each engine's own transfer and assert fourJS is the sRGB encode of r187. `OutputShader` documents the `0.41666` versus `1/2.4` literal as `SRGB_EXPONENT_DEVIATION` (below half-float pixel resolution). Seventeen scene-simulation modules keep their merged fixtures. No package behaviour changed — comparisons only.
- bf6fec3: Compare the first two scene-input shader add-ons per uniform against r187 on WebGL2 and WebGPU (#1409e-1, Part of #1409): `BokehShader` (focus, aperture, maxblur — six rows) and `DepthLimitedBlurShader` (sampleWeights at gaussian standard deviations 1 and 2, depthCutoff at 0.095 and 0.5 — four rows), drawn over the shared #1409e-0 scene-input harness's `tColor`/`tDepth` with `DEPTH_PACKING = 0` (the harness depth is window depth in red, not RGBA-packed) and `KERNEL_RADIUS` at the shader's default 4, against a renderer-free CPU oracle that replays the r187 sources over the analytic scene. The oracle defocuses from the half-float-rounded depth the engines store (asserted against the nearest half-float midpoint per texel) and the rows keep every tap support at least 0.05 texels from a silhouette, since both engines cover the box's top-corner texel the analytic ray misses. `createBokehPass` and `createDepthLimitedBlurPass` accept an optional explicit red-channel `depthTexture` input so the native passes sample the same stored depth r187 reads. Fifteen scene-input modules remain queued for #1409e-2 through #1409e-9.
- 50b017e: Compare the halftone and velocity scene-input add-ons per uniform against r187 on WebGL2 and WebGPU (#1409e-6, Part of #1409): `HalftoneShader` (eight uniform pairs — plan `radius`, `rotateR` and `scatter`, plus `blending`, `greyscale`, all five `shape` values, and the four non-linear `blendingMode` values as r187 `LIGHTER`/`DARKER` min/max analogues) and `VelocityShader` (a camera pan and a model translation, each at two published matrix pairs) on the shared #1409e-0 scene-input harness against a renderer-free CPU port of both pinned sources. Every Halftone row samples texels where all twenty-seven of its taps lie on one uniform colour, so the module's float32 `rand()` disc angle cancels: the port's `sin`/`cos` are SwiftShader's order-5 polynomial, and the zero-scatter rows then match to a measured worst 1.20e-4 (bound 1.3e-4, the half-float store; the old 4.6e-3 was libm `cos` against that polynomial). The `scatter` row uses the same `sin` inside `rand` and matches to 3.0e-5 (bound 6e-5), which still separates it from a hash replaced by zero, an unhashed grid position or a random stand-in. Both engines agree. `VelocityShader` is a vertex-stage material, not a screen filter: `modelMatrixPrev`, `currentProjectionViewMatrix` and `previousProjectionViewMatrix` are published, fourJS `MotionVectorPass` reproduces the same pair across two renders of the harness box, and the oracle is the NDC delta of a box-interior vertex — r187's packed RGBA matches to 9.6e-3 and fourJS's signed UV to 1.3e-4. `createAddonSceneInputs` now also exposes the harness's box and sphere meshes so the motion rows can draw the box alone. Parity ledger delta 0: crediting is #1409e-9's.
- e4756c6: Add `createHemisphereAmbientOcclusionPass`, the fourJS port of r187 `SSAOShader`: a constant view-space hemisphere kernel reoriented by the fragment's tangent frame, each sample projected back to the screen and counted when its linear-depth gap falls inside `(minDistance, maxDistance)`, written as the module's `vec4(vec3(1 - occlusion), 1)` visibility buffer. `createPoissonDenoisePass` gains an optional red-channel `depthTexture` and accepts a render-target texture for `noise`. Compare both modules per uniform against r187 on WebGL 2 and WebGPU over the shared #1409e scene-input harness (#1409e-4, Part of #1409): four `SSAOShader` rows (`kernelRadius`, `minDistance`) and four `PoissonDenoiseShader` rows (`lumaPhi`, `depthPhi`), against a renderer-free CPU oracle that transcribes both pinned shader sources. SSAO is bit-exact between the engines at every gate and over the whole frame on both projects; Poisson rows sit inside one half-float write unit. Clear-depth fragments discard on both engines (`ShaderGraph.coverage` matches r187's `discard`), so the destination survives. Ledger delta 0 — crediting is #1409e-9's.
- 3528619: Compare the trace shader add-ons per uniform against r187 on WebGL2 and WebGPU (#1409e-5, Part of #1409): `SSRShader` (`maxDistance` at 2/8 and `thickness` at 0.05/0.5, four rows) and `FXAAShader` (its only uniforms, `tDiffuse` and `resolution`, pinned to the harness), drawn over the shared #1409e-0 scene-input harness against renderer-free CPU ports of both pinned sources. The harness's visible surfaces reflect into empty space under the harness camera — the port's full-image trace writes nowhere on either engine — so the SSR rows pin the miss path exactly, with the page reproducing r187 `SSRPass`'s own beauty composite (`transparent` `SrcAlpha`/`OneMinusSrcAlpha` copy of the module's scratch output over the prefilled `tDiffuse`) so the write-only-on-hit module's destination is well defined; `SELECTIVE` runs on a 1×1 white `tMetalness`, `MAX_STEP` overrides the module's never-marching default 0, and `DISTANCE_ATTENUATION`/`FRESNEL` are off so `op` is the raw uniform fourJS's strength mirrors. The #1409d-b FXAA divergence claim is now a measurement: the two implementations are different algorithms that agree exactly on flat interiors and differ at the harness edges by measured per-channel deltas up to 0.571, each engine held to its own port. No package behaviour changed: `createScreenSpaceReflectionPass` and the `fxaa` effect already existed, so this release only adds the comparisons that prove what they do.
- 2b52207: Use authored tangent directions and handedness for Lambert and Phong tangent-space normal maps. Both raster backends select the frame per geometry, including shared materials and mirrored transforms.
- 4ca684f: Record contact shadows as a documented r187 absence (#1388). The pinned
  three@0.187.0 ships no contact-shadow module in `examples/jsm/postprocessing`
  (30 modules, none matching /contact/i) and no contact-shadow export anywhere
  in the package — the word appears only in comment lines in three example
  files. r187's contact-shadow example composes the effect from existing
  pieces (an orthographic depth render plus HorizontalBlurShader and
  VerticalBlurShader); fourJS has native equivalents for those composing
  pieces, but no pixel parity is claimed and no pass is invented. A new
  package test audits the installed package and the ledger row; TODO.md drops
  the open contact-shadow claim. No package behaviour changed — audit and
  docs only, ledger delta 0.
- c5e1617: Write normal transforms directly into draw and instance buffers on both native GPU backends.
- f7565fd: Import and export scanline OpenEXR HDR images with half or float channels, alpha, signed windows and ZIP compression. Assets and rendering now share the core binary16 conversion functions.
- bcdcc35: Evaluate multi-camera object visibility against current skinned and morphed mesh positions.
- f7d774d: Preserve authored per-camera projection matrices and their depth conventions in pooled frustum queries.
- fa16446: Compensate direct GGX base specular lighting for energy lost to multiple scattering, using roughness and the viewing angle.
- aa86b77: Use independently authored roughness and metalness texture sources and UV transforms on standard and physical materials, including Three JSON and MaterialX imports.
- 663ce89: Allow applications that never set a cube background to omit its shader and draw path from production bundles.
- 41891f4: Apply slope-scaled and constant polygon depth offsets to filled surfaces and their GPU picking passes.
- 60ab093: Author MaterialX gradient, cell, fractal, Worley and unified procedural noise in native shader graphs on WebGL2 and WebGPU.
- fb11afc: Render weighted native StandardMaterial meshes with the same CPU deformation used by physical glTF meshes, including morph targets, animated bounding volumes, and GPU picking.
- bbce70e: Honour Three texture JSON sampler flags on import and GPU upload: only an explicit r187 `""` colour space sets `colorSpaceJson`, and both renderers apply `premultiplyAlpha` and `mipmapsAutoUpdate`.
- a4f1641: Fill crossing and touching contours by §51's fill rule. `Path.fillRings` now
  builds the planar arrangement of a path whose edges cross or touch: it splits
  every edge where another edge crosses it or ends on it, keeps the pieces that
  bound a filled face, stitches them back into simple rings and groups the rings
  into regions and holes. Every crossing becomes a vertex, so §52's tessellator
  accepts the result.

  The bowtie `(0,0)-(1,1)-(0,1)-(1,0)` fills its **two lobes under both rules**
  (windings +1 and −1, and neither rule reads the sign), total area `0.5`. A
  pentagram's centre pentagon winds twice, so nonzero fills the whole star
  (`1.122570`) and even-odd leaves only its five points (`0.775677`). Two
  same-direction overlapping squares fill `7` under nonzero and `6` under
  even-odd; the opposite-direction pair is empty in the overlap under both; two
  squares sharing a vertex or an edge stay two triangulable regions totalling `2`.

  `Polygon` consequently no longer refuses a self-intersecting outline — it draws
  the fill rule's answer through `Path.fillRings`. Areas and interior points are
  asserted from the triangulated output against r187 `ShapeUtils.area` and
  `ShapePath.toShapes`, and `tests/browser/path-bowtie.spec.ts` paints the
  pentagram under both rules on WebGL 2 and probes the centre pixel.

- 0382f21: Round-trip native scene lighting, fog, background settings and material overrides through scene documents. Preserve authored Euler angles and order when copying cube background and environment rotations.
- 962d3db: Sort multi-depth perspective view lists by pipeline and material, then view depth and explicit order. Orthographic views and flat lists preserve paint order.
- aa86b77: Preserve authored up directions on imported Three.js shadow cameras. Directional and spot shadow projections now retain the camera's roll when the light target moves. Point shadows keep their fixed cube-face orientations.
- c50395f: Compare `shaderRenderOutput` with r187's `renderOutput` factory and `RenderOutputNode` class at pixel ratios 2 and 1 on WebGL2 and WebGPU, against two authored HDR swatches and a renderer-free Reinhard-then-sRGB curve. No package behaviour changed: the helper already matched r187 on every row, so this release only adds the comparisons that prove it — including the pixel-ratio-2 row that #1424 had to skip because the old fixture loaded a second copy of three's node core.
- 24cab5c: Preserve a painted canvas when using the same canvas as a texture source and readback surface.
- bc4d146: Add scalar relational and equality comparisons to typed shader graphs on both raster backends.
- 3d4f60d: Reject incomplete RGB channels and unknown equations when assigning scene fog.
- 445f41d: Preserve conic gradient fills, strokes and antialias fringe widths when saving and restoring shapes. Expose the resolved conic paint and the read-only fringe width on shapes.
- 397efa8: Query all scene intersections from a world or camera ray, with layer selection, distance limits, primitive details, current skinned and morphed poses, and stable instance and batch IDs.
- 736d6f8: Compare the r187 screen factories (`frontFacing`, `screenCoordinate`, `screenSize`, `screenUV`, `viewport`) against named r187 imports on WebGL2 and WebGPU and add the `shaderFrontFacing`, `shaderScreenCoordinate`, `shaderScreenSize` and `shaderViewport` graph helpers. `writeEffectViewport` reports r187's top-origin viewport y while effect-rect authoring stays bottom-origin.
- eb08d7d: Expose the active screen pass viewport rectangle to shader graphs.
- fdc6fd9: Credit r187 `ScreenNode` remainder exports and `RenderOutputNode` with native shader helpers and dual-backend comparison fixtures.
- da6046a: Add the r187 planar reflector helpers (`shader-reflector.ts`: `ShaderReflector`, `shaderReflectorSample`, `SHADER_REFLECTOR_PROJECTION`, `SHADER_REFLECTOR_FLIP`) with dual-backend browser comparisons and package parity tests for issue #1394b.
- d331020: Apply six tone-mapping curves to shader RGB or RGBA using explicit shader exposure or a live renderer exposure binding.
- 830b0a4: Share one `fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453)` hash helper across render and materials (#1517). `shaderCoordinateRandom` gains an explicit variant — `"modPi"` (default, unchanged `common.glsl.js` `rand()` fold) or `"plain"` (`HalftoneShader`/`DigitalGlitchShader` style) — and the six render passes that inlined the hash (`createTriangleBlurEffect`, `createOpticalBokehPass`, `createScalableObscurancePasses`, `FilmPass`, `createRgbHalftonePasses`, `GlitchPass`) now call it. Generated graphs are node-for-node identical; `hash-chain-pins.test.ts` holds whole-chain float64 pins, `hash-pins.test.ts` is structural only.
- 60f4610: Reduce shared renderer code by sharing draw-order comparisons, render list assembly and transform math.
- 7b714e9: Apply the spotlight shadow camera's roll to the projected image and rectangular light footprint on WebGL2 and WebGPU.
- Rewrite the `createScreenSpaceReflectionPass` kernel as r187 `SSRShader`'s screen-space march: the reflected ray is projected to a screen segment and marched one pixel per step with perspective-correct ray depth, a `max(3 × pixel width, thickness)` hit band, backface and plane-distance breaks, and first hit wins. Adds an optional `maxStep` (default: the source diagonal, like r187's `SSRPass`) and `screenSpaceReflectionSteps()`. The unrolled march is limited by the shader graph node budget, so it covers 17 samples with a normals texture.
- 9f0d232: Match the camera-relative first overlap and smooth shadow transitions of r187 sunlight on both GPU backends.
- 06c7ef3: Draw point clouds in native SVG with projected footprints, per-point colors and depth sorting.
- ed63bc0: Read vec3 storage arrays from node materials with packed CPU triples and aligned WebGPU compute-buffer bindings.
- 5126f56: Refresh ready video textures on every explicit update when the host lacks frame notifications, including consecutive frames with the same playback timestamp.
- Updated dependencies [4264b77]
- Updated dependencies [7802601]
- Updated dependencies [418d665]
- Updated dependencies [dab3949]
- Updated dependencies [aa86b77]
- Updated dependencies [87e6418]
- Updated dependencies [88b478f]
- Updated dependencies [d17c6de]
- Updated dependencies [98c0907]
- Updated dependencies [2b52207]
- Updated dependencies [5c5f11b]
- Updated dependencies [48cc7aa]
- Updated dependencies [4cd9f30]
- Updated dependencies [f5ee5a3]
- Updated dependencies [be1cb1a]
- Updated dependencies [cd06bfb]
- Updated dependencies [c27b066]
- Updated dependencies [c4e7f92]
- Updated dependencies [f63676c]
- Updated dependencies [1f02aa4]
- Updated dependencies [d42836c]
- Updated dependencies [eb8352f]
- Updated dependencies [9b3d662]
- Updated dependencies [0db4c81]
- Updated dependencies [385daef]
- Updated dependencies [982aa48]
- Updated dependencies [faf907d]
- Updated dependencies [d628bfb]
- Updated dependencies [efa334e]
- Updated dependencies [f6f1f5e]
- Updated dependencies [57dca7f]
- Updated dependencies [53cd36a]
- Updated dependencies [61a22db]
- Updated dependencies [9ab8d2b]
- Updated dependencies [8977dbc]
- Updated dependencies [1e832da]
- Updated dependencies [0fe4910]
- Updated dependencies [9ac6c96]
- Updated dependencies [599e76b]
- Updated dependencies [f2b0540]
- Updated dependencies [c21cb06]
- Updated dependencies [8fb4f29]
- Updated dependencies [544a0bf]
- Updated dependencies [24f0502]
- Updated dependencies [33a5305]
- Updated dependencies [62f76e1]
- Updated dependencies [e75111f]
- Updated dependencies [4e87950]
- Updated dependencies [e75111f]
- Updated dependencies [0968724]
- Updated dependencies [75e2414]
- Updated dependencies [46c6e82]
- Updated dependencies [d09c278]
- Updated dependencies [f65fdf3]
- Updated dependencies [3ea1897]
- Updated dependencies [0e54ae5]
- Updated dependencies [c097830]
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
- Updated dependencies [8253083]
- Updated dependencies [82288f7]
- Updated dependencies [98bfd2c]
- Updated dependencies [b3d89fb]
- Updated dependencies [e9f73e8]
- Updated dependencies [bd5e2f1]
- Updated dependencies [3e0be1b]
- Updated dependencies [a69316f]
- Updated dependencies [378df9b]
- Updated dependencies [6a87a93]
- Updated dependencies [e5be895]
- Updated dependencies [31c8678]
- Updated dependencies [b9f2f21]
- Updated dependencies [3312def]
- Updated dependencies [de116a3]
- Updated dependencies [7edc094]
- Updated dependencies [2aef0a7]
- Updated dependencies [9d78f23]
- Updated dependencies [eb88321]
- Updated dependencies [225d9ff]
- Updated dependencies [51c6f52]
- Updated dependencies [40436fb]
- Updated dependencies [c5e1617]
- Updated dependencies [b2d0104]
- Updated dependencies [44f78c6]
- Updated dependencies [e58eb4d]
- Updated dependencies [5bcaaba]
- Updated dependencies [0bfc4ea]
- Updated dependencies [dc8ac75]
- Updated dependencies [a3e4e01]
- Updated dependencies [a5eafed]
- Updated dependencies [8977dbc]
- Updated dependencies [c4015b0]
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
- Updated dependencies [a4fed00]
- Updated dependencies [4afa2e1]
- Updated dependencies [7a8af19]
- Updated dependencies [6caa6fe]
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
- Updated dependencies [385daef]
- Updated dependencies [aa86b77]
- Updated dependencies [9dcddc3]
- Updated dependencies [62862c0]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [b19b5cc]
- Updated dependencies [4bc5a0f]
- Updated dependencies [5520313]
- Updated dependencies [a86cb3a]
- Updated dependencies [aa86b77]
- Updated dependencies [9ad26b7]
- Updated dependencies [571bf8f]
- Updated dependencies [7a843da]
- Updated dependencies [5aedc84]
- Updated dependencies [6279152]
- Updated dependencies [987525a]
- Updated dependencies [766a6d1]
- Updated dependencies [b5bd0ef]
- Updated dependencies [9ad26b7]
- Updated dependencies [8f53578]
- Updated dependencies [7d26fb6]
- Updated dependencies [8d1a4dd]
- Updated dependencies [7f1cb98]
- Updated dependencies [822b685]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [04a47db]
- Updated dependencies [fad9ac2]
- Updated dependencies [bb4b754]
- Updated dependencies [bb2e104]
- Updated dependencies [c469afd]
- Updated dependencies [8977dbc]
- Updated dependencies [3617869]
- Updated dependencies [4052414]
- Updated dependencies [16ebef8]
- Updated dependencies [bc92d43]
- Updated dependencies [2a7549d]
- Updated dependencies [3e0b73f]
- Updated dependencies [c6a7108]
- Updated dependencies [0f34a78]
- Updated dependencies [7149ee7]
- Updated dependencies [0c4f4c1]
- Updated dependencies [39fecb0]
- Updated dependencies [ce7ea9b]
- Updated dependencies [11ff659]
- Updated dependencies [488d6c0]
- Updated dependencies [a694014]
- Updated dependencies [612e5af]
- Updated dependencies [721af65]
- Updated dependencies [e78920c]
- Updated dependencies [200084e]
- Updated dependencies [8d65847]
- Updated dependencies [c983f3a]
- Updated dependencies [41891f4]
- Updated dependencies [1c706a9]
- Updated dependencies [225d9ff]
- Updated dependencies [6feba6e]
- Updated dependencies [e335194]
- Updated dependencies [8a0488a]
- Updated dependencies [385daef]
- Updated dependencies [eab9b0f]
- Updated dependencies [385daef]
- Updated dependencies [0bfc4ea]
- Updated dependencies [60ab093]
- Updated dependencies [eab9b0f]
- Updated dependencies [0bfc4ea]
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
- Updated dependencies [24f0502]
- Updated dependencies [58f58a1]
- Updated dependencies [e8accc7]
- Updated dependencies [98a7e31]
- Updated dependencies [d69eb39]
- Updated dependencies [cf7bf79]
- Updated dependencies [343338d]
- Updated dependencies [51c7e5e]
- Updated dependencies [67db33d]
- Updated dependencies [ee3ed12]
- Updated dependencies [ccabb2c]
- Updated dependencies [4afa723]
- Updated dependencies [cbca454]
- Updated dependencies [699866a]
- Updated dependencies [f5821b3]
- Updated dependencies [f494ffb]
- Updated dependencies [076f02d]
- Updated dependencies [8288366]
- Updated dependencies [64ecb31]
- Updated dependencies [acf1203]
- Updated dependencies [225d9ff]
- Updated dependencies [8cad0d7]
- Updated dependencies [c3b3c1b]
- Updated dependencies [6f79526]
- Updated dependencies [6d30c13]
- Updated dependencies [e1c9f2f]
- Updated dependencies [bbce70e]
- Updated dependencies [60f6997]
- Updated dependencies [a4f1641]
- Updated dependencies [6f0d953]
- Updated dependencies [88068a6]
- Updated dependencies [421c5fb]
- Updated dependencies [1ba42a8]
- Updated dependencies [fcabc01]
- Updated dependencies [70a89bf]
- Updated dependencies [4bf3175]
- Updated dependencies [2e58336]
- Updated dependencies [225d9ff]
- Updated dependencies [4caa719]
- Updated dependencies [e883a6c]
- Updated dependencies [ee3ed12]
- Updated dependencies [6813693]
- Updated dependencies [8f19a6f]
- Updated dependencies [41703b7]
- Updated dependencies [193a1dc]
- Updated dependencies [84492cc]
- Updated dependencies [af40637]
- Updated dependencies [751be72]
- Updated dependencies [aa86b77]
- Updated dependencies [0fe3bb8]
- Updated dependencies [9adcc6a]
- Updated dependencies [e75111f]
- Updated dependencies [422716e]
- Updated dependencies [0566056]
- Updated dependencies [aa5b060]
- Updated dependencies [3f6e4d3]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [9b68795]
- Updated dependencies [ff905b1]
- Updated dependencies [0890d0d]
- Updated dependencies [8f28e96]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [bd578b4]
- Updated dependencies [b25f644]
- Updated dependencies [77ab6a8]
- Updated dependencies [a3ff52e]
- Updated dependencies [3d653c1]
- Updated dependencies [7ea7f88]
- Updated dependencies [a85b9b6]
- Updated dependencies [5239f49]
- Updated dependencies [9bb8d2d]
- Updated dependencies [14fb2da]
- Updated dependencies [99938b6]
- Updated dependencies [9ad26b7]
- Updated dependencies [d430829]
- Updated dependencies [4551e0d]
- Updated dependencies [3f2c800]
- Updated dependencies [3d4f60d]
- Updated dependencies [aa86b77]
- Updated dependencies [2f7db75]
- Updated dependencies [3d4f60d]
- Updated dependencies [880688c]
- Updated dependencies [eb72dc6]
- Updated dependencies [d06a557]
- Updated dependencies [6e84052]
- Updated dependencies [79f42b3]
- Updated dependencies [5b6e2c6]
- Updated dependencies [3b80f47]
- Updated dependencies [8d7f654]
- Updated dependencies [385daef]
- Updated dependencies [19a75fc]
- Updated dependencies [bc4d146]
- Updated dependencies [61c27a4]
- Updated dependencies [99d6c75]
- Updated dependencies [e70ded2]
- Updated dependencies [32d1d97]
- Updated dependencies [e3749ab]
- Updated dependencies [af313f4]
- Updated dependencies [1e91092]
- Updated dependencies [736d6f8]
- Updated dependencies [5f2ae4b]
- Updated dependencies [b5b374b]
- Updated dependencies [eb08d7d]
- Updated dependencies [fdc6fd9]
- Updated dependencies [c3555b2]
- Updated dependencies [7f04afd]
- Updated dependencies [7c990a9]
- Updated dependencies [98ce2db]
- Updated dependencies [4f086d5]
- Updated dependencies [3d4f60d]
- Updated dependencies [e4ab01d]
- Updated dependencies [24f0502]
- Updated dependencies [ba0ddad]
- Updated dependencies [e235976]
- Updated dependencies [0f3ddde]
- Updated dependencies [df58cfc]
- Updated dependencies [c83ef1e]
- Updated dependencies [ee3ed12]
- Updated dependencies [f5b352e]
- Updated dependencies [a827e74]
- Updated dependencies [c5b84cd]
- Updated dependencies [cea50ea]
- Updated dependencies [8b7be58]
- Updated dependencies [66c09e5]
- Updated dependencies [6e491b7]
- Updated dependencies [ec9489f]
- Updated dependencies [0f344aa]
- Updated dependencies [f57fb74]
- Updated dependencies [7b714e9]
- Updated dependencies [8977dbc]
- Updated dependencies [80596ac]
- Updated dependencies [63f4817]
- Updated dependencies [8977dbc]
- Updated dependencies [6b7aa3e]
- Updated dependencies [92b39c4]
- Updated dependencies [a4dd6d2]
- Updated dependencies [dbc9581]
- Updated dependencies [34182d0]
- Updated dependencies [76aa320]
- Updated dependencies [80b4217]
- Updated dependencies [7c052b2]
- Updated dependencies [91f1272]
- Updated dependencies [24f0502]
- Updated dependencies [80b392e]
- Updated dependencies [f900467]
- Updated dependencies [42566fb]
- Updated dependencies [9366f96]
- Updated dependencies [05f671d]
- Updated dependencies [4b7f23f]
- Updated dependencies [e2c630f]
- Updated dependencies [f6f45fd]
- Updated dependencies [b490ef2]
- Updated dependencies [707f373]
- Updated dependencies [22e9c89]
- Updated dependencies [0093fcc]
- Updated dependencies [0481caa]
- Updated dependencies [8977dbc]
- Updated dependencies [386dd5f]
- Updated dependencies [36cfd63]
- Updated dependencies [830b0a4]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [8e66cef]
- Updated dependencies [c5fefc7]
- Updated dependencies [bbeaa87]
- Updated dependencies [36ae4ac]
- Updated dependencies [6e5f54a]
- Updated dependencies [9ef0c7f]
- Updated dependencies [1809980]
- Updated dependencies [7cfdece]
- Updated dependencies [eafa071]
- Updated dependencies [37b60b9]
- Updated dependencies [ef529cd]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [95cf363]
- Updated dependencies [68c7746]
- Updated dependencies [6e035e2]
- Updated dependencies [4689a3c]
- Updated dependencies [7b714e9]
- Updated dependencies [f277544]
- Updated dependencies [b03d7e9]
- Updated dependencies [37df1eb]
- Updated dependencies [8077076]
- Updated dependencies [b4a19ed]
- Updated dependencies [9283d64]
- Updated dependencies [dc61c0f]
- Updated dependencies [caf5644]
- Updated dependencies [c5751e9]
- Updated dependencies [422d8f7]
- Updated dependencies [d02aa0f]
- Updated dependencies [9f0d232]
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
- Updated dependencies [55350ca]
- Updated dependencies [5db9356]
- Updated dependencies [6e1e24d]
- Updated dependencies [4046de1]
- Updated dependencies [832aa9e]
- Updated dependencies [362627d]
- Updated dependencies [92f5f68]
- Updated dependencies [b6daf78]
- Updated dependencies [af378ce]
- Updated dependencies [3d4cc88]
- Updated dependencies [a75fddc]
- Updated dependencies [7c394b8]
- Updated dependencies [0657029]
- Updated dependencies [0f77992]
- Updated dependencies [dfa479f]
- Updated dependencies [3d4f60d]
- Updated dependencies [009f724]
- Updated dependencies [944e275]
- Updated dependencies [db3de47]
- Updated dependencies [e49b621]
- Updated dependencies [ed63bc0]
- Updated dependencies [1f63d23]
- Updated dependencies [e05b51c]
- Updated dependencies [3d4f60d]
- Updated dependencies [06d339c]
- Updated dependencies [e618f35]
- Updated dependencies [4ef6e85]
- Updated dependencies [d95a481]
- Updated dependencies [d50762d]
- Updated dependencies [2851793]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [55dfb53]
- Updated dependencies [29383ef]
- Updated dependencies [397b378]
- Updated dependencies [f5b0654]
  - @fourjs/materials@0.2.0
  - @fourjs/scene@0.2.0
  - @fourjs/geometry@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Minor Changes

- b3ec9d6: §81 tokens for the five remaining extension points: `ASSET_LOADERS`, `SHADER_OPERATORS`, `UI_CONTROLS`, `EDITOR_TOOLS` (host-side, umbrella), and `COMPUTE_WORKLOADS`, each with a named registry. The umbrella re-exports the same objects.
- 3f48b1d: Add waypoint planning and steering, opt-in HarfBuzz text shaping, GPU raster snapshots, CPU skinning integrated with picking/culling/serialization, shader composition and diagnostics, regional/host texture updates and preparation, and WebGL normal/occlusion maps with glTF factors. Preserve default entry-point WASM isolation and explicitly retain unfinished roadmap items.

### Patch Changes

- Updated dependencies [b3ec9d6]
- Updated dependencies [5737b7e]
- Updated dependencies [3f48b1d]
  - @fourjs/materials@0.1.0
  - @fourjs/geometry@0.1.0

## 0.0.2

### Patch Changes

- Updated dependencies [13748d1]
  - @fourjs/scene@0.0.1
