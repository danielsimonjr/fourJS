# @fourjs/assets

## 0.6.0

### Minor Changes

- ed2da1b: Add compatibility `DRACOLoader`, `KTX2Loader`, `PVRLoader` and `SVGLoader` add-ons backed by native `@fourjs/assets` and `@fourjs/geometry` decoders, export synchronous `parsePvr`, and wire `GLTFLoader.setDRACOLoader()` and `GLTFLoader.setKTX2Loader()`.
- ed2da1b: Read IES polar intensity profiles and CUBE, 3DL and image color tables. Parse decoded LM-63 data directly and upload floating-point volumes in half precision.
- 3dc56c7: Expose synchronous `parseLwoBuffer` and `parseUsdBuffer` in `@fourjs/assets` and add all 8 `three/addons/loaders/{lwo,usd,collada}/*` compatibility parser/composer sub-modules.
- 3dc56c7: Expose `readMaterialXArchive`, `ModelBudget`, and `visitModelXml` from `@fourjs/assets` and add all 12 `three/addons/loaders/materialx/*` compatibility sub-modules.
- ed2da1b: Load MagicaVoxel models and MD2 animations from files or memory. Build editable voxel surfaces and occupancy textures from shared chunks and play named MD2 morph clips with the fourJS mixer.
- 43d043a: Adapt application-provided Google Draco bindings for compressed glTF primitive streams and expose the existing codec memory limiter.
- ed2da1b: Retain the authored glTF strip or loop topology for native consumers and support editable point and line primitives through the optional glTF loader and exporter.
- af8afc3: Add bounded ZIP reading and deterministic ZIP writing for local model files and their companion resources. The native USDZ exporter shares the aligned archive writer.
- 924cc19: Add the opt-in `preserveUvSets` glTF loader setting. Editors can retain both authored texture coordinate sets when a material samples only the second set.
- ed2da1b: Read PDB molecules and VTK geometry directly from memory, including compressed XML grids. Add compatible PDB, VTK, BVH and MDD loaders with managed file loading, skeleton animation and editable point-cache frames.
- ed2da1b: Read Wavefront OBJ and MTL from memory with the native loading limits. Import triangle meshes, polyline segments, points and named materials through the compatibility loaders.

### Patch Changes

- 53e2a9c: Reduce repeated work when loading models, filling paths and filtering environment maps.
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
  - @fourjs/math@0.4.0
  - @fourjs/core@0.2.2

## 0.5.2

### Patch Changes

- 2a1e2a1: Check JPEG XL canvas and frame sizes against the existing render limit before allocating samples. The portable loader now rejects oversized images earlier.

## 0.5.1

### Patch Changes

- 010b587: Refresh the remaining published fourJS packages together so the editor release can use the current workspace dependencies. This release includes the performance and compatibility fixes merged since fourJS 1.0.0.
- Updated dependencies [010b587]
  - @fourjs/core@0.2.2
  - @fourjs/math@0.3.1

## 0.5.0

### Minor Changes

- 3a9f8eb: Direct texture, legacy block, KTX2 image and block, PVR and JPEG XL loader calls now report untyped decode failures as `FourError` with code `ASSET_LOAD_FAILED`. Check `error.cause` for the original error. Existing typed failures retain their codes.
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

- a24195b: Set `AssetManagerOptions.maximumWorkerReplyBytes` to bound decoded worker replies independently of downloads. Omitting it retains the existing `maximumBytes` limit and error context.

### Patch Changes

