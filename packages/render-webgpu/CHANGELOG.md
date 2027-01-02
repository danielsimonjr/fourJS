# @fourjs/render-webgpu

## 0.5.0

### Minor Changes

- ed2da1b: Set the canvas drawing-buffer size, viewport and scissor independently on WebGL2 and WebGPU. Native `Viewport.scissor` clips clears and per-object draws while preserving camera projection and shader viewport dimensions.

  Use `EffectRenderPass.scissor` to limit output conversion to one pane and preserve earlier panes when changing exposure. WebGPU now honors destination rectangles for built-in effects as well as shader graphs.

- ed2da1b: Support optional whole-surface clears on WebGL and WebGPU viewports. Clear the gaps around inset compatibility cameras when autoClear is enabled and pass the renderer pixel ratio to screen shaders while preserving drawing-buffer dimensions.

### Patch Changes

- ed2da1b: Expose instanced buffer geometry and geometry-driven attribute rates for custom vertex inputs. Honor draw counts and repeated instance attributes on WebGL2 and WebGPU.
- ed2da1b: Allow standard and physical materials to override scene lighting with their own environment map, intensity and rotation. Release GPU cube uploads when the source texture is disposed.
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

- cd754e0: Security review fixes, second part. Several limits are new, so input beyond them now throws.

  - A scene tree may be at most `MAXIMUM_SCENE_DEPTH` (512) levels deep. `Node.add` refuses a deeper attach with `INVALID_SCENE_GRAPH`, and model loaders refuse files deeper than 504 levels before they build nodes.
  - OBJ, MTL, 3DS, LWO, COLLADA and USD loaders refuse resource references that name another origin or an absolute path unless `allowAbsoluteUris: true` is set. `composeUsd` has the same option for layer references.
  - A declared `expectedHash` is compared before the loader is given the bytes. On such a load the response has no `body` stream; read it with `arrayBuffer()`, `text()` or `json()`.
  - Path fills, triangulation, Booleans, offsets and strokes stop at a work budget and throw `GeometryWorkLimitError`. Primitive builders refuse more than `MAXIMUM_PRIMITIVE_VERTICES` vertices. `RegularPolygon` sides and `Star` points are at most `MAXIMUM_SHAPE_COUNT` (4096).
  - A light's shadow map is at most `MAXIMUM_SHADOW_MAP_SIZE` (16384) texels on an edge, the shadow atlas is held to the device's largest texture, and a grid of cascade tiles is held to 8192.
  - Bidi levels are resolved in linear time, and a paragraph no longer takes levels from the one before it. `createOpenTypeMsdfAtlas` accepts `maximumFieldWork`.
  - `loadGraph` loads at most `maximumAssets` (4096) assets. A decode worker is stopped when its load times out or is aborted, and its reply is held to `maximumBytes`.
  - New limits on values read from files: swept character `maxSlides` (64), particle trail length (255), soft body substeps (64) and iterations (256), Three track names (1024 characters), LOD levels are restored with one sort.

- 3c82c3d: WebGPU releases cached node attribute and storage copies after a full unused render, including scenes that no longer draw node materials. Setting an instance count to zero keeps published attribute values intact when drawing resumes. Disposal during a draw defers release until the next render so earlier commands can still be submitted.
- dea2ce0: Preserve all components when reading back narrow integer triples. Reserve uniforms for every light-mapped draw and reject overlapping renderer initialization.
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

- 925e39c: Add WaveDeformer to animate flexible meshes with a fixed root and a traveling wave. Reuse vertex buffers and update normals and tangents in place.

  Fix WebGPU particle rendering so textured and rotated particles use the correct instance stride and sample their maps.

- @fourjs/render@0.3.1

## 0.3.0

### Minor Changes

- 15a5021: Compile compatible static draws once with `compileStaticBatch`. Cache environment filter samples and avoid redundant layout writes.

### Patch Changes

- Updated dependencies [15a5021]
  - @fourjs/render@0.3.0

## 0.2.0

### Minor Changes

- 420afc2: Support sheared and non-uniformly scaled volumes in emission mode on WebGL2 and WebGPU.
- 418d665: Support material alpha-to-coverage on multisampled native targets, including smoothed cutout edges.
- dab3949: Accept registered physics world options, managed input and GPU context preferences in Application. Add typed wheel, double-click, gamepad and two-pointer events for scene nodes.
  Add indexed scene snapshots, an oblique camera, viewport depth clears and expanded accessibility state.
