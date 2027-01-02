# @fourjs/materials

## 0.3.0

### Minor Changes

- ed2da1b: Shade lines, dashes, points, sprites and shadow catchers with typed material nodes on WebGL and WebGPU. Support projected point centers, size attributes and camera-facing sprites with custom clip coordinates.
- ed2da1b: Bind typed mesh node materials to fourJS lighting, normal and matcap graphs on WebGL and WebGPU. Add typed MaterialX operations, scene lighting, fog, depth and texture filters. Support an optional positional light budget and authored vertex positions in native graph builders.
- ed2da1b: Compose reusable typed shader expressions through `Fn` and `overloadingFn` on WebGL2 and WebGPU. Share the native function layout validator and keep a graph builder reusable after a rejected recursive call.
- ed2da1b: Expose classic, toon, matcap, radial and shadow receiver materials and prefiltered scene environments through optional compatibility imports. Add opt-in hemisphere and vertex displacement support to native lighting graphs and recognize scene-lit toon surfaces in outline passes.

### Patch Changes

- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
  - @fourjs/math@0.4.0
  - @fourjs/core@0.2.2

## 0.2.3

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/math@0.3.1

## 0.2.2

### Patch Changes

- 8dbf01c: Security review fixes for content that an application loads.

  - glTF and manifest references such as `\\host/x` or `" https://host/x"` no longer pass as relative. A backslash in a relative glTF URI resolves as `/`.
  - The glTF loader has two new limits: `maximumAccessorBytes` (default 16 × `maximumBytes`) for all accessor reads of one document and `maximumTextureBytes` (default 32 × `maximumDecodedBytes`) for all decoded textures. `Infinity` turns either off.
  - A TIFF's size budget covers all its tiles together. LUT, USDA and XML text is read in linear time. A ZIP entry cannot declare more than deflate can produce.
  - An animation track path cannot name `__proto__`, `constructor` or `prototype`. One `advance` walks at most 10,000 loop wraps of a clip.
  - Rapier, Box2D and PhysJS adapters check a snapshot before they replace the live world, and cap the per-step iteration counts a snapshot may set. A replay may declare at most `MAXIMUM_REPLAY_STEPS` steps. A soft body from a file is limited in particles and solver passes.
  - Renderer `resize` throws a `RangeError` for a non-finite size and clamps the buffer edge to `MAXIMUM_SURFACE_DIMENSION`. Shader programs and pipelines that no live shader graph uses are released. Shader snippet expressions are limited to 256 nesting levels and 1024 operands.

- dea2ce0: Handle transparent and zero-divisor blend endpoints, infer WGSL local types and honor named shader defaults. Check all vector lanes in shaderDefined and freeze noise parameter bindings.
- Updated dependencies [cd754e0]
  - @fourjs/core@0.2.1

## 0.2.1

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [86bf817]
  - @fourjs/math@0.3.0
  - @fourjs/core@0.2.0

## 0.2.0

### Minor Changes

- 7802601: Bind affine UV matrices on standard-material texture slots. Material exporters report shear when a destination transform cannot represent it.
- 418d665: Support material alpha-to-coverage on multisampled native targets, including smoothed cutout edges.
- aa86b77: Shade rectangular emitters separately from punctual and directional lights in custom surface lighting models. The area response receives the center, oriented half-edges and emitted linear radiance.
- 5c5f11b: Allow reflected and refracted cube directions to use a displaced local position and an authored view-space normal.
- f5ee5a3: Render backlit dielectric surfaces with independently textured diffuse transmission and preserve KHR_materials_diffuse_transmission through glTF import and GLB export.
- c27b066: Add ToonMaterial with banded direct lighting and optional red-channel light-response ramps on WebGL2 and WebGPU.
- f63676c: Add bicubic 2D texture sampling with explicit fractional mip levels or normalized filtering strength.
- d42836c: Allow per-fragment early exit from a bounded shader fold using the current value and iteration index.
- eb8352f: Support per-fragment continue predicates in bounded shader folds.
- 9b3d662: Build bounded scalar/vector folds with live per-fragment iteration counts as serializable shader expressions.
- 385daef: Add a typed shader graph helper for box-projected environment reflections.
- faf907d: Expose r187's BSDF family as graph helpers — `BRDF_GGX` with its isotropic and
  anisotropic branches, `BRDF_Lambert`, `BRDF_Sheen`, `D_GGX`,
  `D_GGX_Anisotropic`, `F_Schlick`, `Schlick_to_F0`, the two Smith visibility
  terms, `DFGLUT`, `getGeometryRoughness` and `getRoughness` — and ship r187's
  16×16 RG16F DFG table as `GGX_DFG_LUT_HALVES` / `ggxDfgLutBytes()`.