- 9c8502d: Read four-byte-aligned RGB24 DDS mipmaps and cubemaps. Preserve half-float samples in OpenEXR exports and accept floating-point panoramas from another JavaScript realm.
- 3c82c3d: OpenEXR now limits aggregate uncompressed channel data to 256 MiB per selected part, including unused channels and deep sample counts. Raise `maximumChannelBytes` for larger multi-AOV files. TIFF now reads associated alpha one block at a time. Its `maximumFloatScratchBytes` limit defaults to 64 MiB for the combined predictor row and alpha buffer.
- 9debcb6: JPEG XL dimension probing now rejects incomplete, mixed and out-of-order codestream boxes before decoding. The portable pixel decoder remains unchanged.
- dacd68b: Load long chains of registered prerequisites in dependency order without exhausting the call stack at the default 4,096-asset limit.
- fd25ecf: Speed up Rhino SubD refinement for faces with repeated corners or inexact sums. Preserve the order of floating-point additions and skip every occurrence of either edge endpoint.
- 075fa77: Batch removals between observed children in wide groups, reuse ordered prefix sums on wide SubD faces and skip disjoint blocks during path filling. Preserve event order, floating-point addition order and geometry work limits.
- 6cce6b5: The portable JPEG XL loader now decodes Modular and VarDCT frames in TypeScript without the hdrify dependency. It keeps native browser decoding first, checks reconstruction and feature work, and returns the first displayed frame as straight linear RGBA16F. The assets README lists the portable limits.
- 654e54c: The bounded PNG, JPEG, WebP, AVIF and Basis adapters now discard failed Wasm instances. A later valid image can load through the same adapter with a fresh heap and the original memory limits.
- 1fa3fd2: Rhino meshes now charge expanded face indices and double-precision vertices to maximumDecodedBytes. Files close to a configured budget may need a higher limit.
- b0f06bc: Reuse exact face sums during Rhino SubD refinement for large polygons on a binary grid. Preserve the previous coordinate rounding and loader limits.
- 1a52723: Speed up Rhino SubD refinement when coordinates have different scales on each axis. Reuse a face total only when all three coordinate sums are exact under the existing ordered-sum rule.
- 89e52d9: RenderTarget rejects dimensions above 16,384 texels on creation and resize. AssetManager uses the configured text decoder for worker responses.
- Updated dependencies [cd754e0]
  - @fourjs/core@0.2.1

## 0.4.0

### Minor Changes

- b3d1fb6: Decode Rhino 3DM files in TypeScript. **Breaking:** `createRhinoLoader(options?)` no longer takes a rhino3dm codec as its first argument, and applications no longer need the rhino3dm JavaScript or WebAssembly files. The loader reads Rhino 2 to Rhino 8 archives and refuses damaged ones with `UNTRUSTED_INPUT_REJECTED`. Objects without an id get the same generated id on every load.

## 0.3.0

### Minor Changes

- 1af4947: Load glTF material variants and select or reset them per scene instance. Forward gamepad connection and disconnection events through the scene input system.

### Patch Changes

- @fourjs/core@0.2.0

## 0.2.0

### Minor Changes

- 9db10d9: Resolve 3MF Production Extension model references inside the archive with part-local object and material IDs and composed build transforms.
- 093b217: Import raw or zipped AMF objects, material bindings and colored mesh volumes, and instantiate their named scene hierarchy.
- 8951895: Expose the containing directory for an asset URL and preserve empty child references in URL resolution.
- 406c811: Configure HTTP headers, credentials, request priority and cache policy per resolved URL on managed loads and raw streams.
- f5ee5a3: Render backlit dielectric surfaces with independently textured diffuse transmission and preserve KHR_materials_diffuse_transmission through glTF import and GLB export.
- e05f4ea: Preserve exact signed and unsigned 64-bit integer values from binary USD crates, including compressed arrays and time samples.
- 375c1f6: Load BVH motion capture into native bone hierarchies, skeletons, and animation clips.
- c21cb06: Render wavelength-dependent refraction on both GPU backends and preserve KHR_materials_dispersion through glTF import and GLB export.
- 46c6e82: Support independent clearcoat strength, roughness and normal maps on WebGL and WebGPU and preserve their selected UVs and transforms through glTF import and binary scene export.
- 7d1f85f: Honor COLLADA material sidedness and texture placement, and convert common-profile diffuse, emissive and specular colors to linear light on import.
- f6e4c59: Load COLLADA kinematic joint axes and operate bound revolute and prismatic joints on native scene instances.
- bdff7eb: Import COLLADA skin controllers and sample joint-deformed positions from visual scene skeletons.
- 7928316: Load .cube and Autodesk .3dl color-grading LUTs, apply float trilinear grading, and create native volume texture sources.
- e0b2ff5: Decode ETC1-compressed DDS textures, including cube faces and clipped mip levels.
- 5840408: Load native compressed DDS mip chains and cubemaps, including DX10 BC6H signed and unsigned HDR data.

  Preserve KTX 1.1 compressed mips and cube faces across native BC, ETC2/EAC and ASTC formats, including orientation metadata.