- 88b478f: Upload changed layers of CPU-backed ArrayTexture resources independently on WebGL 2 and WebGPU.
- b38af71: Upload and sample authored block-compressed cube faces and mip levels on WebGL2 and WebGPU.
- f5ee5a3: Render backlit dielectric surfaces with independently textured diffuse transmission and preserve KHR_materials_diffuse_transmission through glTF import and GLB export.
- c27b066: Add ToonMaterial with banded direct lighting and optional red-channel light-response ramps on WebGL2 and WebGPU.
- 1f02aa4: Sample application-owned 2D textures using `importWebglTexture` or `importWebgpuTexture`. The wrapper checks its originating context or device and leaves allocation, pixel updates, and destruction to the caller.
- 2538455: Render cube-map backgrounds through each viewport's camera while preserving the scene's foreground depth ordering. Assign a six-face Texture with setCubeBackground(scene, texture).
- 61a22db: Shade native materials from view-relative capture spheres, with optional albedo and tint, on WebGL and WebGPU.
- c21cb06: Render wavelength-dependent refraction on both GPU backends and preserve KHR_materials_dispersion through glTF import and GLB export.
- 951ab1f: Present floating-point scenes with Cineon filmic and Khronos PBR Neutral tone mapping on WebGL and WebGPU.
- 8fb4f29: Restore masked and hashed alpha for classic materials, including separately transformed green-channel alpha maps.
- 75e2414: Read secondary UVs in surface graphs and restore independent classic material texture transforms from Three.js JSON.
- 46c6e82: Support independent clearcoat strength, roughness and normal maps on WebGL and WebGPU and preserve their selected UVs and transforms through glTF import and binary scene export.
- d09c278: Support homogeneous clip-space vertex outputs and camera-facing billboards with world-space center overrides and independent axis tracking.
- 074af67: Enable per-view clustered overflow lights on Standard materials, including point and spot radiometry in the native physical shading pipeline.
- 7d228e3: Grade scenes with loaded 3D LUTs. Both GPU backends interpolate the table in its authored domain, preserve alpha and support adjustable intensity.
- 413fe64: Sample block-compressed 2D array textures with independent layers and authored mip levels.
- c933e53: Add the WGSL statement emitters that stand in for r187's `nodes/gpgpu` class declarations: `ShaderAtomicFunctionNode` (`atomicAdd`-family calls against a storage or workgroup element, with r187's nine `ATOMIC_*` names and its `(method, pointerNode, valueNode)` order), `ShaderBarrierNode` (`workgroupBarrier` / `storageBarrier` / `textureBarrier`), and `ShaderWorkgroupInfoNode` (`var<workgroup>` buffers with `(scope, bufferType, bufferCount)` and element addresses), plus the `ShaderComputeElement` and `shaderComputeLiteral` helpers. Every emitter refuses an argument the language would reject — including `shared`, a reserved WGSL keyword whose declaration silently reads back zeros.
- b2ccc04: Add the WGSL dispatch emitters that complete the r187 `nodes/gpgpu` class family: `ShaderComputeBuiltinNode` (the five exported builtins with the `@builtin(...)` parameter spellings and component accesses the r187 WGSL builder declares), `ShaderComputeNode` (verbatim `workgroupSize` storage — no padding, that belongs to `computeKernel` — plus the `@compute @workgroup_size(...)` header and the dispatch grid the r187 WebGPU backend derives from a numeric count), and `ShaderSubgroupFunctionNode` (r187's 25 subgroup method constants with the `enable subgroups;` directive). Every emitter refuses an input the language would reject.
- c51a19c: Run dependent RGBA texture computations on WebGL2 and WebGPU with synchronized ping-pong targets.
- 91c578b: Bind a WebGPU compute allocation directly to a node material's read-only fragment storage, with device-local ownership and detachable bindings.
- ee3ed12: Dispatch a WGSL invocation function by logical item count with multidimensional indexing and automatic tail bounds. Call `prepare()` to warm a counted kernel and use `onInit` for one-time resource setup.
- 8253083: Enable conditional fragment discard from scalar coverage expressions in surface shader graphs.
- 71054f7: Support per-root intensity, Euler rotation and blurriness for cube backgrounds on both GPU backends.
- b3d89fb: Capture independent cube mip levels in RGBA8 or half-float and apply the cube camera's layer mask to every face.

  Build off-center perspective projections directly in the native clip-depth convention with Matrix4.setPerspectiveFrustum.

- 3e0be1b: Add custom material blending with independent color and alpha equations, factors, and a dynamic RGBA constant on WebGL2 and WebGPU.
- 378df9b: Fit directional shadow cascades to asymmetric camera frusta, support authored split distances, and blend adjacent cascades and the far shadow boundary on WebGL and WebGPU.
- e08331d: Depth-test scalar volume projections against opaque scene geometry, preserving color and depth on empty rays.
- 723e897: Render scene depth into six cube faces and sample the resulting native cube texture in subsequent GPU passes.
- 2aef0a7: Add configurable depth-limited RGBA blur and fragment coverage for screen graphs on both native GPU backends.
- 875870d: Add camera depth-of-field post-processing and nearest-sampled scene-depth inputs to native screen graphs.
- 4ef7f9e: Record trails during WebGPU particle simulation and draw their ribbons directly from device history.
- 225d9ff: Support dielectric specular tint, strength and maps in glTF import, GLB export and both native GPU renderers.
- 51c6f52: Add diffuse spherical harmonics light probes to scenes. Both GPU backends evaluate the probe against world-space surface normals, and scene documents preserve the coefficients and intensity.
- 26f3fcd: Apply FXAA to a scene color target with a native full-screen effect on WebGL 2 or WebGPU.
- 44f78c6: Render anisotropic GGX highlights and import and export glTF KHR_materials_anisotropy factors, direction maps and rotations.
- e58eb4d: Sample directional shadow visibility in native surface node graphs. Sunlit water receives shadows on its scattering and diffuse lighting while preserving reflected light.
- c4015b0: Sample painted drawable HTML children as native textures. Each element updates on its own canvas paint events, supports resize and mipmaps, and retains caller-owned DOM and event listeners when disposed.
- 79b80d1: Light standard materials with six-face cube maps using setEnvironmentLight. Both GPU backends support diffuse illumination and roughness-dependent specular reflection independently of the background.
- e9e1a6b: Sample native BC1–BC6H, ETC2 RGB and punch-through alpha, signed and unsigned EAC, and ASTC 6×6 textures. Native KTX2 import preserves their integer, signed and HDR storage and authored mip chains.
- 5e68046: Render independent fixed or cascaded shadow maps for secondary directional lights. WebGL applications without a registered caster pipeline omit atlas construction and cascade fitting from their lighting collector.
- c9bcb12: Add AgX, ACES filmic and clamped linear output operators on WebGL2 and WebGPU. The existing aces operator retains its Narkowicz fit.
- a4fed00: Find the first matching value in a shader storage prefix with a runtime WebGPU loop that breaks on a match.
- 2645d42: Preserve double-sided glTF materials on scene import and export, and honor material sides in triangle-ray and GPU ID picking, including reflected geometry.
- 225d9ff: Import, render and export KHR_materials_unlit with UV selection, vertex RGBA, embedded textures and glTF alpha modes.
- b275866: Dispatch compute work from GPU-written argument buffers and validate device ownership and byte ranges before submission.
- 1f8a1ca: Query conservative world-space box visibility against rendered depth using asynchronous WebGL2 and WebGPU hardware occlusion queries.
- 724dc3e: Render linear HDR scenes to half-float targets and present them using exposure, Reinhard or ACES fitted tone mapping with sRGB encoding.
- a86cb3a: Apply full-resolution IES angular photometry to spotlights on WebGL2 and WebGPU, including asymmetric emission, emitter roll, distance attenuation and cast shadows.
- 9ad26b7: Preserve independent signed tangent-space X and Y scales on standard and physical material normal maps, including clearcoat, across Three material import and both GPU renderers. glTF normal textures require equal axis magnitudes.
- 571bf8f: Support independent sampler addressing along texture axes and preserve glTF wrapS and wrapT.
- 7a843da: Support adjustable shadow intensity per directional, point and spot light, including imported Three scenes and native scene documents.
- 02afaed: Clear selected color, depth and stencil attachments of native render targets independently.
- 987525a: Allow lights to freeze their shadow maps and request one refresh while other lights continue updating their own atlas tiles.
- b5bd0ef: Read, sum and search signed and unsigned integer storage buffers in WebGPU node materials. CPU arrays preserve all 32 bits and three-component vectors use the same layout as WGSL compute buffers.
- 8f53578: Support integer bitwise operators, shifts, and unsigned PCG seed hashing on both shader backends.
- 7d26fb6: Add signed and unsigned RGBA8 texture storage and exact pixel-coordinate loads in native surface shader graphs.
- 822b685: Render thin-film iridescence with independent strength and thickness maps, and round-trip KHR_materials_iridescence in glTF scenes.
- 3060da8: Render cell-centered spherical harmonic probe grids on Lambert and Standard materials in WebGL2 and WebGPU.
- c469afd: Inspect live 2D, cube, array and volume textures in a scene with TextureHelper. Surface node materials can sample cube directions, array layers and volume coordinates on both GPU backends.
- 16ebef8: Evaluate procedural wood grain in local 3D coordinates at each PBR fragment, with live camera-distance filtering and adjustable species, transform, and finish.
- 0c4f4c1: Lit and unlit materials now accept a shadow-only `alphaCutoff` for their base map.
  Both GPU backends also project masked sprite quads with their atlas UVs.
  `alphaToCoverage` uses the r187 shadow threshold of 0.5. Sprites without
  a mask remain excluded from the shadow pass.
- 721af65: Read unfiltered 2D color texels at explicit pixel coordinates and mip levels in native surface shaders.
- e78920c: Select a material's forward-depth comparison for color and GPU mesh picking. Coplanar fragments now pass the default less-or-equal test on both GPU backends.
- 200084e: Support flat-shaded Standard and Physical surfaces, including live toggles and import from Three material JSON.
- 8d65847: Fetch a color texel by array layer or volume slice at an explicit mip level in native surface shaders.
- 41891f4: Apply slope-scaled and constant polygon depth offsets to filled surfaces and their GPU picking passes.
- 1c706a9: Add retroreflective base lighting to physical materials under direct lights and environment maps, including Three physical material JSON import.
- 225d9ff: Render a Charlie sheen layer on WebGL and WebGPU and round-trip Khronos glTF sheen factors and independently transformed maps.
- 6feba6e: Gather one channel from the four neighboring 2D color texels in a surface fragment shader.
- 9c1013e: Build GPU depth pyramids from opaque render targets and reject covered meshlets during indirect command generation.
- 8d51613: Write independent fragment outputs into multiple native color render targets in one WebGL 2 or WebGPU draw.
- 707f516: Support scalar-component upload ranges and per-cache upload notifications for named vertex and instance attributes.
- 15942f9: Bind typed vertex and instance attributes to surface shader graphs on WebGL and WebGPU, including normalized integer data and versioned updates.
- e8accc7: Draw indexed and non-indexed geometry intervals with public material groups and per-mesh material arrays.
- d69eb39: Add typed integer constants and packing operations for half, normalized and signed or unsigned byte lanes, including packed dot products on both backends.
- ee3ed12: Deform node material vertex inputs with the active skeleton and track prior vertex poses for motion vectors. Add a WebGPU compute skinning pass with reusable storage output.
- 42b4657: Support native R8 and RG8 normalized byte textures, partial uploads, mips and slice operations. Atlas pages, CPU alpha picking, cube light probes and material image export preserve sampler channel defaults.
- 8977dbc: Resolve named shader vertex and instance streams from each drawn object. WebGPU preserves separate stream versions when a buffer changes between encoded draws.
- 1d5897c: Add native multisampled offscreen render targets with color resolve on WebGL 2 and WebGPU, including mixed-format color attachments, effects, cube capture, mip and layer writes, and resolved readback.
- 225d9ff: Render dielectric absorption with green-channel thickness maps and preserve KHR_materials_volume through glTF import and GLB export.
- 5ec02a6: Submit ordered compute kernels in a single WebGPU command buffer, including GPU-written indirect dispatches.
- c3b3c1b: Blend double-sided transparent triangles in back-to-front face order on WebGL and WebGPU, with a forceSinglePass option for flat surfaces.
- 225d9ff: Render screen-space physical transmission on WebGL and WebGPU and exchange its factors and textures through glTF.
- e2e6189: Add viewport-relative rectangular GPU picking and retain the originating frame's candidate IDs during asynchronous point and region reads.
- 41703b7: Add mutable runtime-indexed uniform arrays for floating point, matrix and exact integer data.
- cae2745: Bake roughness-prefiltered HDR environment cubes and sample their GGX radiance levels on WebGL 2 and WebGPU.
- 751be72: Composite premultiplied shader output over a render target on WebGL2 and WebGPU.
- ee3ed12: Precompile WebGPU compute pipelines, share pending compilations, and report per-kernel progress without submitting a dispatch.
- 3f6e4d3: Project RGB spotlight images with nearest or bilinear sampling, sRGB decoding and per-light optics on both native GPU backends. Round-trip image references in native and Three scene documents.
- bd578b4: Use BundleGroup to reuse eligible WebGPU unlit draws with live transforms and colors. Preserve the group across scene copies and document round trips. Choose explicit depth predicates in nearest planar and cube shadow graphs.
- 7ea7f88: Preserve untextured physical layers, blend state and vertex usage hints in Three Object JSON. Import signed and unsigned integer byte textures and premultiplied blending on basic materials. Support explicit WebGL2 allocation hints, flat and centroid graph interpolation, and correct WebGPU render pass end timestamps.
- a85b9b6: Import custom blending, packed RGBA texels and constant inputs on six more r187 node materials. Merge typed uniform snapshots, decode RG and GA normal maps, and read or write WebGPU storage texture arrays at each mip level.
- 9bb8d2d: Upload linear RGBA16F textures and create filterable HDR environment cubes from float panorama samples.
- 14fb2da: Render one-sided rectangular area lights on Lambertian and physically based materials, with world-space transforms and scene serialization.
- 99938b6: Render rectangular spotlight footprints with lens aspect and penumbra and preserve their settings in native scene documents.
- 73d2a00: Read a rectangle of an array layer or volume slice at any allocated mip level.
- 5af729d: Render ordinary scenes and copy MRT outputs into selected color texture array layers and volume mip slices, with native readback on both GPU backends.
- aa86b77: Inspect retained geometry, sampled texture and render-target counts for one WebGL2 or WebGPU renderer. MemoryInspector displays allocated target color bytes, including multisampling and the resolve image. Preparing a disposed texture now releases its stale upload on either backend.
- f0df197: Add WebgpuRenderer.restoreDevice() to reacquire a lost device, rebuild renderer caches and notify contextrestored listeners.
- 3e5a800: Read aligned compute-buffer ranges into caller-owned ArrayBuffers or a reusable WebGPU staging buffer.
- d06a557: Add native EON diffuse reflection with independently transformed roughness textures on both GPU renderers and glTF import and export through KHR_materials_diffuse_roughness.
- 5b6e2c6: Add runtime scalar and vector value selection to typed native shader graphs on WebGL2 and WebGPU.
- 3b80f47: Sum a scalar or vector storage prefix in a bounded WebGPU loop whose length can vary per fragment.
- 19a75fc: Render dielectric clearcoat with direct and environment lighting. Preserve scalar clearcoat strength and roughness when importing and exporting glTF materials.
- bc4d146: Add scalar relational and equality comparisons to typed shader graphs on both raster backends.
- 4bafe52: Project native scalar volume textures into render targets using maximum intensity or gradient-lit isosurfaces on WebGL2 and WebGPU.
- 5f2ae4b: Expose destination pixel centers and full physical target dimensions to screen shader graphs.
- eb08d7d: Expose the active screen pass viewport rectangle to shader graphs.
- 7f04afd: Support a second UV stream and independent texture-coordinate selection for all five standard material maps, including GLB import/export and masked picking and shadows.
- 4f086d5: Select a directional shadow by light index in native surface shader graphs on WebGL2 and WebGPU.
- 3d4f60d: Apply scalar or RGB shadow transmission to one directional, spot or point light in a classic material graph. The binding follows the light across changes in scene order, viewport layers and shadow atlas allocation.
- e235976: Add componentwise power, floor-based modulo, and two-argument arctangent to native shader graphs.
- 0f3ddde: Count set bits, leading zeros, and trailing zeros in signed and unsigned scalar and vector shader expressions on WebGL2 and WebGPU.
- ee3ed12: Compile signed vertex clip distances, grouped clipping planes, smooth alpha edges, and portable fragment builtins. Use hardware clipping when the WebGPU device supports it.
- ec9489f: Add horizontal and vertical fragment derivatives and filter width to native scalar and vector shader graphs.
- 63f4817: Support 2×2 shader graph matrices, matrix algebra, and packed uniforms on both GPU backends.
- 92b39c4: Invert nonsingular square matrices in native shader graphs on WebGL2 and WebGPU.
- dbc9581: Blend scalar endpoints with per-component vector weights in shader graphs.
- be526b1: Run material callbacks around visible node-material draws on both GPU renderers, with per-frame, per-view and per-object updates.
- 42566fb: Add explicit texture gradients for fragment-stage texture sampling across WebGL2 and WebGPU.
- 9366f96: Support explicit mip levels and fragment mip bias in shader graphs, including vertex texture sampling at an explicit level.
- 05f671d: Query a bound texture’s mip width and height in shader graphs on WebGL2 and WebGPU.
- b490ef2: Reinterpret scalar and vector shader values between 32-bit float, signed and unsigned integer representations on WebGL2 and WebGPU.
- 0481caa: Add distance, cross product reflection, refraction, normal orientation, clamping and smooth interpolation to native shader graphs.
- 5eac876: Shadow receivers apply `light.shadow.bias` as three.js r187's raw depth addend on the receiver's reference depth, in the shadow map's own windowed `[0, 1]` depth space, on both backends and every receiver branch (single map, atlas cascade, extra sun, spot and point tiles). Previously the bias was subtracted from the receiver and, on the perspective spot and point atlas paths, scaled by `far − near` first, so the same value produced different shadow edges than r187. A positive bias now darkens; scenes tuned under the old reading should negate previously positive biases and divide old view-space offsets by `far − near` — see the migration note in `docs/guides/three-light-functions.md`.
- cfb2598: The WebGPU shadow caster pass now consumes the render item's shared
  `ShadowCutout` snapshot (#1387a): the depth-pass test is the caster
  material's `alphaCutoff`, or r187's fixed 0.5 approximation of
  `alphaToCoverage` (which overrides an explicit cutoff, as r187's
  `WebGLShadowMap` overrides `material.alphaTest` when copying it onto the
  shadow depth material), and the base factor before map alpha is the constant
  1 — r187's cloned `MeshDepthMaterial` keeps opacity 1 and never copies the
  caster's opacity. A fragment whose map alpha sits below the test writes no
  shadow depth, so the receiver texel under the hole stays lit; a caster with
  no map still writes its whole silhouette. The old wholesale drop of a caster
  whose surface alpha sat under its cutoff is gone — the caster draws and
  discards per fragment, matching the WebGL2 caster pass.
- 0c2f150: Display live shadow-map depth for a selected light, cascade or point-light face in a destination rectangle on WebGL and WebGPU.
- ef529cd: Update selected compressed array layers across their authored mip chain on WebGL2 and WebGPU while retaining unchanged layers.
- f277544: Render sprite alpha cutoffs and object-space hashed transparency on both GPU backends and restore these settings from Three.js SpriteMaterial JSON.
- 37df1eb: Add object-space hashed transparency for standard and unlit standard surfaces on both GPU backends.
- 8077076: Add baked RGB irradiance light maps to StandardMaterial with independent UV selection, intensity and native WebGL2/WebGPU sampling.
- b4a19ed: Translate, scale and rotate each standard-material texture slot independently. glTF imports preserve KHR_texture_transform on the first UV set, including shared textures.
- caf5644: Add StorageBufferAttribute and StorageInstancedBufferAttribute, the native counterparts of the classes three/tsl exports from src/renderers/common/: count × itemSize elements of a typed-array class (default Float32Array), or a caller's typed array itself as the buffer with itemSize still applied. WebgpuRenderer.createComputeBuffer accepts an attribute option whose packed array sizes and fills the allocation, mirroring r187's renderer-side upload of a storage attribute.
- d02aa0f: Add a red-channel thickness-scattering material with Blinn–Phong reflections and directional, point and spot illumination. Expose model and view-projection matrices to surface shader graphs.
- f71b130: Copy rectangular or layered GPU texture regions between explicit source and destination mip levels.
- 3ce73d9: Copy source texture mip regions directly into single-sample render targets on both GPU backends.
- 006d454: Import textured Three Object JSON scene backgrounds and environment lighting, including cube and panorama sources, screen UV transforms, and independently oriented cube lighting on WebGL and WebGPU.
- 832aa9e: Add refractive rim, two-band, hatching and dotted toon styles with vertex-interpolated shader expressions and lower-left framebuffer coordinates.
- 362627d: Composite a shadow-only material over opaque or transparent backgrounds on both GPU renderers, with adjustable tint and opacity.
- b6daf78: Add front, back and double-sided triangle materials with reflected winding, two-sided lighting and independent shadow caster sides. Triangle materials now default to front-sided.
- e880317: Add scene-selectable variance shadow filtering with adjustable radius, variance floor and light bleed suppression on both native rendering backends.
- ed63bc0: Read vec3 storage arrays from node materials with packed CPU triples and aligned WebGPU compute-buffer bindings.
- 3d4f60d: Read bounded storage buffers in surface vertex shaders, including buffers written by compute. Reflect raster-stage use per binding and select bind group layouts and ranges to match the active graph.
- 06d339c: Preserve authored vertex tangent frames in native meshes, glTF import and export, geometry processing and both GPU backends.
- 0f0c456: Add camera-depth scene fog to WebGL and WebGPU. Choose a linear range or an exponential-squared density to blend mesh, sprite and particle colors into a linear RGB fog color.
- ee594e0: Resolve native metallic-roughness materials with alpha cutouts, UV transforms, mapped surface normals, occlusion, emissive, specular, clearcoat and sheen through WebGPU primitive visibility.
- e265118: Opt into copying current WebGPU canvas pixels before presentation with the canvasCapture initialization option.
- 2c6b769: Copy rectangular regions of resolved WebGPU render targets into authored 2D texture mips.
- 6f20cbd: Render indexed and non-indexed meshes from GPU-written indirect command buffers in color, shadow and picking passes.
- 3a1af69: Cull and select static meshlets in WebGPU compute and submit packed indirect draw commands.
- 55dfb53: Support reversed camera depth on WebGPU, including GPU picking, meshlet visibility, depth-aware effects and floating-point attachments.
- 4c6a795: Add reusable GPU bitonic and counting sorts with ordered permutations and a stable CPU counting fallback.
- 29383ef: Bind 2D and 3D WebGPU storage textures in compute passes, read image slices, and sample GPU-written texels directly from node materials.
- 0f344aa: Expose `WebgpuRenderer.supportsSubgroupIndex` to detect support for workgroup-local subgroup ordinals and counts in WGSL compute kernels.
- ee3ed12: Enable subgroup operations on WebGPU adapters that advertise them and expose live device feature queries.
- 79c0398: Render static meshes and GPU-selected meshlets into an integer visibility buffer, then reconstruct and shade visible primitives with native unlit, Lambert, or programmable materials.

### Patch Changes

- 2b52207: Use authored tangent directions and handedness for Lambert and Phong tangent-space normal maps. Both raster backends select the frame per geometry, including shared materials and mirrored transforms.
- f6f1f5e: Add camera-facing textured sprites with anchored screen rotation, perspective scaling, and matching CPU and GPU picking.
- 8977dbc: Bind live camera transforms, projection, clipping planes and viewport state to surface shaders. Preserve each WebGPU graph's named uniform bindings when multiple graphs share compiled shader code.
- 62f76e1: Orient imported Lambert and Phong lighting on back and double-sided surfaces.
- e75111f: Expose punctual light decay to typed shader graphs and honor the authored exponent on point and spot lights in classic materials.
- e75111f: Support rectangular projectors, projected RGB slides and asymmetric IES profiles in authored classic lighting graphs. Apply the spotlight projection aspect when sampling IES azimuth.
- 5d9b1b0: Attenuate direct diffuse light by the fraction reflected at the dielectric interface, including tinted specular, intermediate metalness and retroreflection.
- c5e1617: Write normal transforms directly into draw and instance buffers on both native GPU backends.
- ef24b1b: Support per-object depth overrides in color and picking passes and preserve them in scene documents.
- ce45822: Honor authored geometry instance counts when drawing named instance-rate streams, including Three.js geometry JSON imports.
- fa16446: Compensate direct GGX base specular lighting for energy lost to multiple scattering, using roughness and the viewing angle.
- 58f2367: Clip mesh subtrees with inherited world or local planes, matching GPU picking and depth, with independent shadow clipping.
- aa86b77: Use independently authored roughness and metalness texture sources and UV transforms on standard and physical materials, including Three JSON and MaterialX imports.
- 7f1cb98: Render view-dependent mesh outlines from expanded back faces, including per-group ink styles and active morph and skeleton poses. Surface shader graphs can read the current model-to-clip transform.
- 83f0e6d: Pick skinned meshes with more than 48 joints in texture mode at their posed locations on WebGL2 and WebGPU.
- 60ab093: Author MaterialX gradient, cell, fractal, Worley and unified procedural noise in native shader graphs on WebGL2 and WebGPU.
- 51c7e5e: Add indexed point clouds with perspective or fixed sizing, textured vertex colors and alpha-tested ID picking on both native backends.
- 6177ff3: Expose supported BC7, ETC2 RGBA and ASTC 4×4 engine formats to Basis texture selection, request adapter compression features at WebGPU initialization, and sample incomplete authored mip chains on WebGL.
- f494ffb: Reconstruct Three.js BatchedMesh scene records with sparse handles, full-precision transforms, per-instance RGBA, visible draw ranges and per-camera frustum selection.
- 7d6473c: Evaluate orthographic Standard material highlights with the camera's parallel world-space viewing direction.
- bbce70e: Honour Three texture JSON sampler flags on import and GPU upload: only an explicit r187 `""` colour space sets `colorSpaceJson`, and both renderers apply `premultiplyAlpha` and `mipmapsAutoUpdate`.
- ee3ed12: Read coordinates inside one-pixel point primitives and shade sized PointCloud sprites with a surface shader graph.
- 9b68795: Support authored point and spot attenuation with configurable decay, smooth cutoff and spot penumbra, including lights imported from Three.js Object JSON.
- 1d532e6: Cast deformed shadows from texture-palette meshes with more than 48 joints. WebGPU shares each frame's palette across shadow tiles and colour views.
- fdc6fd9: Credit r187 `ScreenNode` remainder exports and `RenderOutputNode` with native shader helpers and dual-backend comparison fixtures.
- d331020: Apply six tone-mapping curves to shader RGB or RGBA using explicit shader exposure or a live renderer exposure binding.
- 8977dbc: Expose typed vertex and instance buffer fields, matrix columns and indexed vertex colors in shader graphs. Missing color sets resolve to opaque white.
- c5fefc7: Preserve authored tangent frames, signed green channels and mirrored UV orientation for base and clearcoat normal maps in both renderers and glTF exchange.
- 2af9b9b: Apply shadow alpha cutoffs to deformed lit and unlit meshes with uniform and texture joint palettes.
- 382ccda: Pass vertex joint indices and weights into the skinning helper in GPU-skinned color shaders.
- bda2ca1: Light furnished glazing with the active scene's cube environment, and sample baked masonry soot and pane dust in world space as towers move.
- 7b714e9: Apply the spotlight shadow camera's roll to the projected image and rectangular light footprint on WebGL2 and WebGPU.
- 9f0d232: Match the camera-relative first overlap and smooth shadow transitions of r187 sunlight on both GPU backends.
- 55990c8: Report effective canvas antialiasing separately from offscreen multisampling. Preserve WebGPU canvas dimensions across device recovery and validate raster source dimensions even on clean updates.
- 3d4f60d: Author typed shader literals from booleans, vectors, matrices and numeric components. Preserve input types and requested precision in graph JSON and apply numeric precision qualifiers in WebGL.
- 9ad26b7: Reject unrecognized compute buffer access modes before creating a writable binding.
- 49c4c10: Share raster viewport resolution between rendering, capture and picking. Adjacent normalized views meet at the same pixel on odd-sized targets, and a failed pick update invalidates earlier results.
- d32f8f1: Preserve boundary voxels when generating odd-sized volume mipmaps and filter sRGB volume colors in linear light.
- dcc1742: Limit the bone palette texture upload source to the rows used by the frame, including after an oversized draw is skipped.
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

### Minor Changes

- 3f48b1d: Add waypoint planning and steering, opt-in HarfBuzz text shaping, GPU raster snapshots, CPU skinning integrated with picking/culling/serialization, shader composition and diagnostics, regional/host texture updates and preparation, and WebGL normal/occlusion maps with glTF factors. Preserve default entry-point WASM isolation and explicitly retain unfinished roadmap items.

### Patch Changes

- 5737b7e: Add bounded raw gzip asset loading through an injected streaming decoder. Isolate asynchronous texture residency by GPU allocation and preserve identity shaping for custom character atlases without glyph-ID maps.

  Skip winding tests for points outside ring bounds, preserving exact containment while reducing disjoint-path fill work.

- Updated dependencies [b3ec9d6]
- Updated dependencies [3f48b1d]
  - @fourjs/render@0.1.0

## 0.0.2

### Patch Changes

- @fourjs/render@0.1.0