- 61a22db: Shade native materials from view-relative capture spheres, with optional albedo and tint, on WebGL and WebGPU.
- f2b0540: Fit shared images independently to material surfaces with centered contain, cover and fill UV transforms.
- c21cb06: Render wavelength-dependent refraction on both GPU backends and preserve KHR_materials_dispersion through glTF import and GLB export.
- 8fb4f29: Restore masked and hashed alpha for classic materials, including separately transformed green-channel alpha maps.
- 544a0bf: Restore rotated environment reflection, refraction and blending for imported Lambert and Phong materials.
- 24f0502: Author per-fragment ambient visibility and diffuse irradiance for opaque Lambert, Phong and toon lighting graphs. Material AO maps also attenuate the incoming irradiance.
- 33a5305: Restore baked lighting and ambient occlusion in Lambert and Phong materials.
- 62f76e1: Orient imported Lambert and Phong lighting on back and double-sided surfaces.
- 4e87950: Clamp the ordinary Phong shininess uniform before computing its lighting response. Expose the effective Phong exponent and scaled wide-line distance to shader graphs. Also expose clip-space expansion for particle sprites with per-instance pixel sizes.
- 0968724: Restore normal and bump mapping on imported classic lit surfaces.
- 75e2414: Read secondary UVs in surface graphs and restore independent classic material texture transforms from Three.js JSON.
- 46c6e82: Support independent clearcoat strength, roughness and normal maps on WebGL and WebGPU and preserve their selected UVs and transforms through glTF import and binary scene export.
- d09c278: Support homogeneous clip-space vertex outputs and camera-facing billboards with world-space center overrides and independent axis tracking.
- c097830: Add the r187 `nodes/code` helpers as an authoring-time snippet compiler:
  `shaderCodeNode` / `ShaderCodeNode` (`code`), `shaderExpressionNode`
  (`expression`), `shaderFunctionNode` / `ShaderFunctionNode` (`FunctionNode`),
  `shaderFunctionCallNode` (`FunctionCallNode`) and `shaderCall` (`call`).

  Spec §60 (revision 1.11, RFC 0001 Q1) forbids a source-string material at every
  tier, so these helpers read a small closed arithmetic subset — literals,
  parameters, locals, `+ - * /`, swizzles, scalar/vector construction, calls and a
  final `return` — into graph nodes at authoring time. A backend still compiles
  only the `ShaderGraph`, so the compiled program never contains the source text.
  `out`/`inout` parameters, control flow, samplers and matrices are refused rather
  than approximated.

- 8253083: Enable conditional fragment discard from scalar coverage expressions in surface shader graphs.
- 3e0be1b: Add custom material blending with independent color and alpha equations, factors, and a dynamic RGBA constant on WebGL2 and WebGPU.
- 2aef0a7: Add configurable depth-limited RGBA blur and fragment coverage for screen graphs on both native GPU backends.
- 9d78f23: Select depth-safe refraction coordinates in native surface and screen shader graphs.
- 225d9ff: Support dielectric specular tint, strength and maps in glTF import, GLB export and both native GPU renderers.
- 44f78c6: Render anisotropic GGX highlights and import and export glTF KHR_materials_anisotropy factors, direction maps and rotations.
- e58eb4d: Sample directional shadow visibility in native surface node graphs. Sunlit water receives shadows on its scattering and diffuse lighting while preserving reflected light.
- 5bcaaba: Support red-channel vertex displacement in radial distance materials and their Three JSON import, with live scale and bias.
- 8977dbc: Read the live rendered model or an explicit scene node's transforms, world-space radius, and per-camera matrices in surface shader uniforms. Interpolate mesh positions and directions in local, world, view and clip coordinates. Read flat, smooth and authored mesh normals in view and world space and transform them with an inverse-transpose normal matrix. Access the original tangent attribute and its handedness, and read mesh tangents and bitangents in local, view and world space.
- c4015b0: Sample painted drawable HTML children as native textures. Each element updates on its own canvas paint events, supports resize and mipmaps, and retains caller-owned DOM and event listeners when disposed.
- a4fed00: Find the first matching value in a shader storage prefix with a runtime WebGPU loop that breaks on a match.
- 4afa2e1: Support per-triangle flat shading on classic Lambert and Phong materials, including authored Three material JSON.
- 6caa6fe: Add `shaderTslFn` (the r187 `Fn` factory) and `shaderTime` (the r187 `time`
  uniform) to the native shader graph surface. `Fn` defers the body until the call
  is materialized into the graph and refuses a declaration nobody invoked, the
  way r187's `FnNode.generate` does; `time` reads a `shaderTime` float uniform
  the host writes from `ShaderFrameClock.time` once per animation frame.
- 2645d42: Preserve double-sided glTF materials on scene import and export, and honor material sides in triangle-ray and GPU ID picking, including reflected geometry.
- 225d9ff: Import, render and export KHR_materials_unlit with UV selection, vertex RGBA, embedded textures and glTF alpha modes.
- 62862c0: Add the r187 `js(src, includes)` helper as `shaderJs` / `ShaderJsNode`, the
  host-only member of the `nodes/code` family: a `js` code node never compiles as
  a WebGL or WebGPU fragment, so the helper parses one closed arithmetic subset of
  the JavaScript source — decimal literals, parameters, unary `+`/`-`,
  `+ - * /`, parentheses, and calls to the named declarations its includes carry —
  and evaluates it on the CPU. Control flow, assignment, member access and every
  other JavaScript construct are refused rather than approximated; no source text
  is ever handed to `eval`, `Function` or a backend.