- 0eecf73: Parse decoded .cube and .3dl text or RGBA8 image strips directly into color lookup tables.
- 6bd7102: Flatten single-part and multipart deep OpenEXR scanlines into native premultiplied RGBA with bounded count and sample streams.
- 9115e8c: Decode native deep OpenEXR tiles, including boundary tiles and selected multipart images.
- 225d9ff: Support dielectric specular tint, strength and maps in glTF import, GLB export and both native GPU renderers.
- 44f78c6: Render anisotropic GGX highlights and import and export glTF KHR_materials_anisotropy factors, direction maps and rotations.
- 148daba: Export linear floating-point RGBA images to Radiance HDR with scanline compression.
- 940e967: Read B44 and B44A OpenEXR scanline images, including perceptually linear HALF channels and shortened flat tiles.
- 3afa1e0: Decode subsampled OpenEXR scanline channels and reconstruct color from Y, RY and BY.
- 66a4ac6: Read and write PIZ-compressed OpenEXR scanline images using bounded wavelet and Huffman coding.
- 27e17b3: Read PXR24 OpenEXR scanline blocks with mixed half, float and auxiliary unsigned-integer channels.
- 4f09bad: Read and write run-length compressed OpenEXR scanlines, including mixed compressed and raw rows.
- f7565fd: Import and export scanline OpenEXR HDR images with half or float channels, alpha, signed windows and ZIP compression. Assets and rendering now share the core binary16 conversion functions.
- 0f76140: Read single-level and mipmapped tiled OpenEXR images at full resolution.
- e9e1a6b: Sample native BC1–BC6H, ETC2 RGB and punch-through alpha, signed and unsigned EAC, and ASTC 6×6 textures. Native KTX2 import preserves their integer, signed and HDR storage and authored mip chains.
- 0e47b29: Decode FBX animation stacks and play model transforms and blend-shape weights through the native animation mixer.
- 5ab098a: Load mesh definitions from binary FBX 7.x files, including compressed numeric arrays.
- fd0a744: Load FBX sparse blend shapes and update progressive morph channels on native meshes, including material-split draws.
- bf180a1: Decode FBX normals, UV sets, vertex colors and per-triangle material slots with independent polygon-corner indexing.
- 7fb5b61: Load static mesh definitions and triangulate polygons from ASCII FBX 7.x.
- 0d43355: Decode FBX Lambert and Phong material parameters and bind shared native materials to models.
- c0ccd15: Read FBX scene model channels and object connections and instantiate hierarchies with pivoted local, inherited and geometry-only transforms.
- 9b67904: Load FBX skin clusters and bind poses and deform native meshes with independently editable bones.
- 1fb83a3: Read FBX external and embedded texture resources and bind native material texture slots and UV transforms.
- 561d786: Import standard 3D Gaussian splat PLY files with rotated anisotropic covariance and float spherical harmonics through degree three.
- f753047: Read anisotropic Gaussian center, covariance and RGBA data from standard binary splat files.
- d882f75: Embed PNG images, sampler settings and transformed material texture bindings in scene GLBs. Preserve image addressing and minification settings when reloading textured scenes.
- 2e138e1: Preserve application-defined glTF vertex attributes through loading, native geometry and grouped GLB exports, including sparse and normalized integer streams.
- 88d2f6b: Decode KHR_gaussian_splatting point primitives with full floating-point harmonics, then instantiate them as camera-dependent native Gaussian meshes.
- e55462d: Decode KHR and EXT meshopt-compressed glTF buffer views with the application’s meshoptimizer decoder, including filtered geometry and animation.
- b02eba7: Decode KHR_mesh_quantization vertex attributes and signed position, normal and tangent morph targets.
- 1a25c1e: Load WebP and AVIF glTF texture sources across material slots with explicit decoder capabilities, header preflight and core-image fallbacks.
- 5ffe4d4: Allow glTF documents to resolve external buffers and images from a separate resource directory.
- eb359e6: Select the authored glTF UV stream per primitive when its material slots share a texture coordinate set.
- 225d9ff: Import, render and export KHR_materials_unlit with UV selection, vertex RGBA, embedded textures and glTF alpha modes.
- d9b6f3f: Read implicit-zero glTF accessors with a cumulative allocation limit.
- 342dc4e: Export OpenEXR directly from binary16 RGBA source texels, preserving the native half samples or converting them to FLOAT on request.
- 1b7cf3b: Load HDR JPEG XL images as linear RGBA16F texture sources with native Canvas2D or a portable, color-managed decoder.
- 8f51500: Load strip-based color-grading images directly into native volume textures.
- 3b39c62: Parse PCD and VTK from in-memory buffers and byte views with the loader's configured limits.
- 571bf8f: Support independent sampler addressing along texture axes and preserve glTF wrapS and wrapT.
- 822b685: Render thin-film iridescence with independent strength and thickness maps, and round-trip KHR_materials_iridescence in glTF scenes.
- c7ce89f: Decode uncompressed and quantized KSPLAT Gaussian clouds with spherical harmonics.
- e808f5f: Load KTX 1.1 RGB and BC texture surfaces with cubemap face selection, explicit mip selection and orientation handling.
- 2924c86: Decode BC1 RGB/RGBA, BC2 and BC3 KTX2 images into bounded native RGBA8 texels on devices without block-compression support.
- e602449: Import native BC7, ETC2 RGBA and ASTC 4×4 KTX2 mip chains with independent array-layer and cube-face selection and material UV orientation.
- 19f598e: Read Vulkan-format KTX2 byte, binary16, float, normalized RGBA16 and packed HDR images with mip, array layer, cube face and volume addressing.
- 325539b: Load LDraw models and multipart documents with native shaded faces, ordinary edges, camera-dependent conditional edges, and part transforms.
- ca6463b: Read legacy DDS textures, including selectable cube faces and mip levels, into native RGBA8 images.
- 455fafa: Resolve LightWave 3 material nodes and named image clips, preserve their UV maps and wrapping, and instantiate textured native materials from caller-decoded images.
- c0bac09: Load linear G-code toolpaths with independent travel, extrusion, and deposition layer ranges.
- 93dce45: Import LightWave LWO2 and LWO3 polygon meshes into native scenes with layer parenting and transform pivots.
- 2cf6a1c: Load MagicaVoxel VOX models and named scenes as native palette-colored meshes, with shared models, scene transforms and frame selection.
- 52f7281: Cancel pending shared loads and active raw stream reads together while keeping settled assets and future requests usable.
- 4fad00f: Observe aggregate request start, progress, errors and batch completion across asset managers and external items.
- c188edc: Rewrite new asset transport requests while preserving logical cache and decoder identities.
- 225d9ff: Render a Charlie sheen layer on WebGL and WebGPU and round-trip Khronos glTF sheen factors and independently transformed maps.
- eab9b0f: Read render time and frame numbers in unlit MaterialX graphs, derive tangent-space normals from scalar heights and UVs, and decode sRGB image inputs in linear Rec. 709 documents.
- 385daef: Add live RGB and HSV shader expressions and support MaterialX color3 conversion nodes with constant and sampled inputs.
- 0bfc4ea: Build MaterialX directional and four-corner ramps, filtered splits and UV placement in native graphs and unlit MaterialX documents.
- b969560: Resolve image and texture-coordinate nodes in MaterialX graphs and bind native physical material textures.
- eab9b0f: Support signed power, angle, contrast, smooth thresholds and conditional selection in MaterialX shader graphs and imported numeric nodes. Named and numbered channels can be selected directly in authored graphs.
- a622aab: Map MaterialX OpenPBR and glTF PBR surface definitions onto native physical materials.
- cb5f8b3: Preserve image-driven MaterialX expressions in loaded assets and render unlit surfaces that combine 2D image samples from separate UV sets.
- 226ab35: Import constant-valued MaterialX standard surfaces and instantiate native physical materials.
- 1e5b8c2: Render MaterialX unlit surface emission, transmission and opacity using premultiplied compositing.
- 0bfc4ea: Rotate authored MaterialX vectors in degrees, evaluate signed floor modulo and color inversion, and honor omitted operands in subtraction, modulo and power.
- a5facc2: Read MaterialX ZIP archives with a single material document and bundled textures. Share bounded image reads across materials and preserve external image references.
- 4324ca9: Load and interpolate packed Quake II MD2 model keyframes, UV seams and normal indices.
- 4c4eeca: Parse MDD point caches from memory and copy individual morph-target frames.
- 72f531f: Load and sample animated MDD vertex positions at their authored times.
- 7ba5879: Support byte-range color, ignored zero colors and inverted transparency when importing Wavefront material libraries and OBJ scenes.
- 9b6edbf: Read an individual scanline or tiled image from multipart OpenEXR files.
- cc17bc5: Load named URL records through an injected loader registry. Release a whole result with `releaseRecord`.
- dc967b7: Render animated COLLADA skin controllers with independent skeleton and morph poses and transformed authored normals.
- e1aab0f: Extract oriented axial, coronal and sagittal slices from axis-aligned NRRD volumes, including pixel locations in physical RAS space.
- c650d28: Load attached NRRD scalar volumes, extract 2D planes and transform grid coordinates into physical space.
- 2995fad: Instantiate OBJ triangle, line and point ranges with named Wavefront materials and texture bindings.
- 442d4e6: Decode DWAA and DWAB scanline and tiled OpenEXR images with bounded coefficient, alpha and auxiliary streams.
- 225d9ff: Render dielectric absorption with green-channel thickness maps and preserve KHR_materials_volume through glTF import and GLB export.
- cd7feaa: Select native asset loaders by ordered URL patterns and remove individual rules by pattern identity.
- 448b445: Parse in-memory STL mesh buffers and G-code toolpath text with the configured loaders.
- c33eb33: Load ASCII, binary and LZF-compressed PCD point clouds with normals, colors, intensity and labels.
- 7c3c073: Read big-endian binary point-cloud fields with the PCD loader.
- 225d9ff: Render screen-space physical transmission on WebGL and WebGPU and exchange its factors and textures through glTF.
- 40f4529: Parse in-memory PLY data with configured field mappings and prefer canonical attributes when a file also declares aliases.
- e883a6c: Write named PLY vertex properties and select which standard fields to export.
- 7481387: Load named multicomponent PLY vertex attributes and retain their component order through polygon triangulation and UV seams.
- 38c5152: Read PowerVR v2 and v3 PVRTC1 images and cubemaps with their mip chains.
- d67b91d: Pass a cancellation signal to named AssetManager loads. Aborting rolls back the batch and leaves independent waiters intact.
- 8c08241: Support HDR-base JPEG gain maps and adapt their PQ or HLG radiance to SDR and intermediate display headroom.
- 1c37be9: Load Rhino 3DM triangle meshes, point clouds, individual points, and stored Brep and extrusion meshes into native layer hierarchies.
- 7b714e9: Load Rhino SubD surfaces as triangle meshes at a selected subdivision level. The default uses three Catmull-Clark steps. Level zero displays the authored cage. Refinement respects the remaining decoded-byte budget.
- 0fab5aa: Decode Rhino text dots and instantiate camera-facing labels with authored fonts, display colors and block placements.
- d06a557: Add native EON diffuse reflection with independently transformed roughness textures on both GPU renderers and glTF import and export through KHR_materials_diffuse_roughness.
- 19a75fc: Render dielectric clearcoat with direct and environment lighting. Preserve scalar clearcoat strength and roughness when importing and exporting glTF materials.
- 7f04afd: Support a second UV stream and independent texture-coordinate selection for all five standard material maps, including GLB import/export and masked picking and shadows.
- 10862b8: Add SpriteAtlas for named texture regions and createSpriteClip for step playback through AnimationMixer.
- 42f221f: Load version 1–4 SPZ Gaussian cloud data, including higher-order spherical harmonic coefficients.
- 5623a8a: Load standalone Draco meshes and point clouds using an application-supplied Google decoder.
- b03d7e9: Export a native mesh hierarchy to a standalone glTF JSON file with embedded binary data.
- b4a19ed: Translate, scale and rotate each standard-material texture slot independently. glTF imports preserve KHR_texture_transform on the first UV set, including shared textures.
- 422d8f7: Preserve submitted draw ranges, overlapping material groups and missing slots when exporting native scenes to OBJ, PLY and STL. OBJ writes group material names and PLY reads and writes per-face material indices.
- 4e3155b: Import and export glTF tangent morph targets and apply weighted tangent directions before skinning. Standard materials now render position, normal and tangent morphs consistently on WebGL and WebGPU.
- e8cc685: Import static 3D Studio meshes, material groups, smoothing masks and texture references.
- 29e05e7: Load direct-color, grayscale and indexed TGA textures with native sampler orientation and bounded decoding.
- 1caddcd: Import indexed 3MF meshes, materials and build assemblies with metre-scaled transforms.
- 8494c46: Import indexed 3MF metallic display properties and apply their authored metalness and roughness to printable build materials.
- 006d454: Import textured Three Object JSON scene backgrounds and environment lighting, including cube and panorama sources, screen UV transforms, and independently oriented cube lighting on WebGL and WebGPU.
- 419e615: Load Ultra HDR JPEG gain maps into native linear half-float textures, with ISO and XMP metadata, display headroom adaptation and independent per-channel gain.
- 2a63a01: Compose native USD sublayers, references, payloads and inherited prims.
- af0c205: Apply authored layer time offsets, scales and time code rate conversion during USD composition.
- 0d2cce6: Import USD Points and linear BasisCurves as native point and line geometry, including periodic curves and indexed vertex colors.
- 3fe0f77: Preserve and compose authored USD list edits on relationship targets and metadata arcs.
- 2374b18: Compose authored USD variant selections and per-prim overrides across sublayers and references.
- 4a7cddd: Read authored USDA layers and packaged USDZ resources.
- 5d99891: Preserve authored USDC list edits for relationship targets, connections and composition arcs.
- be5a12a: Load binary USDC crate layers directly or from USDZ packages using the native USD scene model.
- 1ddf026: Decode binary USD variant choices and nested variant sets into isolated prim overlays for composition.
- 06d339c: Preserve authored vertex tangent frames in native meshes, glTF import and export, geometry processing and both GPU backends.
- a84880c: Decode MagicaVoxel models directly to single-channel 3D occupancy texture sources with native sampler settings and bounded storage.
- 92c9baa: Load VRML97 PixelTexture images from packed SFImage texels and share their native textures across reused appearances.
- 50d44d8: Load VRML97 Extrusion meshes with spine frames, section transforms, cap triangulation, UV seams and native material sidedness.
- e65df0a: Load VRML97 point sets, elevation grids, boxes, spheres, cones and cylinders, including independent side and cap controls.
- 8950cf8: Load VRML97 groups, transforms, shared shapes, indexed face and line sets, and material appearances as native scenes.
- ce9c3c8: Import legacy VTK and XML PolyData surfaces with bounded geometry allocation and compressed VTP block decoding.
- 1ca0dae: Read legacy VTK and XML unstructured grids as exterior surfaces, line segments and point primitives with source attributes.
- 022e903: Tag every `MtlTexture` with the colour space r187 `MTLLoader` assigns it:
  `"srgb"` for the diffuse and emissive maps and `"linear"` for every other
  slot, matching r187 `setMapForType`. The new `packages/assets/tests/mtl-r187.test.mjs`
  parses one `.mtl` string with the r187 add-on `MTLLoader` and with
  `createMtlLoader()`, comparing r187's raw `materialsInfo` and its created
  `MeshPhongMaterial` for diffuse, specular, `Ns`/`shininess` and map
  scale/offset/colour space (#1408a, Part of #1408).
- b58a98c: Load named Wavefront MTL materials, scalar and color properties, and texture bindings for OBJ material ranges.
- ff027e4: Export byte, binary16 and float32 images and volumes as uncompressed KTX2 textures.
- ffba90f: Parse decoded XYZ point clouds synchronously with `parseXyz`.

### Patch Changes

- 49c4c10: Keep request deadlines active while reading asset bodies. Cancel stalled readers and release only references acquired by a failed graph load. Detect cycles across registered and loader-declared dependencies.
- a7b457e: Triangulate concave four-corner COLLADA faces along the interior diagonal.
- 7f2c952: Expose index expansion for connected lines, loops, triangle strips and fans. The glTF loader uses the shared conversion.
- 5df420e: Resolve root-relative asset dependencies against the containing document's authority. External glTF buffers, OBJ/MTL textures and MaterialX resources retain the model host for rooted child paths.
- 61217e9: Preserve G0 moves with advancing extrusion in the deposited toolpath and layer ranges.
- 61f8722: Resolve relative glTF image and buffer URLs against network-hosted assets while preserving the origin, query string and fragment.
- 841f1d4: Preserve glTF scene extras and unknown optional extensions in parsed assets and live scene groups.
- 385daef: Support omitted operands in native shader arithmetic and typed MaterialX add, multiply, and divide nodes.
- 0e0079e: Compare the MDD point cache with the r187 add-on `MDDLoader`: the new
  `packages/assets/tests/mdd-r187.test.mjs` encodes big-endian caches and
  matches `parseMdd`/`createMddLoader` against `MDDLoader.parse` on clip
  duration, morph-target count, point count, stored per-frame positions, and
  positions sampled through r187's own `AnimationMixer`. `MddAsset.sample`
  is the float64 lerp of the two bracketing frames (r187 CPU
  `PropertyMixer` / `Mesh.getVertexPosition`); a helper `Float32Array`
  store is compared with a documented ~1.2e-7 relative tolerance
  (#1408b, Part of #1408).
- 6177ff3: Expose supported BC7, ETC2 RGBA and ASTC 4×4 engine formats to Basis texture selection, request adapter compression features at WebGPU initialization, and sample incomplete authored mip chains on WebGL.
- 6aff9a3: Triangulate concave OBJ faces in their authored plane while retaining per-corner UVs and normals.
- 05f7b17: Match Three.js r187 fractional animation frame timing and Bézier handles, read PLY files with carriage-return line endings, and preserve compatible rotation, vector and Matrix3 subclasses when cloning.
- 77ab6a8: Route development diagnostics through an optional handler and create a block canvas in a supplied document. Preserve empty hosted URL path segments, small arc sweeps and light shadow filter settings on copies and scene round trips.
- 0511928: Update the 3DM loader for rhino3dm 9.2.0. Pass the matching JavaScript module and WebAssembly file when initializing the codec. Update opentype.js to 2.0.1.
- 5585e93: Count encoded bytes as standalone model, texture and data loaders read streamed responses. Oversized transfers stop before decoding, and retain each format's existing size-limit diagnostics.
- 487d659: Enforce encoded asset byte limits as streamed chunks arrive, including progress, worker decoding, and standalone OpenEXR loading.
- c80dfde: Compare the native TGA decoder with the r187 add-on `TGALoader`. The new
  `packages/assets/tests/tga-r187.test.mjs` decodes the same bytes with both
  readers and compares the image texel for texel on 24- and 32-bit direct
  colour in all four stored origins, 8- and 16-bit grey with alpha, 8-bit
  palette indices with a non-zero colour-map origin, and raw and repeated RLE
  packets (including cross-row packets under a top-origin descriptor), plus the
  loader's response path and its declared mipmap filter.
  r187 returns top-row-first bytes with `flipY: true`; fourJS stores the bottom
  row first, so the comparison mirrors the row and a `flipY: false` read
  reproduces r187's byte order. Six r187 decode behaviours are recorded
  divergences rather than copied: 16-bit 5-5-5 expansion reaches only 248 and
  inverts the attribute bit, a 16-bit palette index becomes a packed colour, a
  short payload decodes to black, an out-of-range palette index reads as
  opaque black, interleaved storage is read as sequential, and an indexed
  colour map must be 24 bits and at most 256 entries; an RLE overrun is
  refused on both sides (r187 throws from unguarded `pixel_data.set`) (#1408c,
  Part of #1408).
  No package behaviour changed.
- db3de47: Update Rhino 3DM decoding to rhino3dm 8.35.0, mesh simplification to meshoptimizer 1.3.0, and OpenType outline parsing to opentype.js 2.0.0.
- 7d7fff0: Read standard USDA block comments, multiline strings, escaped asset delimiters, Unicode names and compact time sample dictionaries.
- Updated dependencies [de116a3]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [f7565fd]
- Updated dependencies [e9e1a6b]
- Updated dependencies [a7907fc]
- Updated dependencies [77ab6a8]
- Updated dependencies [3d653c1]
- Updated dependencies [2f7db75]
- Updated dependencies [49c4c10]
- Updated dependencies [6e035e2]
- Updated dependencies [009f724]
  - @fourjs/core@0.2.0

## 0.1.0

### Minor Changes

- b3ec9d6: §81 tokens for the five remaining extension points: `ASSET_LOADERS`, `SHADER_OPERATORS`, `UI_CONTROLS`, `EDITOR_TOOLS` (host-side, umbrella), and `COMPUTE_WORKLOADS`, each with a named registry. The umbrella re-exports the same objects.
- 5737b7e: Add bounded raw gzip asset loading through an injected streaming decoder. Isolate asynchronous texture residency by GPU allocation and preserve identity shaping for custom character atlases without glyph-ID maps.

  Skip winding tests for points outside ring bounds, preserving exact containment while reducing disjoint-path fill work.

- d9347f2: Add runtime-capped PNG WebAssembly decoding and strict working-memory requirements
  for image, texture, and glTF loaders. Refuse uncappable platform callbacks before
  decoding when a finite working-memory budget is requested, and validate image
  output sizes and cleanup on rejection.
- 3f48b1d: Add waypoint planning and steering, opt-in HarfBuzz text shaping, GPU raster snapshots, CPU skinning integrated with picking/culling/serialization, shader composition and diagnostics, regional/host texture updates and preparation, and WebGL normal/occlusion maps with glTF factors. Preserve default entry-point WASM isolation and explicitly retain unfinished roadmap items.

## 0.0.1

### Patch Changes

- 13748d1: Warn once when `AssetManager.load` takes another reference on a settled cache slot (§83 duplicate asset loads). In-flight coalescing stays silent.