- 5520313: Support the six hyperbolic and inverse hyperbolic functions in shader graphs.
- 9ad26b7: Preserve independent signed tangent-space X and Y scales on standard and physical material normal maps, including clearcoat, across Three material import and both GPU renderers. glTF normal textures require equal axis magnitudes.
- 571bf8f: Support independent sampler addressing along texture axes and preserve glTF wrapS and wrapT.
- 766a6d1: Reconnect named shader inputs, array operands, vector components and texture gradients from the graph inspector.
- b5bd0ef: Read, sum and search signed and unsigned integer storage buffers in WebGPU node materials. CPU arrays preserve all 32 bits and three-component vectors use the same layout as WGSL compute buffers.
- 8f53578: Support integer bitwise operators, shifts, and unsigned PCG seed hashing on both shader backends.
- 7d26fb6: Add signed and unsigned RGBA8 texture storage and exact pixel-coordinate loads in native surface shader graphs.
- 7f1cb98: Render view-dependent mesh outlines from expanded back faces, including per-group ink styles and active morph and skeleton poses. Surface shader graphs can read the current model-to-clip transform.
- 822b685: Render thin-film iridescence with independent strength and thickness maps, and round-trip KHR_materials_iridescence in glTF scenes.
- c469afd: Inspect live 2D, cube, array and volume textures in a scene with TextureHelper. Surface node materials can sample cube directions, array layers and volume coordinates on both GPU backends.
- 8977dbc: Bind live object properties, scene metadata, renderer settings and textures to shared node materials per draw.
- c6a7108: Add `shaderLtcUv`, `shaderLtcEvaluate` and `shaderLtcEvaluateVolume` — the TSL rectangular-area-light helpers r187's `nodes/functions/BSDF/LTC.js` exports — with a dual-backend comparison against `three@0.187.0`.
- 7149ee7: Map picked UVs through texture transforms, sampler wrapping and image orientation on the CPU.
- 0c4f4c1: Lit and unlit materials now accept a shadow-only `alphaCutoff` for their base map.
  Both GPU backends also project masked sprite quads with their atlas UVs.
  `alphaToCoverage` uses the r187 shadow threshold of 0.5. Sprites without
  a mask remain excluded from the shadow pass.
- a694014: Support independently transformed alpha maps, alpha tests and stochastic alpha hash on native and Three JSON matcap materials.
- 612e5af: Support the default view-relative matcap gradient, texture transforms and authored Three matcap material JSON.
- 721af65: Read unfiltered 2D color texels at explicit pixel coordinates and mip levels in native surface shaders.
- e78920c: Select a material's forward-depth comparison for color and GPU mesh picking. Coplanar fragments now pass the default less-or-equal test on both GPU backends.
- 200084e: Support flat-shaded Standard and Physical surfaces, including live toggles and import from Three material JSON.
- 8d65847: Fetch a color texel by array layer or volume slice at an explicit mip level in native surface shaders.
- 41891f4: Apply slope-scaled and constant polygon depth offsets to filled surfaces and their GPU picking passes.
- 1c706a9: Add retroreflective base lighting to physical materials under direct lights and environment maps, including Three physical material JSON import.
- 225d9ff: Render a Charlie sheen layer on WebGL and WebGPU and round-trip Khronos glTF sheen factors and independently transformed maps.
- 6feba6e: Gather one channel from the four neighboring 2D color texels in a surface fragment shader.
- e335194: Share live typed uniform values across node materials with binding, cloning, detachment and disposal.
- 8a0488a: Support live per-material visibility, including shared materials, individual mesh groups and Three material JSON.
- 385daef: Support omitted operands in native shader arithmetic and typed MaterialX add, multiply, and divide nodes.
- eab9b0f: Read render time and frame numbers in unlit MaterialX graphs, derive tangent-space normals from scalar heights and UVs, and decode sRGB image inputs in linear Rec. 709 documents.
- 385daef: Add live RGB and HSV shader expressions and support MaterialX color3 conversion nodes with constant and sampled inputs.
- 0bfc4ea: Build MaterialX directional and four-corner ramps, filtered splits and UV placement in native graphs and unlit MaterialX documents.
- 60ab093: Author MaterialX gradient, cell, fractal, Worley and unified procedural noise in native shader graphs on WebGL2 and WebGPU.
- eab9b0f: Support signed power, angle, contrast, smooth thresholds and conditional selection in MaterialX shader graphs and imported numeric nodes. Named and numbered channels can be selected directly in authored graphs.
- 0bfc4ea: Rotate authored MaterialX vectors in degrees, evaluate signed floor modulo and color inversion, and honor omitted operands in subtraction, modulo and power.
- 15942f9: Bind typed vertex and instance attributes to surface shader graphs on WebGL and WebGPU, including normalized integer data and versioned updates.
- 24f0502: Build and reuse distinct shader expressions for named parts of a material graph, including nested layers.
- d69eb39: Add typed integer constants and packing operations for half, normalized and signed or unsigned byte lanes, including packed dot products on both backends.
- 51c7e5e: Add indexed point clouds with perspective or fixed sizing, textured vertex colors and alpha-tested ID picking on both native backends.
- 4afa723: Reconstruct view normals at depth boundaries and classify background fragments in forward- and reversed-depth screen graphs.
- 225d9ff: Render dielectric absorption with green-channel thickness maps and preserve KHR_materials_volume through glTF import and GLB export.
- 8cad0d7: Assign shader graph locals while retaining previous reads. Reusable functions preserve mesh indices, integer texture formats and storage bindings.
- c3b3c1b: Blend double-sided transparent triangles in back-to-front face order on WebGL and WebGPU, with a forceSinglePass option for flat surfaces.
- 60f6997: Add the r187 `nodes/display` pass constructors as native helpers: `PassNode`
  with `COLOR` and `DEPTH` scopes, the `pass`, `depthPass` and `passTexture`
  factories, and `toonOutlinePass` / `ToonOutlinePassNode`, which paint an
  inverse-hull silhouette behind meshes shaded by `ToonMaterial` or
  `createToonShaderMaterial`. `createToonShaderMaterial` materials are now
  recognised through `isToonShaderMaterial`.
- fcabc01: Add the r187 disk shadow filters as native shader-graph helpers:
  `shaderPcfShadowFilter` (r187 `PCFShadowFilter`) and `shaderPointShadowFilter`
  (r187 `PointShadowFilter`). Both sum five Vogel-disk taps rotated per fragment
  by interleaved gradient noise; the point filter displaces the taps in the
  tangent frame around the light-to-fragment direction and recomputes each tap's
  reference depth with the cube face's largest-absolute-component divide. Both
  GPU backends match the r187 filters texel for texel in the new disk-filter
  fixture, against an independent CPU oracle.
- 70a89bf: Fit UV transforms before an image has loaded by using a square placeholder aspect.
- 225d9ff: Render screen-space physical transmission on WebGL and WebGPU and exchange its factors and textures through glTF.
- ee3ed12: Read coordinates inside one-pixel point primitives and shade sized PointCloud sprites with a surface shader graph.
- 6813693: Package r187's per-node point and sprite material overrides as graph helpers:
  `shaderPointSpriteNodeClipPosition` applies `PointsNodeMaterial`'s
  `positionNode` and `scaleNode` fields to a sprite-drawn point, and
  `shaderSpriteNodeClipPosition` applies `SpriteNodeMaterial`'s fields for an
  axis-aligned orthographic view. Both are compared texel by texel against r187
  `PointsNodeMaterial` and `SpriteNodeMaterial` on WebGL 2 and WebGPU
  (#1403a).
- 41703b7: Add mutable runtime-indexed uniform arrays for floating point, matrix and exact integer data.
- af40637: Add shader expression helpers for signed powers, real cube roots, reciprocals, absolute differences and squared magnitudes.
- 751be72: Composite premultiplied shader output over a render target on WebGL2 and WebGPU.
- e75111f: Add shaderChecker for procedural two-by-two checker patterns using mesh UVs or custom coordinates.
- bd578b4: Use BundleGroup to reuse eligible WebGPU unlit draws with live transforms and colors. Preserve the group across scene copies and document round trips. Choose explicit depth predicates in nearest planar and cube shadow graphs.
- b25f644: Register before- and after-pipeline callbacks through `ShaderEventNode.setup` in caller-provided contexts. Rebuilding a pipeline repeats registration as in r187.
- 7ea7f88: Preserve untextured physical layers, blend state and vertex usage hints in Three Object JSON. Import signed and unsigned integer byte textures and premultiplied blending on basic materials. Support explicit WebGL2 allocation hints, flat and centroid graph interpolation, and correct WebGPU render pass end timestamps.
- a85b9b6: Import custom blending, packed RGBA texels and constant inputs on six more r187 node materials. Merge typed uniform snapshots, decode RG and GA normal maps, and read or write WebGPU storage texture arrays at each mip level.
- 5239f49: Add a world-space radial distance material with independent reference, near/far interval and alpha textures, including Three MeshDistanceMaterial JSON import.
- 9ad26b7: Inspect direct uses of shader graph expressions separately in vertex and fragment stages, including specialized branches and interpolated values.
- 4551e0d: Map scalar and vector shader values between ranges with optional clamping.
- 3d4f60d: Update selected lanes of floating-point shader vectors using immutable component replacement, including swaps that read from the original vector.
- aa86b77: Author direct and indirect lighting responses for classic surface graphs and optionally transform their sum before emission. The model receives world-space surface data, shadowed incident light and diffuse irradiance on WebGL2 and WebGPU.
- d06a557: Add native EON diffuse reflection with independently transformed roughness textures on both GPU renderers and glTF import and export through KHR_materials_diffuse_roughness.
- 5b6e2c6: Add runtime scalar and vector value selection to typed native shader graphs on WebGL2 and WebGPU.
- 3b80f47: Sum a scalar or vector storage prefix in a bounded WebGPU loop whose length can vary per fragment.
- 8d7f654: Select shader values using ordered runtime cases with grouped scalar labels and a default result.
- 19a75fc: Render dielectric clearcoat with direct and environment lighting. Preserve scalar clearcoat strength and roughness when importing and exporting glTF materials.
- bc4d146: Add scalar relational and equality comparisons to typed shader graphs on both raster backends.
- 99d6c75: Compose scalar shader predicates with logical conjunction, disjunction, exclusive disjunction and negation.
- 32d1d97: Add object, render, frame and manually refreshed uniform groups to node material draws. Application steps and standalone multi-pass frames now provide a shared frame boundary for scheduled uniforms.
- e3749ab: Override default texture coordinates in nested graph builders and sample reusable coordinate-dependent expressions.
- af313f4: Instantiate individual expressions from a saved shader graph with typed input replacements. Reuse shared dependencies, selected compile-time branches and named resources in the destination material.
- 736d6f8: Compare the r187 screen factories (`frontFacing`, `screenCoordinate`, `screenSize`, `screenUV`, `viewport`) against named r187 imports on WebGL2 and WebGPU and add the `shaderFrontFacing`, `shaderScreenCoordinate`, `shaderScreenSize` and `shaderViewport` graph helpers. `writeEffectViewport` reports r187's top-origin viewport y while effect-rect authoring stays bottom-origin.
- 5f2ae4b: Expose destination pixel centers and full physical target dimensions to screen shader graphs.
- b5b374b: Add path-distance UVs to constant-pixel-width line geometry and a shader coverage mask for runtime dash length, gap, scale and offset.
- eb08d7d: Expose the active screen pass viewport rectangle to shader graphs.
- 7f04afd: Support a second UV stream and independent texture-coordinate selection for all five standard material maps, including GLB import/export and masked picking and shadows.
- 4f086d5: Select a directional shadow by light index in native surface shader graphs on WebGL2 and WebGPU.
- 3d4f60d: Apply scalar or RGB shadow transmission to one directional, spot or point light in a classic material graph. The binding follows the light across changes in scene order, viewport layers and shadow atlas allocation.
- 24f0502: Report the offending node ID for shader graph validation failures. Builders can capture authoring frames to locate expressions that fail during later graph or material construction.
- ba0ddad: Reflect shader literal and texture channel types, call shader functions by argument name, and compose input overrides across build scopes. The texture inspector recognizes single-channel block textures. Diagnostic checksums accept text and numeric sequences.
- e235976: Add componentwise power, floor-based modulo, and two-argument arctangent to native shader graphs.
- 0f3ddde: Count set bits, leading zeros, and trailing zeros in signed and unsigned scalar and vector shader expressions on WebGL2 and WebGPU.
- ee3ed12: Compile signed vertex clip distances, grouped clipping planes, smooth alpha edges, and portable fragment builtins. Use hardware clipping when the WebGPU device supports it.
- f5b352e: Support color adjustment, posterization and ASC CDL grading in shader graphs.
- a827e74: Support burn, dodge, screen, overlay and straight-alpha source-over color blending in shader graphs.
- cea50ea: Generate repeatable scalar noise from two-dimensional shader coordinates.
- 8b7be58: Use surface reflection for cube texture lookups with no supplied direction and support refracted lookups from the active camera.
- 66c09e5: Transform and normalize shader directions and convert view-space normals to world space.
- 6e491b7: Generate interleaved gradient noise and rotated Vogel disk samples in shader graphs.
- ec9489f: Add horizontal and vertical fragment derivatives and filter width to native scalar and vector shader graphs.
- 0f344aa: Build shared shader fragments once per graph and isolate repeated constructions when they need distinct bindings.
- f57fb74: Dispatch reusable shader functions by domain, arity and argument type, including scalar and vector argument conversions.
- 7b714e9: Add range, exponential density and world-height fog factors for typed shader graphs and an alpha-preserving fog color mix.
- 63f4817: Support 2×2 shader graph matrices, matrix algebra, and packed uniforms on both GPU backends.
- 8977dbc: Expose live physical and classic material factors, texture channels and shading normals to shader graphs.
- 92b39c4: Invert nonsingular square matrices in native shader graphs on WebGL2 and WebGPU.
- a4dd6d2: Query a texture's maximum mip level from its base width and height in shader graphs.
- dbc9581: Blend scalar endpoints with per-component vector weights in shader graphs.
- 34182d0: Inspect emitted GLSL and WGSL declarations by graph node ID. Include integer, mat2, and mutable storage declarations in shader source maps.
- 76aa320: Pack and unpack shader normals as linear RGB and reconstruct tangent-space normals from signed XY.
- 80b4217: Generate sine, square, triangle and sawtooth waveforms in shader graphs.
- 7c052b2: Rotate shader positions in two dimensions or around three Euler axes in any order.
- 91f1272: Add parabola, gain, asymmetric power and sinc shaping functions to shader graphs.
- 24f0502: Expose the ordered names and exact numeric types of reusable shader function inputs.
- f900467: Build tangent frames from shader derivatives or authored matrix columns, displace parallax UVs and evaluate anisotropic bent normals.
- 42566fb: Add explicit texture gradients for fragment-stage texture sampling across WebGL2 and WebGPU.
- 9366f96: Support explicit mip levels and fragment mip bias in shader graphs, including vertex texture sampling at an explicit level.
- 05f671d: Query a bound texture’s mip width and height in shader graphs on WebGL2 and WebGPU.
- e2c630f: Generate animated three-dimensional triangle noise in shader graphs.
- b490ef2: Reinterpret scalar and vector shader values between 32-bit float, signed and unsigned integer representations on WebGL2 and WebGPU.
- 707f373: Add componentwise trigonometric, exponential, logarithmic, rounding, and angle conversion functions to native shader graphs.
- 22e9c89: Transform UV coordinates, address sprite-sheet frames and convert equirectangular directions in shader graphs.
- 0093fcc: Create graph-local numeric variables with prefix and postfix updates, preserved snapshots, and exact integer-lane selection.
- 0481caa: Add distance, cross product reflection, refraction, normal orientation, clamping and smooth interpolation to native shader graphs.
- 8977dbc: Expose typed vertex and instance buffer fields, matrix columns and indexed vertex colors in shader graphs. Missing color sets resolve to opaque white.
- 386dd5f: Capture the current working RGB space’s luminance coefficients for use in shader graphs.
- 36cfd63: Add the r187 shadow filter functions as native shader-graph helpers:
  `shaderBasicShadowFilter` (r187 `BasicShadowFilter`), `shaderBasicPointShadowFilter`
  (r187 `BasicPointShadowFilter`) and `shaderVSMShadowFilter` (r187
  `VSMShadowFilter`). Each applies the shadow map's depth-compare predicate — or,
  for the variance filter, the two-moment Chebyshev bound with the light-bleed
  remap — inside an authored graph, with an optional array-texture layer and a
  reversed-depth compare direction. Both GPU backends match the r187 filters
  texel for texel in the new shadow-filter fixture.
- ef529cd: Update selected compressed array layers across their authored mip chain on WebGL2 and WebGPU while retaining unchanged layers.
- f277544: Render sprite alpha cutoffs and object-space hashed transparency on both GPU backends and restore these settings from Three.js SpriteMaterial JSON.
- 37df1eb: Add object-space hashed transparency for standard and unlit standard surfaces on both GPU backends.
- 8077076: Add baked RGB irradiance light maps to StandardMaterial with independent UV selection, intensity and native WebGL2/WebGPU sampling.
- b4a19ed: Translate, scale and rotate each standard-material texture slot independently. glTF imports preserve KHR_texture_transform on the first UV set, including shared textures.
- c5751e9: Add the r187 structural shader helpers `shaderArrayElementNode`, `shaderConvertNode`, `shaderFlipNode`, `shaderJoinNode`, `shaderMemberNode`, `shaderSetNode`, `shaderSplitNode` and `shaderStorageElementNode` with dual-backend r187 comparisons.
- d02aa0f: Add a red-channel thickness-scattering material with Blinn–Phong reflections and directional, point and spot illumination. Expose model and view-projection matrices to surface shader graphs.
- 55350ca: Import Three.js Lambert and Phong materials with native shader graphs.
- 832aa9e: Add refractive rim, two-band, hatching and dotted toon styles with vertex-interpolated shader expressions and lower-left framebuffer coordinates.
- 362627d: Composite a shadow-only material over opaque or transparent backgrounds on both GPU renderers, with adjustable tint and opacity.
- b6daf78: Add front, back and double-sided triangle materials with reflected winding, two-sided lighting and independent shadow caster sides. Triangle materials now default to front-sided.
- 3d4cc88: Blend three planar texture projections using local surface normals or authored shader inputs.
- a75fddc: Add native ports of r187's `BRDF_EON`, `EON_DirectionalAlbedo`, `EnvironmentBRDF` and `getShIrradianceAt` TSL helpers.
- 7c394b8: Add the native counterparts of three of r187's `three/tsl` leftovers:
  `NodeMaterialObserver` (with `NODE_MATERIAL_REFRESH_UNIFORMS`) for the
  per-material dirty report, `shaderRange`/`ShaderRangeNode` for r187's
  per-instance `range`, and `shaderReference`/`ShaderReferenceNode` for the
  `reference$1` property reference.
- 0657029: Add `shaderPmremTexture` and `shaderPmremLevel`, the lookup r187's
  `pmremTexture` performs: a filtered cube sampled in a stated direction at the
  level r187's level mapping gives a roughness.
- dfa479f: Declare exact integer parameters in reusable shader functions and dispatch integer overloads by width and signedness.
- ed63bc0: Read vec3 storage arrays from node materials with packed CPU triples and aligned WebGPU compute-buffer bindings.
- 1f63d23: Reduce vector shader predicates with any and all.
- e05b51c: Compare shader vectors component by component using equality and relational operators.
- 3d4f60d: Read bounded storage buffers in surface vertex shaders, including buffers written by compute. Reflect raster-stage use per binding and select bind group layouts and ranges to match the active graph.
- 4ef6e85: Project shader positions to screen coordinates and reconstruct view-space points from depth.
- 2851793: Sample a 3D texture at its center when coordinates are omitted and derive a shading normal from the red channel of a scalar volume. Apply blur to a filtered texture by scaling its mip bias to the image dimensions.

### Patch Changes

- 4264b77: Compare the lit scene-input shader add-ons per uniform against r187 on WebGL2 and WebGPU (#1409e-7, Part of #1409): `SubsurfaceScatteringShader` — the packet's `thicknessPower` pair (2 and 4) over the merged Phong + thickness uniform set (`thicknessMap` as a 1×1 texel of 1, `thicknessColor`, `thicknessDistortion`, `thicknessAmbient`, `thicknessAttenuation`, `thicknessScale` at the module defaults beside authored Phong uniforms and one white directional light) — and `ToonShader`'s two-band style (`ToonShader2` against `createToonShaderMaterial` with `style: "bands"`) at two un-normalized `uDirLightPos` values, both drawn on the shared #1409e-0 scene-input harness's sphere alone in half-float targets. The renderer-free CPU port transcribes both pinned sources and evaluates the fragment frame at the exact tessellation plane point the pixel-centre ray pierces: the engines' sphere meshes share one vertex set and one triangulation, the depth-minimum rule picks the covering triangle, and the disc boundary band is excluded where triangle choice is ambiguous (worst plane-vs-analytic normal gap 3.165e-4, below the subsurface bound); drawn subsurface rows author non-zero `thicknessAmbient`, both lights aim at the origin, and the soft `uDirLightPos` sits in front of the disc. Measured worst engine-vs-port gaps are 2.036e-4 (subsurface) and 1.035e-4 (toon); the engines read the same bits at every sampled texel on both projects. Parity ledger delta 0: crediting is #1409e-9's. The module's other three toon styles are not drawn; the packet scope test names them.
- 88b478f: Upload changed layers of CPU-backed ArrayTexture resources independently on WebGL 2 and WebGPU.
- 2b52207: Use authored tangent directions and handedness for Lambert and Phong tangent-space normal maps. Both raster backends select the frame per geometry, including shared materials and mirrored transforms.
- 1f02aa4: Sample application-owned 2D textures using `importWebglTexture` or `importWebgpuTexture`. The wrapper checks its originating context or device and leaves allocation, pixel updates, and destruction to the caller.
- e75111f: Expose punctual light decay to typed shader graphs and honor the authored exponent on point and spot lights in classic materials.
- e75111f: Support rectangular projectors, projected RGB slides and asymmetric IES profiles in authored classic lighting graphs. Apply the spotlight projection aspect when sampling IES azimuth.
- 0bfc4ea: Expose sRGB transfer, RGB space conversion and straight or premultiplied alpha conversion to typed shader graphs.
- 385daef: Add a UV circle mask with hard and multisampled alpha-to-coverage edges.
- aa86b77: Use independently authored roughness and metalness texture sources and UV transforms on standard and physical materials, including Three JSON and MaterialX imports.
- 9ad26b7: Select matching signed or unsigned integer scalars and vectors with `ShaderExpression.choose` while preserving their full 32-bit values.
- 16ebef8: Evaluate procedural wood grain in local 3D coordinates at each PBR fragment, with live camera-distance filtering and adjustable species, transform, and finish.
- bbce70e: Honour Three texture JSON sampler flags on import and GPU upload: only an explicit r187 `""` colour space sets `colorSpaceJson`, and both renderers apply `premultiplyAlpha` and `mipmapsAutoUpdate`.
- 9bb8d2d: Upload linear RGBA16F textures and create filterable HDR environment cubes from float panorama samples.
- fdc6fd9: Credit r187 `ScreenNode` remainder exports and `RenderOutputNode` with native shader helpers and dual-backend comparison fixtures.
- df58cfc: Credit r187 blend and color-adjustment TSL exports with per-operation RGBA comparisons, independent reference formulas and CDL power guards aligned with r187.
- c83ef1e: Add r187 parity helpers for bump maps, normal maps, and front-facing display nodes (`shaderBumpMap`, `shaderNormalMap`, `shaderNegateOnBackSide`, `shaderDirectionToFaceDirection`) with dual-backend comparison fixtures.
- c5b84cd: Add r187 TSL constructor and conversion helpers (`shader-constructors.ts`) with browser and package parity comparisons for issue #1390.
- 80596ac: Add r187 loop, event, debug, sampling, rotation, mip-level and matcap TSL helpers (`shader-loop-utils.ts`, `shaderMatcapUv`) with dual-backend browser comparisons and package parity tests for issue #1393.
- 6b7aa3e: Add `shader-math-nodes` helpers mirroring r187 math node classes and TSL numeric constants, with regression tests and parity ledger credit (#1396).
- 80b392e: The r187 shader source-string entry points (`shaderCodeNode`, `shaderFunctionNode`,
  `shaderExpressionNode`) now refuse raw shader source at the §96 boundary with
  `FourError` code `UNTRUSTED_INPUT_REJECTED` and a stable `reason` in
  `error.context`: a `#include`/`#version` directive (`shader-chunk-include`),
  raw GLSL program text such as a `void main` entry point or a `gl_` built-in
  (`glsl-program-source`), raw WGSL program attributes (`wgsl-program-source`),
  and an unresolved reference in an expression snippet
  (`dynamic-node-expression`). RFC 0012 records the decision: arbitrary Three
  GLSL program compatibility, shader chunks and dynamic node expressions are
  non-goals, and the r187 `glsl`/`glslFn`/`wgsl`/`wgslFn` wrappers are
  documented-unverifiable with no parity credit. Comment text is stripped before
  marker detection, and malformed snippets inside the documented subset stay
  authoring `RangeError`s.
- 4b7f23f: Add r187 clock and render-to-texture TSL helpers (`shader-time-rtt.ts`: `shaderDeltaTime`, `shaderFrameId`, `ShaderFrameClock`, `shaderRTT`) with dual-backend browser comparisons and package parity tests for issue #1394a.
- f6f45fd: Add r187 TSL control-flow and node-authoring helpers (`shader-tsl-authoring.ts`) with browser and package parity comparisons for issue #1391.
- 830b0a4: Share one `fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453)` hash helper across render and materials (#1517). `shaderCoordinateRandom` gains an explicit variant — `"modPi"` (default, unchanged `common.glsl.js` `rand()` fold) or `"plain"` (`HalftoneShader`/`DigitalGlitchShader` style) — and the six render passes that inlined the hash (`createTriangleBlurEffect`, `createOpticalBokehPass`, `createScalableObscurancePasses`, `FilmPass`, `createRgbHalftonePasses`, `GlitchPass`) now call it. Generated graphs are node-for-node identical; `hash-chain-pins.test.ts` holds whole-chain float64 pins, `hash-pins.test.ts` is structural only.
- c5fefc7: Preserve authored tangent frames, signed green channels and mirrored UV orientation for base and clearcoat normal maps in both renderers and glTF exchange.
- 3d4f60d: Author typed shader literals from booleans, vectors, matrices and numeric components. Preserve input types and requested precision in graph JSON and apply numeric precision qualifiers in WebGL.
- d95a481: Add r187-aligned viewport depth conversion helpers (`shaderViewZToPerspectiveDepth`, `shaderViewportDepth`, `shaderViewportLinearDepth`, and related exports) with dual-backend comparison coverage.
- d50762d: Add r187-aligned viewport texture sampling helpers with dual-backend comparison coverage for color, depth, shared and mip variants.
- 29383ef: Bind 2D and 3D WebGPU storage textures in compute passes, read image slices, and sample GPU-written texels directly from node materials.
- Updated dependencies [d628bfb]
- Updated dependencies [f6f1f5e]
- Updated dependencies [599e76b]
- Updated dependencies [f65fdf3]
- Updated dependencies [6a08ac1]
- Updated dependencies [479d9d7]
- Updated dependencies [b3d89fb]
- Updated dependencies [de116a3]
- Updated dependencies [c5e1617]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [dd116bc]
- Updated dependencies [37d1f40]
- Updated dependencies [e74b6aa]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [9dcff91]
- Updated dependencies [a7907fc]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [6d30c13]
- Updated dependencies [6f0d953]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [0890d0d]
- Updated dependencies [05f7b17]
- Updated dependencies [92cbd2d]
- Updated dependencies [77ab6a8]
- Updated dependencies [3d653c1]
- Updated dependencies [2f7db75]
- Updated dependencies [eb72dc6]
- Updated dependencies [385daef]
- Updated dependencies [61c27a4]
- Updated dependencies [1e91092]
- Updated dependencies [7c990a9]
- Updated dependencies [e4ab01d]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [1809980]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [6e035e2]
- Updated dependencies [9283d64]
- Updated dependencies [92f5f68]
- Updated dependencies [009f724]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [397b378]
  - @fourjs/math@0.2.0
  - @fourjs/core@0.2.0

## 0.1.0

### Minor Changes

- b3ec9d6: §81 tokens for the five remaining extension points: `ASSET_LOADERS`, `SHADER_OPERATORS`, `UI_CONTROLS`, `EDITOR_TOOLS` (host-side, umbrella), and `COMPUTE_WORKLOADS`, each with a named registry. The umbrella re-exports the same objects.
- 3f48b1d: Add waypoint planning and steering, opt-in HarfBuzz text shaping, GPU raster snapshots, CPU skinning integrated with picking/culling/serialization, shader composition and diagnostics, regional/host texture updates and preparation, and WebGL normal/occlusion maps with glTF factors. Preserve default entry-point WASM isolation and explicitly retain unfinished roadmap items.
