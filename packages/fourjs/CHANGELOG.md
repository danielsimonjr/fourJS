# four

## 1.3.0

### Minor Changes

- 3929d7f: Expose native contour grouping for sampled paths. Add typed curves, paths, shape helpers, buffer attributes and animation interpolants to the opt-in compatibility entry points.
- ed2da1b: Draw compatible shapes in one batch with per-instance transforms, visibility, picking and color. Support opt-in reuse of deleted numeric IDs in native batches and retain the existing increasing IDs by default.
- ed2da1b: Generate editable animation clips, solve constrained joint chains against world-space targets and display their live poses with the optional AnimationClipCreator, CCDIKSolver and CCDIKHelper adapters.
- ed2da1b: Add compatibility `DRACOLoader`, `KTX2Loader`, `PVRLoader` and `SVGLoader` add-ons backed by native `@fourjs/assets` and `@fourjs/geometry` decoders, export synchronous `parsePvr`, and wire `GLTFLoader.setDRACOLoader()` and `GLTFLoader.setKTX2Loader()`.
- ed2da1b: Add Gaussian and multiscale bloom, animated film grain and dot screen passes for the WebGL and WebGPU composers. The four exact add-on imports use native typed effects.
- ed2da1b: Use caller-owned WebGL buffers as named custom vertex inputs on compatibility meshes. Validate the buffer allocation and release the borrowed binding after each draw.
- ed2da1b: Capture and sample cube faces through compatibility cameras and targets. Share native face unpacking and expose bounded synchronous WebGL readback.
- ed2da1b: Set the canvas drawing-buffer size, viewport and scissor independently on WebGL2 and WebGPU. Native `Viewport.scissor` clips clears and per-object draws while preserving camera projection and shader viewport dimensions.

  Use `EffectRenderPass.scissor` to limit output conversion to one pane and preserve earlier panes when changing exposure. WebGPU now honors destination rectangles for built-in effects as well as shader graphs.

- ed2da1b: Read PCD point clouds and linear G-code paths through the compatibility add-ons. Preserve OBJ and PLY vertex alpha and release unclaimed loader results.
- ed2da1b: Add working RGB arithmetic, HSL editing and interpolation, matrix transforms and vertex color interchange to the compatibility `Color` class. The native `CSS_COLOR_NAMES` export and `Color.NAMES` share one immutable CSS lookup.
- ed2da1b: Run compatibility EffectComposer chains with RenderPass, FXAAPass and OutputPass on WebGL2 or WebGPU. Reuse native material views in FullScreenQuad, customize typed passes and set a display tone mapper and exposure on the renderer.
- 3dc56c7: Add the Three.js r187 `three/addons/gpgpu/CountingSort.js` compatibility route with the CPU sort contract.
- 5a10ccc: Add 9 native-backed Three.js r187 compatibility add-ons (`FlakesTexture`, `LightProbeGenerator`, `CSMFrustum`, `CSM`, `CSMHelper`, `ConvexObjectBreaker`, `GeometryCompressionUtils`, `MeshletGeometryUtils`, `UVsDebug`).
- bccf2dc: Add 12 RFC 0012-compliant `three/addons/*` compatibility modules directly on `main`: `csm/CSMShader.js`, `shaders/ToonShader.js`, `shaders/SubsurfaceScatteringShader.js`, `shaders/VolumeShader.js`, `shaders/WaterRefractionShader.js`, `shaders/BokehShader2.js`, `shaders/DepthLimitedBlurShader.js` (with `BlurShaderUtils`), `shaders/GTAOShader.js` (with `generateMagicSquareNoise`), `shaders/PoissonDenoiseShader.js` (with `generatePdSamplePointInitializer`), `shaders/SMAAShader.js`, `shaders/SSAOShader.js`, and `shaders/SSRShader.js`.
- ed2da1b: Sample application-owned WebGL and WebGPU textures in compatibility materials. Copy a rectangle from the active framebuffer into a reusable texture on the GPU.
- ed2da1b: Add compatibility environment scenes (`RoomEnvironment`, `DebugEnvironment`, `ColorEnvironment`), browser capability checks (`WebGL`, `WebGPU`) and `PMREMGenerator.fromScene` / `fromSceneAsync` scene capture.
- ed2da1b: Add AfterimagePass, ClearPass, SavePass and TexturePass to the WebGL and WebGPU composer. Retain motion trails, capture a frame to a separate target and overlay 2D textures with native typed screen effects.
- ed2da1b: Transform compatibility geometry in place, measure bounds across morph poses, generate tangent frames and clone projected decal vertices.
- ed2da1b: Expose fourteen geometry utilities for merging, interleaving, welding, normals, remapping, and posed attributes. Offer compatibility quantization as an opt-in for native welding.
- ed2da1b: Query convex hulls and triangle octrees through the math add-ons. Build static world-space snapshots with connected hull faces, ray tests and sphere and capsule contacts.
- ed2da1b: Inspect vertex normals, tangents and octree bounds with three exact helper imports. Update the drawings after changing geometry, transforms or the spatial hierarchy.
- 3dc56c7: Add 19 native-backed Three.js r187 `three/addons/inspector/*` core, `ui/*`, and `tabs/*` compatibility routes (`Extension`, `Inspector`, `RendererInspector`, `Storage`, `tabs/{Console,Memory,Parameters,Performance,Settings,Timeline,Viewer}`, `ui/{Graph,Item,List,Profiler,Style,Tab,Values,utils}`).
- 3dc56c7: Add all 22 `three/addons/inspector/extensions/*` compatibility add-on modules (`color-grading/*` and `tsl-graph/*`) backed by native fourJS inspector grading, curve, LUT, and shader graph utilities.
- 9ec662e: Add compatibility routes for interactive tools, stereo and outline effects, WebGPU aliases, LDrawUtils, Gyroscope, and TubePainter.
- ed2da1b: Draw into volume and array texture slices, access individual mip levels and sample textures from typed material graphs on WebGL and WebGPU. Expose the native texture chain size calculation for bounded allocations.
- ed2da1b: Read IES polar intensity profiles and CUBE, 3DL and image color tables. Parse decoded LM-63 data directly and upload floating-point volumes in half precision.
- 3dc56c7: Add 12 native-backed Three.js r187 compatibility add-on routes for lighting (`LightProbeGrid`, `LightProbeGridWebGL`, `LightProbeGridUtils`, `LightProbeGridHelper`, `LightProbeGridHelperWebGL`, `SunLight`, `SunLightShadow`, `RectAreaLightUniformsLib`, `RectAreaLightTexturesLib`), Rapier physics (`RapierPhysics`, `RapierHelper`), and DOM interaction (`InteractionManager`).

  `RectAreaLightUniformsLib.init()` and `RectAreaLightTexturesLib.init()` succeed but create nothing, because fourJS area lights need no LTC table. Each `RectAreaLightTexturesLib.LTC_*` texture throws an error when it is read.

  `RapierPhysics` uses the exact triangles of a plain `BufferGeometry`. It also supports box, sphere, icosahedron, cylinder, capsule and cone geometries. For any other geometry type it logs an error and adds no body.

- ed2da1b: Draw thick lines and wireframes with the wide-line add-ons on WebGL 2 and WebGPU. Animate width and dash settings with Line2NodeMaterial.
- 3dc56c7: Expose synchronous `parseLwoBuffer` and `parseUsdBuffer` in `@fourjs/assets` and add all 8 `three/addons/loaders/{lwo,usd,collada}/*` compatibility parser/composer sub-modules.
- 3dc56c7: Expose `readMaterialXArchive`, `ModelBudget`, and `visitModelXml` from `@fourjs/assets` and add all 12 `three/addons/loaders/materialx/*` compatibility sub-modules.
- ed2da1b: Support the six compatibility add-ons for capsules, oriented boxes, surface sampling, HSV conversion, extended RGB spaces and scalar color tables. Expose independent snapshots of palette stops.
- 3dc56c7: Add all 10 remaining `three/addons/misc/*` compatibility routes (`RollerCoaster`, `Sculptor`, `SculptorMesh`, `SculptorTools`, `SculptorUtils`, `MD2Character`, `MD2CharacterComplex`, `ProgressiveLightMap`, `ProgressiveLightMapGPU`, `GPUComputationRenderer`) backed by native fourJS modules.

  `GPUComputationRenderer` textures, the `ProgressiveLightMap` atlas and `Sculptor` edits reach the rendered mesh. MD2 character meshes take part in `traverse()` and raycasts. `Md2Character.syncWeapon()` and `Md2CharacterComplex.updateBehaviors()` and `updateAnimations()` are new.

- 3dc56c7: Add 6 native-backed compatibility add-on routes: `physics/*` (`AmmoPhysics`, `JoltPhysics`), `modifiers/*` (`CurveModifierGPU`), and `offscreen/*` (`jank`, `offscreen`, `scene`).
- ed2da1b: Use ArcballControls, TrackballControls and DragControls through the add-on import paths. Connect perspective and orthographic cameras, picked targets, pointer and wheel input, keyboard modes and group dragging.
- 3dc56c7: Add the remaining 8 RFC 0012-compliant `three/addons/shaders/*` compatibility descriptors (`AfterimageShader`, `BokehShader`, `DigitalGlitch`, `DotScreenShader`, `FilmShader`, `HalftoneShader`, `SAOShader`, `VelocityShader`).
- ed2da1b: Add 16 native-backed `three/addons/postprocessing/*` compatibility passes (`SMAAPass`, `GlitchPass`, `LUTPass`, `HalftonePass`, `BokehPass`, `OutlinePass`, `RenderPixelatedPass`, `SSAARenderPass`, `TAARenderPass`, `SSAOPass`, `GTAOPass`, `SAOPass`, `SSRPass`, `RenderTransitionPass`, `CubeTexturePass`, and `MaskPass`/`ClearMaskPass` with `EffectComposer` coverage-mask scoping).
- ed2da1b: Shade lines, dashes, points, sprites and shadow catchers with typed material nodes on WebGL and WebGPU. Support projected point centers, size attributes and camera-facing sprites with custom clip coordinates.
- 3dc56c7: Add all 16 `three/addons/generators/*` compatibility add-on routes (`CityGenerator`, `ForestGenerator`, `TerrainGenerator`, `TreeGenerator`, and `generators/city/*`) backed by native `@fourjs/geometry` and `fourJS` procedural builders.

  `ForestGenerator` places 5,000 trees by default, not 500,000, because each tree is a separate scene node. `setCameraPosition()` hides distant trees with the r187 `from` and `to` distances.

- ed2da1b: Add `DRACOExporter` (completing `three/addons/exporters/*` 8/8) and 11 native-backed `three/addons/loaders/*` modules (`3DMLoader`, `LDrawLoader`, `LWOLoader`, `MaterialXLoader`, `NRRDLoader`, `UltraHDRLoader`, `JXLLoader`, `SPLATLoader`, `KSPLATLoader`, `SPZLoader`, `GaussianSplatPLYLoader`).
- ed2da1b: Attach and sample depth textures from 2D and cube render targets on WebGL or WebGPU. Toggle native depth sampling while preserving the color texture identity.
- ed2da1b: Add 11 Three.js r187 compatibility add-ons backed by native fourJS decoders and exporters: `FBXLoader`, `ColladaLoader`, `KMZLoader`, `USDLoader`, `USDZLoader`, `3MFLoader`, `AMFLoader`, `TDSLoader`, `VRMLLoader`, `USDZExporter`, and `CurveExtras` (all 14 parametric curves).
- ed2da1b: Export `marchingCubesCases` from `@fourjs/geometry` and add 14 native-backed `three/addons/*` routes: `objects/Sky`, `objects/GroundedSkybox`, `objects/ShadowMesh`, `objects/Lensflare`, `objects/MarchingCubes`, `helpers/PositionalAudioHelper`, `helpers/AnimationPathHelper`, `helpers/ViewHelper`, `utils/ColorUtils`, `utils/GeometryUtils`, `utils/CameraUtils`, `utils/SortUtils`, `utils/WorkerPool`, and `utils/unwrapUVs`.
- fae44ba: Add RFC 0012-compliant typed `three/addons/postprocessing/ShaderPass.js` and 33 native-backed `three/addons/shaders/*` screen-space shader descriptors backed directly by `@fourjs/render`'s closed screen-effect IR.
- ed2da1b: Bind typed mesh node materials to fourJS lighting, normal and matcap graphs on WebGL and WebGPU. Add typed MaterialX operations, scene lighting, fog, depth and texture filters. Support an optional positional light budget and authored vertex positions in native graph builders.
- ed2da1b: Build parametric surfaces, lofts, rounded boxes, wire boxes, teapots, convex geometry, projected decals and extruded typeface text with the geometry add-ons. Save their generated buffers as editable scene data.
- ed2da1b: Evaluate weighted NURBS curves, surfaces and volumes using compatibility add-ons. Sample basis derivatives in original knot units with optional one-sided span selection in fourJS motion.
- ed2da1b: Add 13 native-backed `three/addons/*` compatibility modules: `Reflector`, `Refractor`, `Water`, `Water2`, `ReflectorForSSRPass`, `CSS2DRenderer`, `CSS3DRenderer`, `AsciiEffect`, `TextureHelper`, `LightProbeHelper`, `ShadowMapViewer`, `SceneOptimizer`, and `CurveModifier` (`Flow`, `InstancedFlow`).
- ed2da1b: Read HDR, OpenEXR, TIFF and Targa textures through the compatibility loaders. Preserve linear floating-point values and export texture or render-target pixels as OpenEXR or uncompressed KTX2.
- 00af60b: Add all 8 `three/addons/transpiler/*` compatibility modules (`AST`, `GLSLDecoder`, `Linker`, `ShaderToyDecoder`, `TSLEncoder`, `Transpiler`, `TranspilerUtils`, `WGSLEncoder`).
- ed2da1b: Use `If`, `Switch` and `Stack` inside typed `Fn` shader expressions. Both renderers support nested local updates, grouped case labels and exact signed or unsigned integer matching.
- b20543c: Add compatibility routes for ambient light data, bleach bypass, sepia, and circular TSL masks.
- 3dc56c7: Add the `computeHaltonOffsets` helper on the `three/addons/tsl/utils/TAAUtils.js` route.
- ed2da1b: Compose reusable typed shader expressions through `Fn` and `overloadingFn` on WebGL2 and WebGPU. Share the native function layout validator and keep a graph builder reusable after a rejected recursive call.
- ed2da1b: Add compatibility `SkeletonUtils`, `SceneUtils`, `SimplifyModifier`, `TessellateModifier`, `EdgeSplitModifier` and `RectAreaLightHelper` add-ons backed by native `@fourjs/geometry` and compatibility scene/animation primitives.
- 3dc56c7: Add 10 native-backed Three.js r187 compatibility add-on routes for volumetric slicing (`Volume`, `VolumeSlice`), morph animation (`MorphAnimMesh`, `MorphBlendMesh`), creased tile normals (`TileCreasedNormalsPlugin`), procedural wood and LDraw materials (`WoodNodeMaterial`, `LDrawConditionalLineMaterial`, `LDrawConditionalLineNodeMaterial`), and texture decompression (`WebGLTextureUtils`, `WebGPUTextureUtils`).

  `WoodNodeMaterial` draws its grain, uses the r187 clearcoat of each finish and changes its grain with `setGrain()`. `MorphAnimMesh` and `MorphBlendMesh` write the weights that the renderer reads, and `MorphAnimMesh.playAnimation()` throws an error for an unknown name.

- ed2da1b: Load MagicaVoxel models and MD2 animations from files or memory. Build editable voxel surfaces and occupancy textures from shared chunks and play named MD2 morph clips with the fourJS mixer.
- ed2da1b: Add WebGPU core exports (`TSL`, `PostProcessing`, `QuadMesh`, `ClippingGroup`, `BundleGroup`, storage attributes/textures, `NodeMaterialObserver`, `NodeUtils`) and 68 TSL exports (`Color4`, bounded `Loop`/`Break`/`Continue`, `Discard`, live `material*` accessors, `reference`/`materialReference`/`range`, `fog`, `billboarding`, `pmremTexture`, `viewportLinearDepth`, `refractView`/`refractVector`, `LTC_*`, shadow filters, `sample`, `defined`, uniform groups, and builtin lighting contexts).
- ed2da1b: Expand `three/webgpu` (+18 exports, 485/637) and `three/tsl` (+82 exports, 574/819) with native-backed `PassNode`/`ToonOutlinePassNode`/`pass`/`depthPass`/`passTexture`/`toonOutlinePass`, `ReflectorNode`/`reflector`, `RTTNode`/`rtt`/`convertToTexture`, `RenderOutputNode`, `RenderPipeline`, `RendererUtils`, `InspectorBase`, GPU `storage`/`storageElement`/`attributeArray`/`instancedArray`/`storageTexture*`/`bufferAttribute*`, live `background*`/`velocity`/`positionPrevious`, `clipping*`, `subBuild`, 21 remaining physical `material*` accessors, `NodeError`/`StackTrace`/`ChainMap`, r187 node enums/constants, and `Three_TSL`.
- 3dc56c7: Add the remaining 9 `three/addons/webxr/*` routes (completing `webxr/*` 13/13) and `three/addons/loaders/GLTFGaussianSplatLoaderExtension.js` backed by native `@fourjs/render` `GaussianSplatMesh`.

  `GLTFGaussianSplatLoaderExtension` reads the `KHR_gaussian_splatting:*` attributes, returns a `GaussianSplat` and rejects incomplete primitives. It does not decode SPZ-compressed splats.

- ecdc9b9: Export `parseOpenTypeTypefaceData` from `@fourjs/text/opentype` and add 9 native-backed Three.js r187 compatibility add-ons (`TTFLoader`, `GaussianSplat`, `GaussianSplatUtils`, `Projector`, `SVGRenderer`, `VRButton`, `ARButton`, `XRButton`, `Text2D`).
- ed2da1b: Load DDS and KTX 1 block textures through compatibility imports. Sample compressed 2D mip chains, cube faces and sparse texture arrays on supported devices.
- 3929d7f: Add native fourJS controls and glTF import and export to the optional compatibility entry points. Share loading progress, resource resolution and cancellation through a loading manager.
- 924cc19: Add animated MD2 morph-target/clip and companion-skin import plus Wavefront OBJ + MTL (.zip) archive export to `examples/editor`.
- 924cc19: Allow custom Object JSON material writers to request native material fields while supplying their own texture references. Preserve single-pass rendering on export.
- 924cc19: Support clearcoat, sheen, thin-film iridescence, and dielectric transmission with Beer-Lambert volume attenuation in the fourJS scene editor CPU path tracer.
- 924cc19: Render camera-facing sprites, line segments, and point clouds in the `examples/editor` CPU path tracer, and automatically convert 6-face Object JSON `CubeTexture` scene backgrounds and environments into equirectangular panoramas.
- 924cc19: Support scripted light intensity/color and camera FOV/zoom preview in `examples/editor` isolated playback and approved renders, and wire live fourJS script completions and hover docs into the `@fourjs/ui/editor` script dialog.
- 396846b: Add `dispose()` to glTF instances. Release generated meshes and materials at the end of each import, retaining shared geometry and textures until the last instance is disposed.
- ed2da1b: Retain the authored glTF strip or loop topology for native consumers and support editable point and line primitives through the optional glTF loader and exporter.
- ed2da1b: Add group animation, property bindings, normal and depth materials, light shadow controls, multi-camera frustum tests and an independent console callback to the optional compatibility imports.
- ed2da1b: Use a drawable canvas child as a live HTML texture through compatibility imports. Convert pixel and compressed-format identifiers for WebGL using the current device extensions.
- ed2da1b: Expose instanced buffer geometry and geometry-driven attribute rates for custom vertex inputs. Honor draw counts and repeated instance attributes on WebGL2 and WebGPU.
- ed2da1b: Support byte volumes and texture arrays in compatibility imports with native layered uploads, independent update tracking and serialized depth.
- ed2da1b: Add editable materials, sprite and rig helpers, typed uniform snapshots and three camera control imports. Clear held movement when a view loses focus and clean up pointer capture on disposal.
- ed2da1b: Allow standard and physical materials to override scene lighting with their own environment map, intensity and rotation. Release GPU cube uploads when the source texture is disposed.
- ed2da1b: Add optional OBJ, PLY and STL exporter entry points backed by native fourJS geometry writers.
- ed2da1b: Support stereo rigs, camera arrays and distance-based levels of detail through the optional scene adapters. Preserve tangent and secondary UV streams across geometry edits and JSON exchange.
- ed2da1b: Play packed and named morph weights and skeletal joint tracks through the compatibility animation mixer. Preserve animated triangle morphs through glTF and GLB interchange and support bounded CPU playback of longer position caches.
- ed2da1b: Draw and pick line strips, loops, segments and point sprites. Load cube textures and use panoramas or cube maps for background and scene lighting in compatible scenes.
- ed2da1b: Edit interleaved fields and pack them for rendering and scene exchange. Pose and pick skinned triangle meshes and preserve their bind matrices and bone hierarchies through Object JSON and attached glTF imports and exports.
- ed2da1b: Add scene guides and rigid mesh instances to the optional compatibility entry points. Animate colors, visibility and names with the native mixer. Convert authored colors, fit textures and measure packed texture levels.
- 3929d7f: Add optional compatibility helpers for browser images, dynamic textures, Web Audio playback and frame timing. Keep cached file representations separate and leave credentialed requests uncached.
- d0181ae: Support named scene revisions, immutable project settings, batch changes with explicit selection, direct history navigation and atomic restoration through the editor entry points.
- ed2da1b: Read PDB molecules and VTK geometry directly from memory, including compressed XML grids. Add compatible PDB, VTK, BVH and MDD loaders with managed file loading, skeleton animation and editable point-cache frames.
- ed2da1b: Add animated uniforms, coordinate transforms, procedural mapping, color and integer operations to the opt-in shader API. Use the existing fourJS graph and draw callbacks on both rendering backends.
- ed2da1b: Expose classic, toon, matcap, radial and shadow receiver materials and prefiltered scene environments through optional compatibility imports. Add opt-in hemisphere and vertex displacement support to native lighting graphs and recognize scene-lit toon surfaces in outline passes.
- ed2da1b: Add typed light responses, roughness, spherical harmonic irradiance and GGX lookup helpers to the TSL compatibility module. Bind and release each node material's lookup texture with its active graph.
- eb4f4d5: Add reusable, tree-shakeable `DockTabs`, `ContextMenu`, and `PropertyGrid` workbench widgets to `@fourjs/ui`.
- bccf2dc: Add cross-file `EditorBookmarkManager` and built-in pure TypeScript Shell (`sh`/`bash`/`zsh`) and SQL language services (`SHELL_MONARCH_LANGUAGE`, `registerShellLanguage`, `analyzeShellText`, `registerShellLanguageFeatures`, `SQL_MONARCH_LANGUAGE`, `registerSqlLanguage`, `analyzeSqlText`, `formatSqlText`, `registerSqlLanguageFeatures`) to `@fourjs/ui/editor`.
- 924cc19: Add a built-in pure-TypeScript HTML5 language service (`analyzeHtmlText`, `formatHtmlText`, `registerHtmlLanguageFeatures`) to `@fourjs/ui/editor` with live syntax and duplicate-attribute diagnostics, outline symbols, folding ranges, matching-tag highlights, synchronized open/close tag rename, formatting, hover docs, and tag/attribute/value completions.
- 924cc19: Add a built-in pure-TypeScript JSON language service (`analyzeJsonText`, `formatJsonText`, `registerJsonLanguageFeatures`) to `@fourjs/ui/editor` providing live syntax/schema diagnostics, duplicate-key warnings, outline symbols, formatting, hover docs, and schema-aware completions with zero external dependencies.
- bccf2dc: Add deterministic editor macro recorder/replay registry (`EditorMacroRecorder`, `EditorMacroRegistry`), user snippet library (`SnippetLibrary`, `expandUserSnippet`), and pure TypeScript INI/`.env`/`.properties` language service (`INI_MONARCH_LANGUAGE`, `registerIniLanguage`, `analyzeIniText`, `formatIniText`, `registerIniLanguageFeatures`) to `@fourjs/ui/editor`.
- c706f19: Add pure TypeScript built-in Markdown and Python language services (`analyzeMarkdownText`, `formatMarkdownText`, `registerMarkdownLanguageFeatures`, `analyzePythonText`, `registerPythonLanguageFeatures`) to `@fourjs/ui/editor`.
- 73d687b: Add pure TypeScript built-in WGSL & GLSL shader language services (`analyzeShaderText`, `formatShaderText`, `registerShaderLanguageFeatures`) to `@fourjs/ui/editor`.
- eb4f4d5: Add reusable `NumberInput`, `ColorPicker`, and `TreeView` scene-inspector widgets to `@fourjs/ui`.

  Fix sliders so End reaches a maximum that aligns with the decimal step, such as 1.5 with a minimum and step of 0.05.

- bccf2dc: Add tree-shakeable studio widgets `LightRigWidget` (with `kelvinToLinearRgb` and `LIGHT_RIG_PRESETS`), `EnvironmentMapWidget`, and `AnimationClipPlayerWidget` to `@fourjs/ui`.
- bccf2dc: Add tree-shakeable studio widgets `TexturePreviewWidget`, `MaterialSwatchWidget`, and `CameraRigWidget` (plus `focalLengthToVerticalFovDeg`, `verticalFovDegToFocalLength`, and `MATERIAL_SWATCH_PRESETS`) to `@fourjs/ui`.
- eb4f4d5: Add tree-shakeable `Toolbar`, `ToastHost`, and `AssetGrid` studio workbench widgets to `@fourjs/ui`.
- ed2da1b: Read Wavefront OBJ and MTL from memory with the native loading limits. Import triangle meshes, polyline segments, points and named materials through the compatibility loaders.
- ed2da1b: Connect controllers, grips and hand joints to native groups. Present stereo views through the WebGL renderer’s XR manager and restore the desktop animation loop on exit.

### Patch Changes

- ed2da1b: Follow live texture matrices and UV channel switches for automatic 2D lookups in typed node materials. Keep explicit coordinates and integer texel reads unchanged.
- 924cc19: Wire `@fourjs/ui/editor` built-in JavaScript language service (live syntax diagnostics, symbols, folding, highlights) into `examples/editor` script editing, add exact Cineon/AgX/Neutral tone-mapping curves matching `@fourjs/render`, and apply Beer-Lambert distance fog across secondary reflection/refraction bounces in the CPU path tracer.
- ed2da1b: Support optional whole-surface clears on WebGL and WebGPU viewports. Clear the gaps around inset compatibility cameras when autoClear is enabled and pass the renderer pixel ratio to screen shaders while preserving drawing-buffer dimensions.
- fe0943a: Correct inspector layout, previews and render timing. Preserve scene add-on state and resources.
- 3c7ec8c: Preserve authored USD and COLLADA scene transforms and honor MaterialX connections and sampler settings.
- 53e2a9c: Reduce repeated work when loading models, filling paths and filtering environment maps.
- 9e14be9: Generate the architecture reports instead of storing them in Git. The written guides keep the word generated in place of each changing verification count.
- Updated dependencies [3929d7f]
- Updated dependencies [ed2da1b]
- Updated dependencies [d29bcde]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [3dc56c7]
- Updated dependencies [3dc56c7]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ecdc9b9]
- Updated dependencies [43d043a]
- Updated dependencies [396846b]
- Updated dependencies [ed2da1b]
- Updated dependencies [dce1186]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [af8afc3]
- Updated dependencies [53e2a9c]
- Updated dependencies [bfbf982]
- Updated dependencies [924cc19]
- Updated dependencies [d0181ae]
- Updated dependencies [ed2da1b]
- Updated dependencies [ed2da1b]
- Updated dependencies [bccf2dc]
- Updated dependencies [eb4f4d5]
- Updated dependencies [bccf2dc]
- Updated dependencies [924cc19]
- Updated dependencies [924cc19]
- Updated dependencies [bccf2dc]
- Updated dependencies [924cc19]
- Updated dependencies [634396b]
- Updated dependencies [bccf2dc]
- Updated dependencies [c706f19]
- Updated dependencies [bccf2dc]
- Updated dependencies [924cc19]
- Updated dependencies [73d687b]
- Updated dependencies [bccf2dc]
- Updated dependencies [bccf2dc]
- Updated dependencies [eb4f4d5]
- Updated dependencies [eb4f4d5]
- Updated dependencies [bccf2dc]
- Updated dependencies [bccf2dc]
- Updated dependencies [eb4f4d5]
- Updated dependencies [bccf2dc]
- Updated dependencies [3c7ec8c]
- Updated dependencies [eb4f4d5]
- Updated dependencies [eb4f4d5]
- Updated dependencies [eb4f4d5]
- Updated dependencies [bccf2dc]
- Updated dependencies [ed2da1b]
  - @fourjs/geometry@0.6.0
  - @fourjs/render@0.5.0
  - @fourjs/ui@0.6.0
  - @fourjs/assets@0.6.0
  - @fourjs/render-webgl@0.5.0
  - @fourjs/scene@0.4.0
  - @fourjs/render-webgpu@0.5.0
  - @fourjs/math@0.4.0
  - @fourjs/materials@0.3.0
  - @fourjs/motion@0.3.0
  - @fourjs/text@1.1.0
  - @fourjs/input@0.3.5
  - @fourjs/physics-soft@0.3.3
  - @fourjs/render-canvas@0.5.0
  - @fourjs/render-svg@0.5.0
  - @fourjs/animation@0.3.3
  - @fourjs/diagnostics@0.3.2
  - @fourjs/particles@0.4.2
  - @fourjs/physics@0.3.3
  - @fourjs/serialization@0.3.3
  - @fourjs/core@0.2.2
  - @fourjs/physics-box2d@0.3.3
  - @fourjs/physics-physjs@0.1.5
  - @fourjs/physics-rapier@0.3.3

## 1.2.0

### Minor Changes

- 152eb88: Add `SceneEditorSession` to the dedicated UI editor entry points. Scene editors can share selection, project edits and bounded undo and redo history across the viewport, outliner and inspector.

### Patch Changes

- Updated dependencies [5b7d2f5]
- Updated dependencies [2a1e2a1]
- Updated dependencies [152eb88]
- Updated dependencies [ab09791]
  - @fourjs/geometry@0.5.2
  - @fourjs/text@1.0.2
  - @fourjs/assets@0.5.2
  - @fourjs/ui@0.5.0
  - @fourjs/serialization@0.3.2
  - @fourjs/input@0.3.4
  - @fourjs/physics-soft@0.3.2
  - @fourjs/render@0.4.2
  - @fourjs/render-canvas@0.4.2
  - @fourjs/render-svg@0.4.2
  - @fourjs/render-webgl@0.4.2
  - @fourjs/render-webgpu@0.4.2

## 1.1.0

### Minor Changes

- 010b587: Add standalone code and diff editors through the dedicated UI editor entry points. Applications can opt into syntax highlighting, language providers, keyboard editing, accessible browser widgets, and side-by-side or inline diffs without loading the editor in the default UI entry point.

### Patch Changes

- Updated dependencies [010b587]
- Updated dependencies [010b587]
  - @fourjs/ui@0.4.0
  - @fourjs/animation@0.3.2
  - @fourjs/assets@0.5.1
  - @fourjs/core@0.2.2
  - @fourjs/diagnostics@0.3.1
  - @fourjs/geometry@0.5.1
  - @fourjs/input@0.3.3
  - @fourjs/materials@0.2.3
  - @fourjs/math@0.3.1
  - @fourjs/motion@0.2.3
  - @fourjs/particles@0.4.1
  - @fourjs/physics@0.3.1
  - @fourjs/physics-box2d@0.3.1
  - @fourjs/physics-physjs@0.1.4
  - @fourjs/physics-rapier@0.3.1
  - @fourjs/physics-soft@0.3.1
  - @fourjs/render@0.4.1
  - @fourjs/render-canvas@0.4.1
  - @fourjs/render-svg@0.4.1
  - @fourjs/render-webgl@0.4.1
  - @fourjs/render-webgpu@0.4.1
  - @fourjs/scene@0.3.1
  - @fourjs/serialization@0.3.1
  - @fourjs/text@1.0.1

## 1.0.0

### Major Changes

- c174b6d: Replace the optional HarfBuzz adapter with TypeScript shaping for horizontal Latin, Greek, Cyrillic and Arabic. Change imports from `@fourjs/text/harfbuzz` or `fourJS/text/harfbuzz` to the corresponding `/native` entry and construct `new NativeShapingEngine()` without fetching WASM. For other scripts or unsupported features, supply a compatible `ShapingEngine` to layout. See the text package migration guide for font and feature limitations.

### Minor Changes

- f34d601: Mount fourJS controls in a browser with an optional theme, editable inputs, keyboard navigation, and pointer gestures. The browser view preserves widget ownership and can share the application's display clock.
- 0137e43: Add native tabs, option groups, async content, dialogs, banners, notifications and floating windows. Toggle and Tooltip now support application-controlled updates.
- e434ce0: Add the optional `@fourjs/text/native` and `fourJS/text/native` entry points for Latin, Greek, Cyrillic and Arabic. The TypeScript shaper accepts font bytes directly and supports fallback, bidi layout, positioned paths and glyph geometry.
- d07084d: `instantiateScene` and `instantiateSceneNodes` accept optional limits on nodes and explicit shape points across a document. The reader checks the limits before constructing the first live node. Existing loads retain their previous behavior.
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

- 89e52d9: Arcball controls stop rotating after release when damping is nonpositive or nonfinite.
  GLB hierarchy export copies only translation, rotation and scale from a node's `trs` object.
- 2b1160e: Keep street tree crowns, bench backs and hydrant fittings aligned when dimensions change. Keep horizontal plane guides level even at large sizes.
- Updated dependencies [2b1160e]
- Updated dependencies [89e52d9]
- Updated dependencies [9c8502d]
- Updated dependencies [f34d601]
- Updated dependencies [3c82c3d]
- Updated dependencies [4699504]
- Updated dependencies [d07084d]
- Updated dependencies [0137e43]
- Updated dependencies [d07084d]
- Updated dependencies [2b1160e]
- Updated dependencies [3a9f8eb]
- Updated dependencies [4734b27]
- Updated dependencies [654e54c]
- Updated dependencies [9868dad]
- Updated dependencies [3c82c3d]
- Updated dependencies [fa21a21]
- Updated dependencies [89e52d9]
- Updated dependencies [9debcb6]
- Updated dependencies [2b1160e]
- Updated dependencies [dacd68b]
- Updated dependencies [2b1160e]
- Updated dependencies [44b8847]
- Updated dependencies [c174b6d]
- Updated dependencies [e434ce0]
- Updated dependencies [fd25ecf]
- Updated dependencies [075fa77]
- Updated dependencies [2b1160e]
- Updated dependencies [2b1160e]
- Updated dependencies [6cce6b5]
- Updated dependencies [654e54c]
- Updated dependencies [dea2ce0]
- Updated dependencies [1fa3fd2]
- Updated dependencies [b0f06bc]
- Updated dependencies [a24195b]
- Updated dependencies [1ca3ec0]
- Updated dependencies [d07084d]
- Updated dependencies [8dbf01c]
- Updated dependencies [cd754e0]
- Updated dependencies [dea2ce0]
- Updated dependencies [a24195b]
- Updated dependencies [1a52723]
- Updated dependencies [5cb4989]
- Updated dependencies [89e52d9]
- Updated dependencies [9868dad]
- Updated dependencies [dea2ce0]
- Updated dependencies [3c82c3d]
- Updated dependencies [dea2ce0]
- Updated dependencies [a24195b]
  - @fourjs/animation@0.3.1
  - @fourjs/geometry@0.5.0
  - @fourjs/assets@0.5.0
  - @fourjs/ui@0.3.0
  - @fourjs/scene@0.3.0
  - @fourjs/text@1.0.0
  - @fourjs/diagnostics@0.3.0
  - @fourjs/render-webgl@0.4.0
  - @fourjs/physics@0.3.0
  - @fourjs/motion@0.2.2
  - @fourjs/particles@0.4.0
  - @fourjs/input@0.3.2
  - @fourjs/render@0.4.0
  - @fourjs/serialization@0.3.0
  - @fourjs/render-webgpu@0.4.0
  - @fourjs/render-canvas@0.4.0
  - @fourjs/render-svg@0.4.0
  - @fourjs/materials@0.2.2
  - @fourjs/physics-rapier@0.3.0
  - @fourjs/physics-box2d@0.3.0
  - @fourjs/physics-physjs@0.1.3
  - @fourjs/physics-soft@0.3.0
  - @fourjs/core@0.2.1

## 0.5.0

### Minor Changes

- 549a097: Read TrueType and OpenType fonts in TypeScript. `fourJS/text/opentype` no longer depends on opentype.js. Damaged glyphs, endless composites and endless subroutines are refused with `UNTRUSTED_INPUT_REJECTED`. Characters that a font maps to glyph 0 now count as missing, so `fontChain` can supply them. Fallback fonts in `createOpenTypeMsdfAtlas` are scaled by their own units per em. Atlases build about four times as fast, and `createOpenTypeMsdfAtlas` throws a `RangeError` for outlines that need too much work.
- b3d1fb6: Decode Rhino 3DM files in TypeScript. **Breaking:** `createRhinoLoader(options?)` no longer takes a rhino3dm codec as its first argument, and applications no longer need the rhino3dm JavaScript or WebAssembly files. The loader reads Rhino 2 to Rhino 8 archives and refuses damaged ones with `UNTRUSTED_INPUT_REJECTED`. Objects without an id get the same generated id on every load.

### Patch Changes

- 4fdcda6: Run `simplifyGeometryByVertexCount` without WebAssembly. The edge collapse is now TypeScript, ported from meshoptimizer 1.3, and returns the same meshes. `@fourjs/geometry` no longer depends on `meshoptimizer`. Applications that pass `MeshoptDecoder` to `createGltfLoader` install the package themselves, as before.
- Updated dependencies [549a097]
- Updated dependencies [4fdcda6]
- Updated dependencies [b3d1fb6]
  - @fourjs/text@0.3.0
  - @fourjs/geometry@0.4.1
  - @fourjs/assets@0.4.0
  - @fourjs/ui@0.2.4
  - @fourjs/input@0.3.1
  - @fourjs/physics-soft@0.2.3
  - @fourjs/render@0.3.4
  - @fourjs/render-canvas@0.3.4
  - @fourjs/render-svg@0.3.4
  - @fourjs/render-webgl@0.3.4
  - @fourjs/render-webgpu@0.3.4

## 0.4.0

### Minor Changes

- fefa8df: Validate transient graph inputs against their actual producers. Select sprite sheet cells from normalized age. Add offline audio attenuation, guard suspended contexts and clean up failed audio and XR setup.
- 1af4947: Load glTF material variants and select or reset them per scene instance. Forward gamepad connection and disconnection events through the scene input system.

### Patch Changes

- Updated dependencies [6014979]
- Updated dependencies [fefa8df]
- Updated dependencies [86bf817]
- Updated dependencies [1af4947]
  - @fourjs/math@0.3.0
  - @fourjs/geometry@0.4.0
  - @fourjs/animation@0.3.0
  - @fourjs/render@0.3.3
  - @fourjs/particles@0.3.0
  - @fourjs/assets@0.3.0
  - @fourjs/input@0.3.0
  - @fourjs/core@0.2.0
  - @fourjs/diagnostics@0.2.1
  - @fourjs/materials@0.2.1
  - @fourjs/motion@0.2.1
  - @fourjs/physics@0.2.2
  - @fourjs/physics-box2d@0.2.2
  - @fourjs/physics-physjs@0.1.2
  - @fourjs/physics-rapier@0.2.2
  - @fourjs/physics-soft@0.2.2
  - @fourjs/render-canvas@0.3.3
  - @fourjs/render-svg@0.3.3
  - @fourjs/render-webgl@0.3.3
  - @fourjs/render-webgpu@0.3.3
  - @fourjs/scene@0.2.1
  - @fourjs/serialization@0.2.1
  - @fourjs/text@0.2.2
  - @fourjs/ui@0.2.3

## 0.3.1

### Patch Changes

- 0e7d4b1: Keep WebGL draws on the active framebuffer when a material first samples a new or resized render target.
- Updated dependencies [0e7d4b1]
  - @fourjs/render-webgl@0.3.2

## 0.3.0

### Minor Changes

- 925e39c: Add WaveDeformer to animate flexible meshes with a fixed root and a traveling wave. Reuse vertex buffers and update normals and tangents in place.

  Fix WebGPU particle rendering so textured and rotated particles use the correct instance stride and sample their maps.

### Patch Changes

- Updated dependencies [925e39c]
  - @fourjs/geometry@0.3.0
  - @fourjs/render-webgpu@0.3.1
  - @fourjs/input@0.2.1
  - @fourjs/physics-soft@0.2.1
  - @fourjs/render@0.3.1
  - @fourjs/text@0.2.1
  - @fourjs/ui@0.2.2
  - @fourjs/render-canvas@0.3.1
  - @fourjs/render-svg@0.3.1
  - @fourjs/render-webgl@0.3.1

## 0.2.1

### Patch Changes

- Updated dependencies [15a5021]
  - @fourjs/render@0.3.0
  - @fourjs/render-webgl@0.3.0
  - @fourjs/render-webgpu@0.3.0
  - @fourjs/ui@0.2.1
  - @fourjs/render-canvas@0.3.0
  - @fourjs/render-svg@0.3.0

## 0.2.0

### Minor Changes

- 093b217: Import raw or zipped AMF objects, material bindings and colored mesh volumes, and instantiate their named scene hierarchy.
- c0baa24: Visualize sampled position tracks and their keyframe markers as native scene geometry.
- dab3949: Accept registered physics world options, managed input and GPU context preferences in Application. Add typed wheel, double-click, gamepad and two-pointer events for scene nodes.
  Add indexed scene snapshots, an oblique camera, viewport depth clears and expanded accessibility state.
- 41c4fb7: Pan the ArcballControls camera and orbit pivot with secondary-button or modified primary-button drags.
- d837b9e: Animate arcball focus and decelerate fast orbit gestures on release. Show the pivot and its current radius with three native axis rings.
- a61adc5: Constrain ArcballControls zoom with camera distance, orthographic zoom and perspective field-of-view limits.
- 58ca5e7: Support alternating image rows when converting a rendered color attachment to ASCII.
- 80a1983: Render native color attachments as monochrome text or colored HTML with a configurable ASCII character ramp.
- f032f77: Support monochrome HTML and r187 character-spacing presets in ASCII render target output.
- 007cdd7: Build a native city scene with seeded tower facades, shared street furniture, pedestrians and vehicles.
- 98c0907: Await material and texture extension payloads when exporting binary or standalone glTF.
- c57c1a8: Support local positive-Z directional audio emitters and matching cone guides for Three.js-authored scene orientations.
- f5ee5a3: Render backlit dielectric surfaces with independently textured diffuse transmission and preserve KHR_materials_diffuse_transmission through glTF import and GLB export.
- 8014179: Bake mesh and morph geometry along native 3D paths using transported frames, including rigid placement and closed-loop wrapping.
- cd06bfb: Bake retargeted skeletal animation into independent clips and inspect the target joints selected by a live retarget mapping.
- 1e3b6b2: Batch, instance, `LOD` and `Bone` Object JSON round-trip comparisons against
  r187 `ObjectLoader` in both directions, in
  `packages/fourjs/tests/three-object-batch-json.test.mjs`.

  `InstancedMesh` keeps its count, every `instanceMatrix` element, every
  `instanceColor` triple and whether that table exists at all, one shared geometry
  object after reload, and the mesh-level morph weights and dictionary.
  `BatchedMesh` now exports: capacity, per-geometry reserved vertex/index spans
  and packed draw ranges, per-instance geometry ids, transforms, visibility and
  RGBA colours, the sparse instance ids a delete leaves behind, and
  `perObjectFrustumCulled`/`sortObjects`, with its three data textures embedded as
  image records. `LOD` keeps every level object, distance and hysteresis plus
  `autoUpdate`; `Bone` keeps its transform and parent/child chain.

  `@fourjs/render`'s `BatchedMesh` gains `geometryIds()` and `getGeometryAt(id)` so
  an exporter can read registered shapes without reaching into private state.

  Three gaps are documented and asserted rather than skipped: r187 never
  serializes `InstancedMesh.morphTexture` (per-instance morph weights) or
  `BufferGeometry.drawRange`, and `writeThreeObject` mints its own geometry UUIDs
  while still emitting one shared geometry per document.

- 78f8966: Limit buffer playback to a duration in source seconds, with remaining playback preserved across pauses and loop edits.
- 1511b3d: Play, pause and loop audio buffers at variable rates, and read frequency spectra through the optional scene audio entry point.
- e880bb8: Replace decoded audio buffers with optional immediate playback.
- 375c1f6: Load BVH motion capture into native bone hierarchies, skeletons, and animation clips.
- 8063f27: Select bone translation and rotation tracks independently when instantiating BVH motion.
- efa334e: Copy native perspective and orthographic camera state independently, preserve source focus through scene exchange, and let stereo eyes inherit focus or select their own visibility masks.
- 0a01b96: Add a transformed camera helper with independently colored frustum edges, eye cone, up marker, target and crosshairs.
- 4bd13c2: Camera Object JSON round-trip comparisons against r187 `ObjectLoader` for
  `PerspectiveCamera` and `OrthographicCamera` (lens fields, tiled views, layers,
  up and the 16 local matrix elements, both directions). The Object JSON camera
  reader now assigns a serialized view tile verbatim like r187's loader and only
  recomputes the projection, so an aspect authored after tiling or a tile r187
  cleared keeps its stored value instead of being re-derived from the tile's full
  image.
- 53cd36a: Support physical lens settings, zoom and view-plane measurements for camera framing.
- 26c3d10: Capture readable byte and floating-point render targets as KTX2 textures or linear OpenEXR images.
- 34becd2: Visualize fitted cascade frusta, split planes and directional shadow bounds with CascadeShadowHelper.
- c21cb06: Render wavelength-dependent refraction on both GPU backends and preserve KHR_materials_dispersion through glTF import and GLB export.
- 819785c: Render generated city vehicles with body-specific paint, glass, wheels and emissive lamps using native physically based materials.
- 76938e9: Generate sedan, SUV and taxi vehicle meshes and group city cars by body and paint.
- 2050733: Generate five city street-furniture models with indexed geometry and per-vertex material zones.
- 5a461a0: Build rounded sidewalk slabs and curbs and street trees with deterministic crown normals.
- 4725252: Shade generated city sidewalks with procedural concrete and granite color, roughness and relief.
- 7003182: Generate standing and walking pedestrian meshes and deterministic crowd instance batches.
- 4bdf7d0: Give generated city pedestrians seeded physical outfits, hairlines, facial features and accessories.
- ef93325: Render generated street furniture with seed-independent physical finishes and lit traffic signals.
- 8fb4f29: Restore masked and hashed alpha for classic materials, including separately transformed green-channel alpha maps.
- 544a0bf: Restore rotated environment reflection, refraction and blending for imported Lambert and Phong materials.
- 33a5305: Restore baked lighting and ambient occlusion in Lambert and Phong materials.
- 0968724: Restore normal and bump mapping on imported classic lit surfaces.
- 75e2414: Read secondary UVs in surface graphs and restore independent classic material texture transforms from Three.js JSON.
- 46c6e82: Support independent clearcoat strength, roughness and normal maps on WebGL and WebGPU and preserve their selected UVs and transforms through glTF import and binary scene export.
- a4ebfea: Clone configured audio buffer players into independent voices, including reusable clip offsets and durations.
- b0a4797: Add cloneSceneNode and copySceneNode for native hierarchies with shared render assets and independent transform and component state.
- 7d1f85f: Honor COLLADA material sidedness and texture placement, and convert common-profile diffuse, emissive and specular colors to linear light on import.
- f6e4c59: Load COLLADA kinematic joint axes and operate bound revolute and prismatic joints on native scene instances.
- 8571709: Instantiate cameras, ambient probes, directional lights, point lights and spots from COLLADA visual scenes.
- c0151ad: Add collectColliderShapes to fourJS/diagnostics for 2D and 3D collider wireframes with body-relative offsets, sensor colors and visibility filters.
- 7468b9f: Create uniform HDR cube textures for image-based lighting with createColorEnvironment.
- 23d11f0: Read composite 3D CurvePath sections in serialized tube and extrusion geometries.
- a9cad28: Connect the live color grading inspector to an existing render graph effect pass and restore its original rendering when bypassed or disconnected.
- 39dfbac: Enable or disable individual pan, orbit and zoom operations in MapControls and independently disable drag rotation in ArcballControls.
- e4ac7d4: Run CSS overlay object callbacks before visible element placement and after mounting for labels, panels and camera-facing sprites.
- 5c5f11b: Support cursor-centered wheel, mouse-drag, and pinch zoom for MapControls and OrbitControls with perspective and orthographic cameras. Keep continuous flight steering during pointer cancellation and preserve drag translation under scaled camera parents. Add transform handle visibility controls and hover and drag events. Support remapped Arcball mouse controls, multitouch transforms and transferable camera views. Match trackball pan, pinch and roll as a third or fourth pointer joins and leaves.
- a69316f: Add runtime custom raycast callbacks to CPU picking and preserve the strategy in scene documents.
- f625901: Add a compact calibration environment with three colored HDR panels for native cube capture and prefiltered image-based lighting.
- 96b3b1c: Decode platform-supported audio through the asset manager and schedule buffer stops on the Web Audio clock.
- eb88321: Generate detailed seeded skyscraper facades with native material zones, masonry, rooms and storefronts.
- 225d9ff: Support dielectric specular tint, strength and maps in glTF import, GLB export and both native GPU renderers.
- 51c6f52: Add diffuse spherical harmonics light probes to scenes. Both GPU backends evaluate the probe against world-space surface normals, and scene documents preserve the coefficients and intensity.
- 44f78c6: Render anisotropic GGX highlights and import and export glTF KHR_materials_anisotropy factors, direction maps and rotations.
- c61f32f: Show a directional light's emitter and target line as its target moves.
- 5bcaaba: Support red-channel vertex displacement in radial distance materials and their Three JSON import, with live scale and bias.
- a2757bb: Project fixed-size HTML labels, transformed HTML panels and camera-facing DOM sprites with native scene cameras.
- b72b66c: Draw and container Object JSON round-trip comparisons against r187
  `ObjectLoader` in both directions, in
  `packages/fourjs/tests/three-object-draw-json.test.mjs`. With them the r187
  `ObjectLoader` type matrix is closed: every type in `parseObject`'s switch now
  has a two-way field comparison.

  `writeThreeObject` gains native export for four containers and draw types it
  previously threw on:

  - `CameraFacingSprite` (and any `Sprite`) exports as `Sprite` with its `center`
    anchor, `layers`, `renderOrder`, shadow flags and transform, plus a
    `SpriteMaterial` record carrying `rotation`, `sizeAttenuation`, tint and
    opacity. A sprite material whose map did not come from an imported record is
    still refused, so the writer never invents a texture.
  - `PointCloud` exports as r187's `Points` with a `PointsMaterial` record
    carrying `size`, `sizeAttenuation`, colour, vertex colors and opacity.
  - Line draws export the authored geometry they were expanded from, so
    `Line`/`LineLoop`/`LineSegments` sharing one geometry stay one
    `BufferGeometry` object after reload in r187. A partial strip section, whose
    view already holds expanded pairs, exports as `LineSegments` so a reload does
    not expand it twice. A dashed line keeps the authored `LineDashedMaterial`
    record (dash, gap, scale) on its `Line` object, so r187 rebuilds the dashes
    itself instead of drawing baked pairs.
  - Per-draw morph pose (`morphTargetInfluences`/`morphTargetDictionary`) is
    written for lines and point clouds, not only surfaces, and the reader now
    attaches the `MorphWeights` component to those draws.

  Imported rigs keep the authored Three skeleton UUID through a re-export instead
  of minting `skeleton-<mesh id>`, so a reloaded scene reproduces its own
  `skeletons` table.

- 1a61a6b: Edit live text and sRGB colors in the parameter inspector, scrub numeric values with a vertical drag, and rename or hide individual controls. Inspect, filter and copy diagnostic messages in a bounded console.
- f9008d0: Edit and reorder color grading stages in the diagnostics inspector. Floating-point LUT effects can now replace their samples while retaining the same graph and texture.
- 766a6d1: Select and edit registered native shader graphs in the diagnostics inspector. Apply validated node and connection changes to a running material or effect, persist named edits, and restore the original graph.
- 13a86a2: Expand a packed instance-matrix buffer into independently editable mesh children sharing base geometry and materials.
- a9cad28: Save an inspector color grade as a CUBE file or a PNG strip from the editor or its export methods.
- 0e47b29: Decode FBX animation stacks and play model transforms and blend-shape weights through the native animation mixer.
- fd0a744: Load FBX sparse blend shapes and update progressive morph channels on native meshes, including material-split draws.
- Render FBX per-face material assignments using ordered draw ranges and source vertex colors.
- bf180a1: Decode FBX normals, UV sets, vertex colors and per-triangle material slots with independent polygon-corner indexing.
- 0d43355: Decode FBX Lambert and Phong material parameters and bind shared native materials to models.
- c0ccd15: Read FBX scene model channels and object connections and instantiate hierarchies with pivoted local, inherited and geometry-only transforms.
- 9b67904: Load FBX skin clusters and bind poses and deform native meshes with independently editable bones.
- 1fb83a3: Read FBX external and embedded texture resources and bind native material texture slots and UV transforms.
- 4afa2e1: Support per-triangle flat shading on classic Lambert and Phong materials, including authored Three material JSON.
- 2a4f7ac: Add optional view-dependent furnished flats and shops to seeded skyscrapers on WebGL2 and WebGPU.
- af34c3f: Export the submitted geometry draw range and multi-material groups as glTF primitives, keeping their authored slots, ordering, overlaps and shared vertex streams.
- d882f75: Embed PNG images, sampler settings and transformed material texture bindings in scene GLBs. Preserve image addressing and minification settings when reloading textured scenes.
- 7094a74: Export skinned meshes, shared skeletons and inverse bind matrices to GLB.
- 173194e: Export native translation, rotation, scale and morph-weight clips, including explicit cubic derivatives, to GLB.
- ee2b67b: Export native transform pivots to glTF and GLB, including animated translations, rotations, scales, and mesh morph weights.
- cb5f8b3: Export 2D compressed textures through an application-provided RGBA8 converter in the asynchronous glTF and GLB writers.
- 2e138e1: Preserve application-defined glTF vertex attributes through loading, native geometry and grouped GLB exports, including sparse and normalized integer streams.
- 88d2f6b: Decode KHR_gaussian_splatting point primitives with full floating-point harmonics, then instantiate them as camera-dependent native Gaussian meshes.
- fb9c997: Export several named glTF scenes in one GLB or JSON file with shared materials, geometry and textures.
- cb18552: Expose glTF morph target names as indices into each node's live influence array.
- dae7faf: Preserve node extras when importing, editing and exporting glTF scenes.
- 2645d42: Preserve double-sided glTF materials on scene import and export, and honor material sides in triangle-ray and GPU ID picking, including reflected geometry.
- b09a4e9: Restore editable transform pivots from pivot containers authored by Three.js GLTFExporter.
- 60ef75d: Preserve glTF scene extras and optional extension objects during scene collection export, and select or omit the default scene.
- bbdc011: Export optional glTF mesh and texture extensions once per emitted resource.
- 225d9ff: Import, render and export KHR_materials_unlit with UV selection, vertex RGBA, embedded textures and glTF alpha modes.
- b275866: Dispatch compute work from GPU-written argument buffers and validate device ownership and byte ranges before submission.
- d126173: Navigate perspective and orthographic maps using ground-anchored mouse drags, orbit, wheel zoom and two-finger dolly rotation.
- 35efdbb: Render a ground-projected equirectangular panorama as a native mesh using the photo's capture height.
- aa86b77: Add inherited group draw ordering to scene traversal, material sections and static batching. The optimizer keeps groups independently editable by default and can combine rigid groups at the same priority with `toBatchedMesh({ groupOrder: "static" })`. Preserve authored and inherited group orders through Three.js ObjectLoader JSON, native scene files and scene copies.
- 1e6abed: Display the sky and ground colors of a moving hemisphere light with a two-tone wireframe.
- 629c370: Render DOM controls on native textured planes with observed content updates and texture-coordinate event forwarding.
- a86cb3a: Apply full-resolution IES angular photometry to spotlights on WebGL2 and WebGPU, including asymmetric emission, emitter roll, distance attenuation and cast shadows.
- 9ad26b7: Load application-defined geometry types in Three.js Object JSON using per-import readers with access to serialized shape definitions.
- a9cad28: Import a CUBE file as a mixable color-grading stage. Imported stages support custom input domains, reordering, bypass and reset.
- c13110c: Import Three MeshBasicMaterial, MeshStandardMaterial and MeshPhysicalMaterial JSON as native surface materials.
- 9ad26b7: Preserve independent signed tangent-space X and Y scales on standard and physical material normal maps, including clearcoat, across Three material import and both GPU renderers. glTF normal textures require equal axis magnitudes.
- 7a843da: Support adjustable shadow intensity per directional, point and spot light, including imported Three scenes and native scene documents.
- 987525a: Allow lights to freeze their shadow maps and request one refresh while other lights continue updating their own atlas tiles.
- 766a6d1: Reconnect named shader inputs, array operands, vector components and texture gradients from the graph inspector.
- 766a6d1: Preview live screen shader outputs and compare them with the scene using an adjustable split or a fullscreen viewport overlay.
- 766a6d1: Edit live scalar, vector and matrix shader uniforms from the inspector.
- 2729700: Register named material expressions in the texture inspector and transform their previews independently of the source material.
- 766a6d1: Select WebGL2 for the next application initialization using the inspector.
- 766a6d1: Inspect resource memory, frame rate and nested CPU/GPU timings. Expose the portion of texture memory used by render target attachments.
- 766a6d1: View shader graph connections by dependency depth, select nodes directly in the diagram and pan across larger graphs.
- 0f344aa: Select and preview individual layers of 2D array textures in TextureInspector. Normalized single-channel textures display in grayscale.
- aa86b77: Browse all six world-axis faces of a cube texture in the WebGL2 and WebGPU texture inspector.
- a9cad28: Select and reset the six built-in color-grading looks in the native inspector.
- a9cad28: Save and restore editable grading projects with their curves, imported tables, LUT resolution and renderer output controls. Resizing a floating-point LUT retains its bound effect and texture.
- a9cad28: Add interactive RGB balance wheels to the lift, gamma, gain and offset stages of the color grading inspector.
- 75f84c4: Preview signed and unsigned 2D integer textures in TextureInspector. RGBA sources display their RGB channels and single-channel unsigned sources display in grayscale.
- a9cad28: Open legacy flat color grading presets, including their editable curves, color wheels and renderer settings.
- 5eed0d4: Add a collapsible live parameter editor to fourJS/diagnostics, with number fields, sliders, checkboxes, choices and actions.
- 2df6a97: Report inspector program variant counts and general buffer and texture byte
  totals from an application description. `summarizeBackendMemory` and
  `countProgramVariants` total the resources a caller says it uploaded, and
  `MemoryInspector` accepts an optional third argument that supplies them, adding
  three backend rows and `sample().backend`. Multisample targets include their
  resolve image. Driver residency and physical GPU totals remain out of scope.
- a9cad28: Add interactive master and per-channel RGB curves to the color grading inspector.
- 1741bb1: Browse named two-dimensional textures and live render-target attachments in fourJS/diagnostics.
- 3d4f60d: Preview individual slices of live 3D color textures in the texture inspector on WebGL2 and WebGPU.
- ad4de4e: Connect interactive mesh groups directly to tracked WebXR controllers, with per-frame ray motion, primary actions and automatic disconnection.
- 2c0e91c: Add world-ray and pointer-driven sculpt sessions with nine tools and adaptive geometry detail.
- 822b685: Render thin-film iridescence with independent strength and thickness maps, and round-trip KHR_materials_iridescence in glTF scenes.
- 5a28e4b: Set `space: "billboard"` on Text to face each viewport camera. The serialized label keeps this setting, and ray picking uses the same per-view matrix.
- f652633: Select LDraw conditional edges automatically for each viewport camera during ordinary scene rendering.
- 325539b: Load LDraw models and multipart documents with native shaded faces, ordinary edges, camera-dependent conditional edges, and part transforms.
- e048303: Light Object JSON round-trip comparisons against r187 `ObjectLoader` for all
  seven light types (`AmbientLight`, `DirectionalLight`, `PointLight`,
  `SpotLight`, `HemisphereLight`, `RectAreaLight`, `LightProbe`) in both
  directions, including colour, intensity, distance and decay, spot angle and
  penumbra, rect width and height, the hemisphere ground colour, directional and
  spot target binding, all 27 probe coefficients and the 16 local matrix elements.

  The Object JSON light reader now starts an unpositioned `DirectionalLight`,
  `SpotLight` or `HemisphereLight` at `Object3D.DEFAULT_UP` like r187's
  constructors, so a record without a transform lights downward instead of along
  −Z. The writer refuses non-finite light scalars, probe coefficients and colour
  channels rather than exporting JSON `null`, and scenes with a non-finite
  ambient term fail the export for the same reason.

- bb4b754: Add transformed spherical harmonic probe grids, trilinear irradiance queries and a helper that displays the directional lighting at each probe.
- b0a7ba0: Display point-light ranges, spot cones, directional axes and area-light rectangles with native debug line geometry.
- 455fafa: Resolve LightWave 3 material nodes and named image clips, preserve their UV maps and wrapping, and instantiate textured native materials from caller-decoded images.
- 17f9010: Limit embedded texture dimensions during native glTF and GLB export.
- ee1fb62: Route sources through listener and emitter filter chains, create scene-bound directional panners, and schedule detuned buffer playback.
- 1d32718: Support smooth live playback-rate changes with a tracked playhead and the r187 time constant.
- fafa41a: Track a mutable world box or the bounds of an editable scene subtree with a wireframe guide.
- c469afd: Inspect live 2D, cube, array and volume textures in a scene with TextureHelper. Surface node materials can sample cube directions, array layers and volume coordinates on both GPU backends.
- 8dd05c5: Project live HTML texture elements onto mesh bounds and deliver texture-coordinate pointer and XR hits on interactive mesh groups.
- 93dce45: Import LightWave LWO2 and LWO3 polygon meshes into native scenes with layer parenting and transform pivots.
- 2cf6a1c: Load MagicaVoxel VOX models and named scenes as native palette-colored meshes, with shared models, scene transforms and frame selection.
- 9e1957f: Enable opt-in MapControls keyboard navigation. Arrow keys pan and modified arrows rotate, with independently adjustable keyboard speeds.
- ed0e35e: Save a MapControls view and reset its target, camera position and zoom to either the saved or initial view.
- a694014: Support independently transformed alpha maps, alpha tests and stochastic alpha hash on native and Three JSON matcap materials.
- 612e5af: Support the default view-relative matcap gradient, texture transforms and authored Three matcap material JSON.
- 200084e: Support flat-shaded Standard and Physical surfaces, including live toggles and import from Three material JSON.
- c983f3a: Create a group of separately editable meshes from material draw groups, or layer multiple materials over a shared geometry.
- 1c706a9: Add retroreflective base lighting to physical materials under direct lights and environment maps, including Three physical material JSON import.
- 225d9ff: Render a Charlie sheen layer on WebGL and WebGPU and round-trip Khronos glTF sheen factors and independently transformed maps.
- 8a0488a: Support live per-material visibility, including shared materials, individual mesh groups and Three material JSON.
- eab9b0f: Read render time and frame numbers in unlit MaterialX graphs, derive tangent-space normals from scalar heights and UVs, and decode sRGB image inputs in linear Rec. 709 documents.
- 385daef: Add live RGB and HSV shader expressions and support MaterialX color3 conversion nodes with constant and sampled inputs.
- 0bfc4ea: Build MaterialX directional and four-corner ramps, filtered splits and UV placement in native graphs and unlit MaterialX documents.
- b969560: Resolve image and texture-coordinate nodes in MaterialX graphs and bind native physical material textures.
- eab9b0f: Support signed power, angle, contrast, smooth thresholds and conditional selection in MaterialX shader graphs and imported numeric nodes. Named and numbered channels can be selected directly in authored graphs.
- a622aab: Map MaterialX OpenPBR and glTF PBR surface definitions onto native physical materials.
- 24f0502: Import a packed MaterialX roughness and metalness image into a lit standard material. Both channels retain their scalar multipliers and authored UV set.
- cb5f8b3: Preserve image-driven MaterialX expressions in loaded assets and render unlit surfaces that combine 2D image samples from separate UV sets.
- 226ab35: Import constant-valued MaterialX standard surfaces and instantiate native physical materials.
- 1e5b8c2: Render MaterialX unlit surface emission, transmission and opacity using premultiplied compositing.
- 0bfc4ea: Rotate authored MaterialX vectors in degrees, evaluate signed floor modulo and color inversion, and honor omitted operands in subtraction, modulo and power.
- 40f3e57: Animate MD2 bodies and weapons with native skin selection, synchronized clips, directional movement and blended character actions.
- e7de744: Flatten LDraw part hierarchies into material batches while preserving mirrored faces and camera-dependent conditional lines.
- c8f265a: Unwrap static and posed triangle meshes into a shared lightmap or normal-map UV atlas with texel gutters, seam-aware remapping and conformal parameterization.
- a7b3d99: Build shared-vertex meshlet LODs with displacement bounds and submit visible clusters to native indexed renderers.
- 9c1013e: Build GPU depth pyramids from opaque render targets and reject covered meshlets during indirect command generation.
- 556fa36: Play named morph clips or multiple weighted frame ranges on live mesh morph weights, including reverse playback and mirrored loops.
- 436e739: Encode three-channel (MSDF) glyph distance atlases and sample them through a median-of-three combine, which keeps right-angle corners a mean of the channels would round off, on WebGL 2 and WebGPU.
- 7ba5879: Support byte-range color, ignored zero colors and inverted transparency when importing Wavefront material libraries and OBJ scenes.
- 7ce5cb9: Add animated reflective water and flowing, refractive water surfaces with native scene captures on WebGL2 and WebGPU.
- a378086: Add an updateable, scene-parented arrow guide with a shared unlit material, line shaft and solid cone head.
- dc967b7: Render animated COLLADA skin controllers with independent skeleton and morph poses and transformed authored normals.
- e8accc7: Draw indexed and non-indexed geometry intervals with public material groups and per-mesh material arrays.
- 2d69e8d: Visualize animated joint positions and hierarchy changes with a native skeleton guide.
- 2b4c00c: Instantiate printable 3MF builds as native meshes with shared geometry, composed transforms, material groups, vertex colors and embedded texture resolution.
- 42b4657: Support native R8 and RG8 normalized byte textures, partial uploads, mips and slice operations. Atlas pages, CPU alpha picking, cube light probes and material image export preserve sampler channel defaults.
- cbca454: Declare external MTL library paths in Wavefront OBJ exports for geometry and scene subtrees.
- 2995fad: Instantiate OBJ triangle, line and point ranges with named Wavefront materials and texture bindings.
- 699866a: Export native mesh, line and point subtrees to Wavefront OBJ and posed triangle surfaces to STL in world coordinates.
- f494ffb: Reconstruct Three.js BatchedMesh scene records with sparse handles, full-precision transforms, per-instance RGBA, visible draw ranges and per-camera frustum selection.
- 076f02d: Import Three.js shape and extrusion geometry from serialized contours, holes and 3D paths. Expose native extrusion layers for shared bevel sampling.
- 94070ba: Import tubes generated from serialized 3D line, Bézier and Catmull–Rom paths in Three.js Object JSON.
- 9c02c96: The offline GLSL transpiler (`tools/transpile-glsl.mjs`) lowers helper `out` and
  `inout` parameters into writes in the caller's scope: an `out` parameter starts
  at zero of its declared type, an `inout` parameter starts at the caller's
  current value, `void` helpers carry their results through output parameters,
  and early returns keep the values written before them per lane. Declarations
  without an initializer read as zero until written. The comparison fixture draws
  the r187 GLSL transpiler output for the same snippet and pins its documented
  upstream divergence (by-value TSL Fn parameters; WGSL pointer signatures
  without pointer call sites).
- 9d390e6: Convert OpenType font bytes into native typefaces for text geometry, including reversed outlines.
- 225d9ff: Render dielectric absorption with green-channel thickness maps and preserve KHR_materials_volume through glTF import and GLB export.
- af0cd6b: Add frame-rate-independent idle rotation and cursor-relative target radius limits to orbit and map controls.
- 1d66d8c: Apply optional per-update damping to orbit rotation and panning on OrbitControls and MapControls.
- cd00614: Configure mouse and touch actions on MapControls, and use OrbitControls for orbit-style button and touch defaults.
- b3843b1: Reconstruct sixteen parameterized primitive geometry types from Three.js Object JSON scenes with native material groups and UVs.
- 39a8fe0: Render animation path keyframe markers with configurable fixed pixel size.
- 225d9ff: Render screen-space physical transmission on WebGL and WebGPU and exchange its factors and textures through glTF.
- 766a6d1: Select an editable shader graph by clicking a mesh or sprite in the running scene. The inspector owns the pointer listeners and selection bounds.
- 5ca39d7: Support scaled planar reflection and refraction textures, sampleable capture depth and multisampled color captures.
- 017db62: Animate projected planar refraction with a repeating DuDv texture and absolute time.
- 84a0a83: Add a mutable plane guide with an outlined square and translucent face.
- e883a6c: Write named PLY vertex properties and select which standard fields to export.
- d241879: Display a point emitter with a fixed-radius wireframe that follows its world transform and color.
- 1980f1f: Add camera mouse-look, polar limits, ground movement and raw browser pointer-lock input.
- 84492cc: Add position-driven sunlight with two blended shadow cascades and preserve the aiming mode in native scene documents.
- 9eb383f: Visualize a positional audio emitter's inner cone and outer transition from live Web Audio panner settings.
- 9adcc6a: Add seeded native tree branch geometry and physical bark materials with baked object-space grain.
- 3f6e4d3: Project RGB spotlight images with nearest or bilinear sampling, sRGB decoding and per-light optics on both native GPU backends. Round-trip image references in native and Three scene documents.
- 27cca8a: Support Quick Look UV transform compensation during USDZ export.
- bd578b4: Use BundleGroup to reuse eligible WebGPU unlit draws with live transforms and colors. Preserve the group across scene copies and document round trips. Choose explicit depth predicates in nearest planar and cube shadow graphs.
- 77ab6a8: Route development diagnostics through an optional handler and create a block canvas in a supplied document. Preserve empty hosted URL path segments, small arc sweeps and light shadow filter settings on copies and scene round trips.
- a3ff52e: Import clamped byte geometry attributes, round-trip signed and unsigned RGBA integer textures and full-precision 2D float textures in Three.js JSON, and export PLY colors with optional alpha, 16-bit integers or double precision.
- 7ea7f88: Preserve untextured physical layers, blend state and vertex usage hints in Three Object JSON. Import signed and unsigned integer byte textures and premultiplied blending on basic materials. Support explicit WebGL2 allocation hints, flat and centroid graph interpolation, and correct WebGPU render pass end timestamps.
- a85b9b6: Import custom blending, packed RGBA texels and constant inputs on six more r187 node materials. Merge typed uniform snapshots, decode RG and GA normal maps, and read or write WebGPU storage texture arrays at each mip level.
- 5239f49: Add a world-space radial distance material with independent reference, near/far interval and alpha textures, including Three MeshDistanceMaterial JSON import.
- 14fb2da: Render one-sided rectangular area lights on Lambertian and physically based materials, with world-space transforms and scene serialization.
- 99938b6: Render rectangular spotlight footprints with lens aspect and penumbra and preserve their settings in native scene documents.
- c3117ef: Reduce visible scene geometry over world-space vertex positions in its current skin and morph pose.
- aa86b77: Inspect retained geometry, sampled texture and render-target counts for one WebGL2 or WebGPU renderer. MemoryInspector displays allocated target color bytes, including multisampling and the resolve image. Preparing a disposed texture now releases its stale upload on either backend.
- abe5e6d: Resolve a sphere against multiple static scene triangles with a world-space correction, contact tolerance, and iteration limit.
- 1c37be9: Load Rhino 3DM triangle meshes, point clouds, individual points, and stored Brep and extrusion meshes into native layer hierarchies.
- 0fab5aa: Decode Rhino text dots and instantiate camera-facing labels with authored fonts, display colors and block placements.
- d06a557: Add native EON diffuse reflection with independently transformed roughness textures on both GPU renderers and glTF import and export through KHR_materials_diffuse_roughness.
- 19a75fc: Render dielectric clearcoat with direct and environment lighting. Preserve scalar clearcoat strength and roughness when importing and exporting glTF materials.
- 97745c7: Pick a surface as an arcball camera pivot, orbit across the virtual sphere, zoom with the wheel and adjust a perspective lens while preserving the framing at the pivot.
- 5e636bc: Select native mesh subtrees and identify individual sparse batch and imported instance handles inside a drag rectangle.
- 2edbb85: Expose word spacing and vertical alignment on Text and Label. Preserve these controls, wrapping widths, sprite frames and UV transforms across scene reloads.
- 88fe4cd: Bake transformed mesh surfaces and emissive radiance into voxel cone tracing fields.
- 32d1d97: Add object, render, frame and manually refreshed uniform groups to node material draws. Application steps and standalone multi-pass frames now provide a shared frame boundary for scheduled uniforms.
- 7f04afd: Support a second UV stream and independent texture-coordinate selection for all five standard material maps, including GLB import/export and masked picking and shadows.
- 0caebd6: Encode prepared signed-distance glyph fields and render smooth text edges with scale-aware coverage and source-over compositing on WebGL 2 and WebGPU.
- 617247b: Load six image URLs into a native sRGB cube or six Radiance URLs into a linear RGBA16F cube. Preserve asset-manager ownership, per-face decoding bounds and the authored cube orientation.
- 87135fe: Set independent child and parent colors on skeleton guide links.
- bda2ca1: Light furnished glazing with the active scene's cube environment, and sample baked masonry soot and pane dust in world space as towers move.
- b76bad7: Schedule listener and positional emitter pose ramps on the Web Audio clock.
- 44706cd: Add a live wireframe spotlight helper that follows the emitter's world-space cone and color.
- f277544: Render sprite alpha cutoffs and object-space hashed transparency on both GPU backends and restore these settings from Three.js SpriteMaterial JSON.
- 10862b8: Add SpriteAtlas for named texture regions and createSpriteClip for step playback through AnimationMixer.
- 4f6b63b: Render planar ground reflections with a depth-based height cutoff, distance attenuation and view-dependent Fresnel opacity.
- b03d7e9: Export a native mesh hierarchy to a standalone glTF JSON file with embedded binary data.
- b4a19ed: Translate, scale and rotate each standard-material texture slot independently. glTF imports preserve KHR_texture_transform on the first UV set, including shared textures.
- d47a08b: Build a world-space scene triangle index for ray, sphere and capsule contacts and bounded penetration resolution.
- 8759866: Enumerate candidate triangle faces for custom ray, sphere, box and capsule collision tests, including transformed world-space scene snapshots.
- 24861ec: Expose local hierarchy bounds on static triangle collision indices and visualize each node with a native line mesh.
- 87d20a0: Export static mesh hierarchies with transforms and uniform materials to aligned USDZ packages.
- 4135c56: Add an HDR studio room scene for image-based lighting capture.
- 422d8f7: Preserve submitted draw ranges, overlapping material groups and missing slots when exporting native scenes to OBJ, PLY and STL. OBJ writes group material names and PLY reads and writes per-face material indices.
- ff773de: Bake SVG linear and radial gradient fills into native textures with document-space UV matrices.
- 36de2a3: Preserve imported SVG opacity channels and create solid fill and stroke materials.
- e8cc685: Import static 3D Studio meshes, material groups, smoothing masks and texture references.
- 5833903: Import the renderable Text class and TextOptions directly from `fourJS/text/node`. This entry point lets bundlers load the font and scene-node dependencies directly.
- 6c4cc2e: Import Three.js animation clip JSON and AnimationLoader documents into native animation playback.
- a561bed: Export native perspective and orthographic cameras and their camera/group descendants to Three.js ObjectLoader JSON.
- 55350ca: Import Three.js Lambert and Phong materials with native shader graphs.
- 8793b4e: Import Three.js point clouds and independent, connected, closed and dashed line draws from Object JSON, including shared geometry and material groups.
- 5db9356: Export Three ObjectLoader LOD levels, per-view selections, distance thresholds and hysteresis. Frozen LOD indices include the authored initial level before a camera update.
- 8494c46: Import indexed 3MF metallic display properties and apply their authored metalness and roughness to printable build materials.
- 8b2298d: Import supported Three.js shader node and MeshBasicNodeMaterial JSON into native graphs, including shared uniforms and scene-level node UUIDs.
- 9d44b6e: Read perspective and orthographic cameras and scene lights from Three Object JSON, including live directional and spot target tracking.
- e221791: Instantiate Three.js Object JSON mesh scenes with shared resources, native material groups, hierarchy transforms and animation bindings.
- 8106ae7: Import Three.js ObjectLoader bone hierarchies, skinned meshes, skeleton binding and instance transforms and colors.
- 0efdaec: Resolve embedded Three.js texture and image tables on imported scene materials and manage their lifetime with the scene asset.
- 3d4f60d: Preserve node animation attachments, shared clips and named scene fog when exporting Three Object JSON. Native scenes can supply clips per node.
- 006d454: Import textured Three Object JSON scene backgrounds and environment lighting, including cube and panorama sources, screen UV transforms, and independently oriented cube lighting on WebGL and WebGPU.
- a7b3e13: Export static mesh scenes and shared geometry and material resources as Three.js ObjectLoader JSON.
- 811026d: Preserve punctual decay exponents and focused spotlight shadow projections in Three ObjectLoader exports.
- d6b2659: Export native lighting, target frames and shadow cameras to Three.js ObjectLoader scenes.
- 3d4f60d: Round-trip per-mesh morph target names and aliases, normalized color poses, and mixed position and color animation in Three Object JSON. Preserve geometry pose names and resolve them when a mesh omits its target dictionary. Bind native named morph weights directly in scene animation targets.
- fbb178c: Write shared skeleton resources and attached or detached skin bind frames to Three ObjectLoader scenes.
- 51b3826: Import sampled 2D Three shader TextureNodes with shared UUID storage, primary and secondary UVs, affine transforms, and explicit level, bias or gradient selection.
- f3ed3c1: Import Three.js Sprite and SpriteMaterial JSON as native camera-facing sprites, including texture transforms, tint, authored centers, screen rotation and distance attenuation.
- b9280e1: Import shared Three TextureSource and Texture JSON tables, including inline typed texels, host-decoded images, sampler state and centered UV transforms.
- 591c8d2: Add worker-based creased normal generation for native tile models.
- 68128be: Add projected, tinted reflection and refraction surfaces with clipped scene captures, per-view exclusions and optional caller-owned render targets.
- 70543f4: Add TrackballControls for mouse orbit, zoom and pan with keyboard mode overrides, wheel input, camera roll and damped movement.
- 3656b80: Add one-finger trackball rotation, two-finger pinch/pan and optional twist-to-roll gestures with damped release.
- 8f8567d: Provide a visible, triangle-pickable scene gizmo for native transform controls.
- ee54aea: Instantiate USD cubes, spheres, cylinders, cones and capsules using native geometry builders.
- 4ce3222: Play sparse or dense USD in-between blend shapes with piecewise interpolation, extrapolation and corrective normal offsets using native morph targets.
- 0d2cce6: Import USD Points and linear BasisCurves as native point and line geometry, including periodic curves and indexed vertex colors.
- bbb03b8: Preserve face-level USD material bindings, holes and binding strength when importing meshes.
- ae8e6ed: Instantiate static USD polygon meshes with authored transforms, indexed primvars and Preview Surface factors.
- aef4eb0: Import OpenPBR physical material inputs and connected Arnold and MaterialX image graphs.
- 5f4116d: Import USD camera projections and directional, point and spot emitters.
- 8327db8: Resolve Preview Surface textures and independently indexed channels in USDA and USDZ materials.
- 8e00a03: Import USD rectangular area emitters and approximate disk emitters with equal-area rectangles.
- 8edf78a: Load, compose and instantiate USDA, USDC and USDZ through a single native scene asset loader.
- 6ec6ce7: Import native USD skeletons, skin bindings and skeletal animation on the stage clock.
- e96118a: Play authored USD transform and visibility time samples on their native stage clock.
- b3969ed: Import and export USD blend shapes with animated weights, position and normal offsets, sparse point indexing, and combined skeletal deformation. USDZ material draws preserve their target point order.
- 32d1d97: Export live 2D block-compressed material maps to USDZ using an application-provided RGBA8 converter with `exportMeshSceneUsdzAsync`.
- e49b621: Package texture images in USDZ exports and bind material maps to USD Preview Surface inputs. Export both UV sets, per-map transforms, wrap modes, normal orientation, alpha cutoffs, and shared texture resources.
- d4caf24: Export native skeletal meshes, joint bind poses and sampled skeletal animation to USDZ, preserving per-material geometry draws and their vertex influences.
- 944abd1: Preserve camera lenses, vertex colors and animated transforms, and author Quick Look anchoring metadata in USDZ scene packages.
- 3a3ed66: Export point clouds and line segments as USD Points and linear BasisCurves, preserving draw order and vertex attributes.
- fa89287: Display world-space vertex normals and tangents as editable line guides.
- bf9005b: Visualize world-space vertex normals and tangents through the native debug line buffer.
- 06d339c: Preserve authored vertex tangent frames in native meshes, glTF import and export, geometry processing and both GPU backends.
- 840531c: Add a frame timer with scaled elapsed seconds and optional document visibility tracking.
- ee594e0: Resolve native metallic-roughness materials with alpha cutouts, UV transforms, mapped surface normals, occlusion, emissive, specular, clearcoat and sheen through WebGPU primitive visibility.
- ca3eeda: Cache diffuse indirect voxel radiance and expose stratified world-space cone gathering.
- 2c354b4: Bake directional, point and spot lighting into scene voxel fields with cone-traced visibility.
- 3cf4c99: Bake directional radiance mip levels and use them when gathering cached diffuse bounces.
- 45d6799: Capture renderer shadow maps and sample them while injecting directional, point and spot lights into scene voxel fields.
- 08929b0: Fill closed opaque voxel interiors for cone occlusion and preserve surface-only emission.
- 92c9baa: Load VRML97 PixelTexture images from packed SFImage texels and share their native textures across reused appearances.
- e65df0a: Load VRML97 point sets, elevation grids, boxes, spheres, cones and cylinders, including independent side and cap controls.
- 8950cf8: Load VRML97 groups, transforms, shared shapes, indexed face and line sets, and material appearances as native scenes.
- 3a1af69: Cull and select static meshlets in WebGPU compute and submit packed indirect draw commands.
- 55dfb53: Support reversed camera depth on WebGPU, including GPU picking, meshlet visibility, depth-aware effects and floating-point attachments.
- 29383ef: Bind 2D and 3D WebGPU storage textures in compute passes, read image slices, and sample GPU-written texels directly from node materials.
- 79c0398: Render static meshes and GPU-selected meshlets into an integer visibility buffer, then reconstruct and shade visible primitives with native unlit, Lambert, or programmable materials.
- 41509bf: Create WebXR anchors from environmental hits or rigid poses and retain stable scene nodes as tracking changes.
- 5b73289: Author quad, cylinder, equirectangular and cube WebXR composition layers with per-eye texture callbacks and scene fallbacks.
- fcc88fc: Sample per-eye WebXR CPU depth in meters and access borrowed WebGL depth textures during presentation frames.
- 71d5069: Request persistent and transient WebXR environmental hit tests and read their native reference-space transforms.
- 81bbc81: Expose articulated WebXR hand poses, per-joint radii and pinch transitions through native scene groups.
- 6f7ed42: Track WebXR target rays and grips with native scene groups, relay selection and squeeze events and pick scene objects from tracked controllers.
- e459c71: Present HTML video through native WebXR quad, cylinder and equirectangular media layers with stereo packing and eye inversion.
- a2639d2: Add opt-in WebGL2 multiview drawing for compatible unlit WebXR projection layers.

### Patch Changes

- 7802601: Bind affine UV matrices on standard-material texture slots. Material exporters report shear when a destination transform cannot represent it.
- 6c4353c: Use the r187 default arrow direction, head width and pentagonal head.
- 2c57dfe: Notify callers when a playing audio buffer finishes or reaches a scheduled stop.
- c27b066: Add ToonMaterial with banded direct lighting and optional red-channel light-response ramps on WebGL2 and WebGPU.
- 6a2c327: Sample authored time/value Bézier keyframe handles and preserve them through native clip editing. GLB export reports tracks with unrepresentable temporal handles.
- faf907d: Expose r187's BSDF family as graph helpers — `BRDF_GGX` with its isotropic and
  anisotropic branches, `BRDF_Lambert`, `BRDF_Sheen`, `D_GGX`,
  `D_GGX_Anisotropic`, `F_Schlick`, `Schlick_to_F0`, the two Smith visibility
  terms, `DFGLUT`, `getGeometryRoughness` and `getRoughness` — and ship r187's
  16×16 RG16F DFG table as `GGX_DFG_LUT_HALVES` / `ggxDfgLutBytes()`.
- f2180df: Speed up procedural city pavement and street furniture textures by reusing gradient directions across nearby samples.
- 8977dbc: Bind live camera transforms, projection, clipping planes and viewport state to surface shaders. Preserve each WebGPU graph's named uniform bindings when multiple graphs share compiled shader code.
- 62f76e1: Orient imported Lambert and Phong lighting on back and double-sided surfaces.
- 3ea1897: Distribute residual twist around closed extrusion paths and preserve closed Catmull–Rom frames in Three object imports.
- 385daef: Preserve labels drawn by another CSS2D renderer sharing the same overlay container during cleanup.
- e9f73e8: Preserve authored tangent frames when combining meshes and rotate tangent directions through transported curve frames during mesh deformation.
- bd5e2f1: Expose curveTubeGeometry to sweep native curve positions and tangents with r187 tube frames and UVs, and reuse it for Three Object geometry import.
- 5d9b1b0: Attenuate direct diffuse light by the fraction reflected at the dielectric interface, including tinted specular, intermediate metalness and retroreflection.
- e58eb4d: Sample directional shadow visibility in native surface node graphs. Sunlit water receives shadows on its scattering and diffuse lighting while preserving reflected light.
- 0ac1fc1: Keep live texture previews visible when viewed from the back.
- ef24b1b: Support per-object depth overrides in color and picking passes and preserve them in scene documents.
- bef7061: Reconstruct Three Object JSON with empty shape lists and preserve material ranges for empty profiles mixed with drawable geometry.
- 7b0dce9: Expose equal-span cardinal splines with analytic derivatives, custom uniform tension and repeated-waypoint handling. Reuse the native construction for imported tube and extrusion paths.
- fa16446: Compensate direct GGX base specular lighting for energy lost to multiple scattering, using roughness and the viewing angle.
- b21804c: Render imported glTF point and line colors independently of scene lighting, including textured and instanced draws.
- 3404113: Preserve authored morph target names in glTF/GLB scene export, including imported names and independent label sets on shared geometry.
- 1dc8753: Shade imported triangles with their geometric face normals when a glTF primitive omits NORMAL.
- 841f1d4: Preserve glTF scene extras and unknown optional extensions in parsed assets and live scene groups.
- 5f7edd7: Preserve shared roots in every glTF scene, including independent transforms, morph weights, and skeletons. Use getSceneAnimationTarget to animate a particular copy.
- aa86b77: Use independently authored roughness and metalness texture sources and UV transforms on standard and physical materials, including Three JSON and MaterialX imports.
- 4d1eb4f: Use each camera's projection range for picking and start parallel scene rays on the camera plane. Preserve gestures across siblings, expose the next hit on pointer leave and release uncaptured contacts on subtree or surface exit.
- 3b42c1d: Add vertical alignment and word spacing to text layout. Single-style Text and Label nodes now use layoutPlainText to avoid loading span validation in plain UI bundles.
- e78920c: Select a material's forward-depth comparison for color and GPU mesh picking. Coplanar fragments now pass the default less-or-equal test on both GPU backends.
- 41891f4: Apply slope-scaled and constant polygon depth offsets to filled surfaces and their GPU picking passes.
- aadc5bc: Document and verify image-driven MaterialX roughness and metalness on lit physical surfaces. `instantiateMaterialXSurface` already routes a green-channel roughness and blue-channel metalness graph into a physical surface's factor maps; the new comparison renders `gltf_pbr`, `standard_surface` and `open_pbr_surface` documents on WebGL 2 and WebGPU against r187's own MaterialX loader and against an independent closed-form direct-light calculation, at both source texels, for the sampled factors and for the shaded pixels. No public API changes.
- be2a517: Support signed reflected decomposition, Euler iteration and offset writes, quaternion JSON, dimension-preserving triangle interpolation, and camera projection/unprojection. The Three Object JSON reader reuses the signed decomposition.
- 4c1ad1b: Preserve authored punctual decay and spot shadow optics when cloning native scenes and round-tripping native scene documents.
- fb11afc: Render weighted native StandardMaterial meshes with the same CPU deformation used by physical glTF meshes, including morph targets, animated bounding volumes, and GPU picking.
- 46d29ca: Compare the Wavefront OBJ write-then-read round trip with the r187 add-on `OBJExporter` and `OBJLoader`. The new `packages/fourjs/tests/obj-roundtrip-r187.test.mjs` writes one rotated, non-uniformly scaled, translated triangle with `exportMeshSceneObj` and with r187 `OBJExporter.parse`, then reloads both texts with the native `createObjLoader()` and r187 `OBJLoader.parse`: the vertex count, all three world-space positions and the three transformed normals match on both sides and against an arithmetic oracle that uses no renderer or matrix class, and a re-instantiation through `instantiateObj` re-exports without moving a vertex. Seven r187 exporter/loader behaviours are recorded divergences rather than copied, each pinned to `three@0.187.0` `OBJExporter.js`/`OBJLoader.js` and asserted on both sides: `parseMesh` and `parseLine` ignore `geometry.drawRange`; mirrored meshes keep authored winding; `parsePoints` writes one polyline `p` record; unnamed mesh materials skip `usemtl`; there is no `mtllib` path; `parseLine` never writes `usemtl`; and line `vt`/`l` uv references are dropped on export while the loader attaches no `uv` to lines because only `addFace` sets `hasUVIndices`. No package behaviour changed.
- 856e506: Keep every browser fixture on one three.js module graph (#1486). `screen-coordinate-page.ts` imported `RenderOutputNode` and `ScreenNode` from `three/src/nodes/display/*.js` beside `three/tsl`; that specifier resolves to a second copy of three's node core, so at pixel ratio 2 `Node.build()` recursed until the stack overflowed and the r187 reference rendered black. Both classes are named exports of `three/tsl`, which is where the page now gets them, and the pixel-ratio-2 class row that #1428 had to skip runs on WebGL2 and WebGPU with unchanged tolerances. A new package test scans every file under `tests/browser/fixtures/` and fails a fixture that imports `three/src/` beside `three/tsl` or `three/webgpu`, with one named allowlist entry for the import-free `constants.js` module and a negative self-test that feeds the scanner a synthetic offending import. No package behaviour changed — harness only, ledger delta 0.
- 690d74f: Export the OpenType outline command union from the OpenType entry points. Consumers can inspect glyph commands without loading private parser declarations.
- bbce70e: Honour Three texture JSON sampler flags on import and GPU upload: only an explicit r187 `""` colour space sets `colorSpaceJson`, and both renderers apply `premultiplyAlpha` and `mipmapsAutoUpdate`.
- 6f0d953: Sweep polygon profiles and holes along arc-length curves using transported frames shared with motion and ObjectLoader.
- 0382f21: Round-trip native scene lighting, fog, background settings and material overrides through scene documents. Preserve authored Euler angles and order when copying cube background and environment rotations.
- aa86b77: Preserve authored up directions on imported Three.js shadow cameras. Directional and spot shadow projections now retain the camera's roll when the light target moves. Point shadows keep their fixed cube-face orientations.
- 9b68795: Support authored point and spot attenuation with configurable decay, smooth cutoff and spot penumbra, including lights imported from Three.js Object JSON.
- 3d4f60d: Node.lookAt uses each node's authored up direction. Node copies, native scene documents and Three Object JSON preserve it when aiming again after a reload.
- 5faa8e4: Preserve camera-axis scale for pointer-lock strafing and forward travel, and allow an authored up vector to define the movement plane.
- 8977dbc: Read live scene background intensity, blurriness and rotation in surface shaders. Preserve untextured background levels during scene import, cloning and serialization.
- 841489e: Author named linear and exponential fog, clone their parameters, and serialize them in Three scene JSON format.
- 445f41d: Preserve conic gradient fills, strokes and antialias fringe widths when saving and restoring shapes. Expose the resolved conic paint and the read-only fringe width on shapes.
- 397efa8: Query all scene intersections from a world or camera ray, with layer selection, distance limits, primitive details, current skinned and morphed poses, and stable instance and batch IDs.
- ba0ddad: Reflect shader literal and texture channel types, call shader functions by argument name, and compose input overrides across build scopes. The texture inspector recognizes single-channel block textures. Diagnostic checksums accept text and numeric sequences.
- 8977dbc: Read live light positions, targets and shadow projections in surface shaders for point, spot and directional lights.
- 8977dbc: Read a material’s refraction ratio, effective environment intensity and inverse environment rotation in surface shaders. Preserve scene environment strength when a lighting texture is absent.
- c5fefc7: Preserve authored tangent frames, signed green channels and mirrored UV orientation for base and clearcoat normal maps in both renderers and glTF exchange.
- 2df2a94: Support small and fractional positive resolutions when generating a grounded panorama.
- 4689a3c: Set focus and aspect on spotlight shadow cameras, including authored rectangular maps and changing light ranges.
- 8294baa: Include the disposable symbol declarations that Rapier needs when a TypeScript application targets ES2022 with strict library checks. Keep all existing umbrella import paths.
- 6eaeed7: Support clipped miter stroke joins and preserve the join style in native scene serialization.
- 4e3155b: Import and export glTF tangent morph targets and apply weighted tangent directions before skinning. Standard materials now render position, normal and tangent morphs consistently on WebGL and WebGPU.
- ddb2fb8: Import legacy PointCloud records and custom Object3D transform containers with standard hierarchy fields.
- 0a02437: Preserve directional shadow-camera zoom and image tiles when importing and exporting Three.js scenes.
- 8f72f66: Retain authored Euler axis order and rotations for subsequent component animation in Three Object JSON.
- aa86b77: Export the live scene background and environment into Three Object JSON, including shared cube textures, screen UV transforms, rotations, intensity and blur.
- 2fd50b3: Preserve triangle topology when instanced or skinned meshes share Object JSON geometry with points or lines.
- 4c80d84: Complete the r187 `Texture.toJSON` record in `writeThreeTexture`: `image` now carries the source UUID and a document call serialises the source into `meta.images` — a data-texture pixel table, or six oriented face records for a cube — once per shared source, with a UUID that stays with the source object across documents. `userData` is written from a binding option when non-empty and omitted when empty, as r187 does. Formats or layouts neither reader restores with the same texels (integer formats, float32, no CPU texels, authored cube mips) are refused and documented. Compared field by field against real r187 output, with one written document reloaded through r187 `ObjectLoader` and the fourJS reader showing matching decoded pixels.
- a07551d: Write r187 `Texture.toJSON`'s sampler and format fields from a native texture with `writeThreeTexture`: mapping, channel, repeat/offset/center/rotation, the `wrap` pair, format, the explicit `internalFormat: null`, type, normalized, colorSpace, both filters, anisotropy, flipY, generateMipmaps, mipmapsAutoUpdate, premultiplyAlpha and unpackAlignment, plus the UUID cache a document call shares. Compared field by field against r187. The image source UUID and userData are a later change. Scene backdrops and environments now emit the same record shape.
- 77b52f9: Pack independently sized USD roughness, metalness, color and alpha images while retaining native filtering and addressing.
- 8afe3c1: Bind native Lambert material colors, opacity and textures to the diffuse input of exported USDZ surfaces.
- f88af0d: Preserve geometry draw ranges and material-group bindings when exporting USDZ meshes, curves and points. Selected primitives carry their matching vertex attributes, point IDs and widths.
- 94c6f65: Record USDZ tangent blend-shape offsets as a documented non-goal (#1386). The
  pinned three@0.187.0 sources show r187 `examples/jsm/exporters/USDZExporter.js`
  writes no blend shapes at all (mesh properties are faceVertexCounts,
  faceVertexIndices, normals and points) and `examples/jsm/loaders/usd` defines
  no blend-shape tangent token, so no USD attribute is invented: native export
  keeps rejecting tangent offsets with its RangeError while position-only and
  normal-only targets still export. The decision is recorded in
  docs/R187-EXPORTERS.md and the docs/R187-PARITY-STATUS.md asset-interchange
  bullet, TODO.md drops the open "tangent morph streams remain unsupported"
  wording, and the blend-shape test file gains a source pin on the installed
  USDZExporter.js plus the two explicit export round-trips. glTF import and GLB
  export already handle morph TANGENT streams and are untouched. Docs and test
  coverage only — no package behaviour changed, ledger delta 0.
- 50d44d8: Load VRML97 Extrusion meshes with spine frames, section transforms, cap triangulation, UV seams and native material sidedness.
- b7251e2: Compare wide-line node-material overrides with r187 `Line2NodeMaterial`
  (#1403b). A new browser fixture draws a 4-pixel solid segment behind an
  orthographic camera on WebGL 2 and WebGPU and compares every texel against a
  renderer-free CPU oracle for the un-overridden baseline, `colorNode`,
  `colorNode` plus `opacityNode` / `Material.opacity`, graph alpha 0.5, and the
  plain `material.color` control that fails the colour row. Round endcaps match
  r187's half-disc discard. Solid `wideLineGeometry` now defaults to
  `cap: "round"` (a behaviour change); dashed and `pathUvs` strokes stay butt,
  matching r187's dashed endcap discard. Multisampled (`alphaToCoverage`) edges
  remain unverified (single-sample `rgba16float` target). Ledger delta 0.
- 2729700: Preserve authored transform pivots when exporting Three.js Object JSON so objects rotate and scale around the same point after reloading.
- Updated dependencies [9db10d9]
- Updated dependencies [9c289c0]
- Updated dependencies [955462b]
- Updated dependencies [17f99e0]
- Updated dependencies [3be954c]
- Updated dependencies [c476c96]
- Updated dependencies [4e3d290]
- Updated dependencies [aa1c1e2]
- Updated dependencies [bf6fec3]
- Updated dependencies [4264b77]
- Updated dependencies [50b017e]
- Updated dependencies [e4756c6]
- Updated dependencies [3528619]
- Updated dependencies [7802601]
- Updated dependencies [420afc2]
- Updated dependencies [418d665]
- Updated dependencies [093b217]
- Updated dependencies [2e805dd]
- Updated dependencies [2f31659]
- Updated dependencies [c257bcb]
- Updated dependencies [ea0c392]
- Updated dependencies [dab3949]
- Updated dependencies [aa86b77]
- Updated dependencies [87e6418]
- Updated dependencies [88b478f]
- Updated dependencies [d17c6de]
- Updated dependencies [8951895]
- Updated dependencies [49c4c10]
- Updated dependencies [406c811]
- Updated dependencies [98c0907]
- Updated dependencies [a6ff13b]
- Updated dependencies [7fae5cc]
- Updated dependencies [b38af71]
- Updated dependencies [2b52207]
- Updated dependencies [5c5f11b]
- Updated dependencies [48cc7aa]
- Updated dependencies [4cd9f30]
- Updated dependencies [f5ee5a3]
- Updated dependencies [be1cb1a]
- Updated dependencies [cd06bfb]
- Updated dependencies [c27b066]
- Updated dependencies [065e6f6]
- Updated dependencies [c4e7f92]
- Updated dependencies [6a2c327]
- Updated dependencies [f63676c]
- Updated dependencies [e05f4ea]
- Updated dependencies [632fdba]
- Updated dependencies [1f02aa4]
- Updated dependencies [d42836c]
- Updated dependencies [eb8352f]
- Updated dependencies [9b3d662]
- Updated dependencies [0db4c81]
- Updated dependencies [385daef]
- Updated dependencies [982aa48]
- Updated dependencies [faf907d]
- Updated dependencies [d628bfb]
- Updated dependencies [375c1f6]
- Updated dependencies [efa334e]
- Updated dependencies [2538455]
- Updated dependencies [f6f1f5e]
- Updated dependencies [57dca7f]
- Updated dependencies [53cd36a]
- Updated dependencies [61a22db]
- Updated dependencies [9ab8d2b]
- Updated dependencies [8977dbc]
- Updated dependencies [1e832da]
- Updated dependencies [6d5be59]
- Updated dependencies [0fe4910]
- Updated dependencies [9ac6c96]
- Updated dependencies [599e76b]
- Updated dependencies [f2b0540]
- Updated dependencies [c21cb06]
- Updated dependencies [951ab1f]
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
- Updated dependencies [3cd9714]
- Updated dependencies [d09c278]
- Updated dependencies [f65fdf3]
- Updated dependencies [78caaf7]
- Updated dependencies [3ea1897]
- Updated dependencies [f5e13c8]
- Updated dependencies [09cf246]
- Updated dependencies [074af67]
- Updated dependencies [0e54ae5]
- Updated dependencies [c097830]
- Updated dependencies [40a655f]
- Updated dependencies [a7b457e]
- Updated dependencies [7d1f85f]
- Updated dependencies [f6e4c59]
- Updated dependencies [bdff7eb]
- Updated dependencies [93fd453]
- Updated dependencies [7d228e3]
- Updated dependencies [6a08ac1]
- Updated dependencies [d4ca393]
- Updated dependencies [e9bffd0]
- Updated dependencies [413fe64]
- Updated dependencies [c933e53]
- Updated dependencies [b2ccc04]
- Updated dependencies [05280d1]
- Updated dependencies [c51a19c]
- Updated dependencies [91c578b]
- Updated dependencies [496bfd0]
- Updated dependencies [a9cad28]
- Updated dependencies [e80d7ec]
- Updated dependencies [4ca684f]
- Updated dependencies [4a62f71]
- Updated dependencies [7b714e9]
- Updated dependencies [081ccc3]
- Updated dependencies [7d49a00]
- Updated dependencies [a54be4e]
- Updated dependencies [b064b13]
- Updated dependencies [479d9d7]
- Updated dependencies [15b0dd6]
- Updated dependencies [ee3ed12]
- Updated dependencies [8253083]
- Updated dependencies [82288f7]
- Updated dependencies [98bfd2c]
- Updated dependencies [0a0b9cc]
- Updated dependencies [71054f7]
- Updated dependencies [b3d89fb]
- Updated dependencies [4525575]
- Updated dependencies [7928316]
- Updated dependencies [67dafde]
- Updated dependencies [5c5f11b]
- Updated dependencies [e9f73e8]
- Updated dependencies [bd5e2f1]
- Updated dependencies [3e0be1b]
- Updated dependencies [a69316f]
- Updated dependencies [378df9b]
- Updated dependencies [6a87a93]
- Updated dependencies [d7c6f82]
- Updated dependencies [e5be895]
- Updated dependencies [e0b2ff5]
- Updated dependencies [5840408]
- Updated dependencies [0eecf73]
- Updated dependencies [68bf477]
- Updated dependencies [d70e6ef]
- Updated dependencies [6bd7102]
- Updated dependencies [9115e8c]
- Updated dependencies [31c8678]
- Updated dependencies [b9f2f21]
- Updated dependencies [3312def]
- Updated dependencies [de116a3]
- Updated dependencies [7edc094]
- Updated dependencies [e08331d]
- Updated dependencies [b61073a]
- Updated dependencies [723e897]
- Updated dependencies [2aef0a7]
- Updated dependencies [875870d]
- Updated dependencies [9d78f23]
- Updated dependencies [32391b8]
- Updated dependencies [eb88321]
- Updated dependencies [4ef7f9e]
- Updated dependencies [225d9ff]
- Updated dependencies [51c6f52]
- Updated dependencies [6802baf]
- Updated dependencies [40436fb]
- Updated dependencies [5d9b1b0]
- Updated dependencies [c5e1617]
- Updated dependencies [b2d0104]
- Updated dependencies [187bce1]
- Updated dependencies [26f3fcd]
- Updated dependencies [44f78c6]
- Updated dependencies [e58eb4d]
- Updated dependencies [5bcaaba]
- Updated dependencies [0bfc4ea]
- Updated dependencies [4572332]
- Updated dependencies [dc8ac75]
- Updated dependencies [a3e4e01]
- Updated dependencies [a5eafed]
- Updated dependencies [1a3ddbc]
- Updated dependencies [ef24b1b]
- Updated dependencies [8977dbc]
- Updated dependencies [c4015b0]
- Updated dependencies [f9008d0]
- Updated dependencies [baef271]
- Updated dependencies [6a06c31]
- Updated dependencies [79b80d1]
- Updated dependencies [7b0dce9]
- Updated dependencies [1ef493e]
- Updated dependencies [aa6a32d]
- Updated dependencies [7f2c952]
- Updated dependencies [5ead50a]
- Updated dependencies [148daba]
- Updated dependencies [940e967]
- Updated dependencies [3afa1e0]
- Updated dependencies [66a4ac6]
- Updated dependencies [27e17b3]
- Updated dependencies [4f09bad]
- Updated dependencies [f7565fd]
- Updated dependencies [0f76140]
- Updated dependencies [e9e1a6b]
- Updated dependencies [5df420e]
- Updated dependencies [db0dcde]
- Updated dependencies [5e68046]
- Updated dependencies [dd116bc]
- Updated dependencies [9020063]
- Updated dependencies [0d00f0e]
- Updated dependencies [3afeede]
- Updated dependencies [0e47b29]
- Updated dependencies [5ab098a]
- Updated dependencies [fd0a744]
- Updated dependencies [bf180a1]
- Updated dependencies [7fb5b61]
- Updated dependencies [0d43355]
- Updated dependencies [c0ccd15]
- Updated dependencies [9b67904]
- Updated dependencies [1fb83a3]
- Updated dependencies [c9bcb12]
- Updated dependencies [a4fed00]
- Updated dependencies [60fa128]
- Updated dependencies [75b286f]
- Updated dependencies [412ca72]
- Updated dependencies [4afa2e1]
- Updated dependencies [62db26d]
- Updated dependencies [7a8af19]
- Updated dependencies [6caa6fe]
- Updated dependencies [6ab6dcb]
- Updated dependencies [124694b]
- Updated dependencies [a39d6a5]
- Updated dependencies [2f9b1d8]
- Updated dependencies [429c5e8]
- Updated dependencies [bcdcc35]
- Updated dependencies [f7d774d]
- Updated dependencies [37d1f40]
- Updated dependencies [510b851]
- Updated dependencies [7459e1f]
- Updated dependencies [87f16bb]
- Updated dependencies [561d786]
- Updated dependencies [f753047]
- Updated dependencies [61217e9]
- Updated dependencies [ac5acb1]
- Updated dependencies [0298400]
- Updated dependencies [ce45822]
- Updated dependencies [bb557c0]
- Updated dependencies [51f6f95]
- Updated dependencies [fa16446]
- Updated dependencies [3758a6b]
- Updated dependencies [67df0b0]
- Updated dependencies [af34c3f]
- Updated dependencies [d882f75]
- Updated dependencies [7094a74]
- Updated dependencies [173194e]
- Updated dependencies [2e138e1]
- Updated dependencies [3404113]
- Updated dependencies [88d2f6b]
- Updated dependencies [e55462d]
- Updated dependencies [fb9c997]
- Updated dependencies [61f8722]
- Updated dependencies [dae7faf]
- Updated dependencies [2645d42]
- Updated dependencies [b02eba7]
- Updated dependencies [1a25c1e]
- Updated dependencies [5ffe4d4]
- Updated dependencies [60ef75d]
- Updated dependencies [841f1d4]
- Updated dependencies [eb359e6]
- Updated dependencies [bbdc011]
- Updated dependencies [225d9ff]
- Updated dependencies [d9b6f3f]
- Updated dependencies [0d431a3]
- Updated dependencies [b275866]
- Updated dependencies [9e14d83]
- Updated dependencies [e74b6aa]
- Updated dependencies [385daef]
- Updated dependencies [58f2367]
- Updated dependencies [aa86b77]
- Updated dependencies [9dcddc3]
- Updated dependencies [342dc4e]
- Updated dependencies [1f8a1ca]
- Updated dependencies [1b7cf3b]
- Updated dependencies [724dc3e]
- Updated dependencies [d159d8d]
- Updated dependencies [62862c0]
- Updated dependencies [5c1448a]
- Updated dependencies [3afed0c]
- Updated dependencies [b19b5cc]
- Updated dependencies [4bc5a0f]
- Updated dependencies [5520313]
- Updated dependencies [a86cb3a]
- Updated dependencies [8f51500]
- Updated dependencies [e01bf57]
- Updated dependencies [c4774b0]
- Updated dependencies [aa13f13]
- Updated dependencies [3b39c62]
- Updated dependencies [aa86b77]
- Updated dependencies [9ad26b7]
- Updated dependencies [571bf8f]
- Updated dependencies [7a843da]
- Updated dependencies [02afaed]
- Updated dependencies [5aedc84]
- Updated dependencies [6279152]
- Updated dependencies [987525a]
- Updated dependencies [766a6d1]
- Updated dependencies [766a6d1]
- Updated dependencies [a9cad28]
- Updated dependencies [2df6a97]
- Updated dependencies [ee3ed12]
- Updated dependencies [b5bd0ef]
- Updated dependencies [9ad26b7]
- Updated dependencies [8f53578]
- Updated dependencies [7d26fb6]
- Updated dependencies [4d1eb4f]
- Updated dependencies [8d7cdee]
- Updated dependencies [8d1a4dd]
- Updated dependencies [7f1cb98]
- Updated dependencies [822b685]
- Updated dependencies [9dcff91]
- Updated dependencies [c7ce89f]
- Updated dependencies [e808f5f]
- Updated dependencies [2924c86]
- Updated dependencies [e602449]
- Updated dependencies [19f598e]
- Updated dependencies [a7907fc]
- Updated dependencies [83f0e6d]
- Updated dependencies [3b42c1d]
- Updated dependencies [663ce89]
- Updated dependencies [04a47db]
- Updated dependencies [557c08d]
- Updated dependencies [325539b]
- Updated dependencies [ca6463b]
- Updated dependencies [fad9ac2]
- Updated dependencies [3060da8]
- Updated dependencies [bb4b754]
- Updated dependencies [732ceef]
- Updated dependencies [455fafa]
- Updated dependencies [c0bac09]
- Updated dependencies [bb2e104]
- Updated dependencies [c469afd]
- Updated dependencies [8977dbc]
- Updated dependencies [3617869]
- Updated dependencies [4052414]
- Updated dependencies [8dd05c5]
- Updated dependencies [16ebef8]
- Updated dependencies [61c44da]
- Updated dependencies [8977dbc]
- Updated dependencies [3757d34]
- Updated dependencies [bc92d43]
- Updated dependencies [364c348]
- Updated dependencies [2a7549d]
- Updated dependencies [3e0b73f]
- Updated dependencies [c6a7108]
- Updated dependencies [e10ab51]
- Updated dependencies [93dce45]
- Updated dependencies [2cf6a1c]
- Updated dependencies [52f7281]
- Updated dependencies [4fad00f]
- Updated dependencies [c188edc]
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
- Updated dependencies [b87d30d]
- Updated dependencies [385daef]
- Updated dependencies [eab9b0f]
- Updated dependencies [385daef]
- Updated dependencies [0bfc4ea]
- Updated dependencies [b969560]
- Updated dependencies [60ab093]
- Updated dependencies [eab9b0f]
- Updated dependencies [a622aab]
- Updated dependencies [cb5f8b3]
- Updated dependencies [226ab35]
- Updated dependencies [1e5b8c2]
- Updated dependencies [0bfc4ea]
- Updated dependencies [a5facc2]
- Updated dependencies [be2a517]
- Updated dependencies [f26e64e]
- Updated dependencies [01a2e8d]
- Updated dependencies [4324ca9]
- Updated dependencies [4c4eeca]
- Updated dependencies [72f531f]
- Updated dependencies [0e0079e]
- Updated dependencies [9b1c69e]
- Updated dependencies [d99e306]
- Updated dependencies [8eb1dd9]
- Updated dependencies [c8f265a]
- Updated dependencies [a7b3d99]
- Updated dependencies [9c1013e]
- Updated dependencies [a9010b6]
- Updated dependencies [7f512dd]
- Updated dependencies [523fd43]
- Updated dependencies [fd5a55b]
- Updated dependencies [ee3ed12]
- Updated dependencies [5e17d9d]
- Updated dependencies [436e739]
- Updated dependencies [7ba5879]
- Updated dependencies [c582e5b]
- Updated dependencies [9b6edbf]
- Updated dependencies [8d51613]
- Updated dependencies [3ce3afd]
- Updated dependencies [cc17bc5]
- Updated dependencies [707f516]
- Updated dependencies [00f51e2]
- Updated dependencies [15942f9]
- Updated dependencies [a188596]
- Updated dependencies [9a994f3]
- Updated dependencies [24f0502]
- Updated dependencies [c70b135]
- Updated dependencies [58f58a1]
- Updated dependencies [dc967b7]
- Updated dependencies [e8accc7]
- Updated dependencies [98a7e31]
- Updated dependencies [d69eb39]
- Updated dependencies [cf7bf79]
- Updated dependencies [fb11afc]
- Updated dependencies [b960a70]
- Updated dependencies [343338d]
- Updated dependencies [51c7e5e]
- Updated dependencies [fc57d68]
- Updated dependencies [67db33d]
- Updated dependencies [90374cb]
- Updated dependencies [6177ff3]
- Updated dependencies [cddb4e5]
- Updated dependencies [95a9e47]
- Updated dependencies [ee3ed12]
- Updated dependencies [ccabb2c]
- Updated dependencies [4afa723]
- Updated dependencies [42b4657]
- Updated dependencies [e1aab0f]
- Updated dependencies [c650d28]
- Updated dependencies [bd37c43]
- Updated dependencies [ac299bb]
- Updated dependencies [6aff9a3]
- Updated dependencies [cbca454]
- Updated dependencies [2995fad]
- Updated dependencies [699866a]
- Updated dependencies [f5821b3]
- Updated dependencies [f494ffb]
- Updated dependencies [076f02d]
- Updated dependencies [8977dbc]
- Updated dependencies [8288366]
- Updated dependencies [64ecb31]
- Updated dependencies [acf1203]
- Updated dependencies [1d5897c]
- Updated dependencies [690d74f]
- Updated dependencies [442d4e6]
- Updated dependencies [82d6435]
- Updated dependencies [708f920]
- Updated dependencies [9d390e6]
- Updated dependencies [4b67899]
- Updated dependencies [22d41bc]
- Updated dependencies [225d9ff]
- Updated dependencies [a8dd718]
- Updated dependencies [5ec02a6]
- Updated dependencies [d737f89]
- Updated dependencies [cd7feaa]
- Updated dependencies [8cad0d7]
- Updated dependencies [c3b3c1b]
- Updated dependencies [6f79526]
- Updated dependencies [6d30c13]
- Updated dependencies [bea0ecc]
- Updated dependencies [594f30a]
- Updated dependencies [7d6473c]
- Updated dependencies [e1c9f2f]
- Updated dependencies [bbce70e]
- Updated dependencies [448b445]
- Updated dependencies [60f6997]
- Updated dependencies [a4f1641]
- Updated dependencies [6f0d953]
- Updated dependencies [88068a6]
- Updated dependencies [421c5fb]
- Updated dependencies [1ba42a8]
- Updated dependencies [c33eb33]
- Updated dependencies [7c3c073]
- Updated dependencies [fcabc01]
- Updated dependencies [70a89bf]
- Updated dependencies [4bf3175]
- Updated dependencies [0382f21]
- Updated dependencies [9601ff2]
- Updated dependencies [962d3db]
- Updated dependencies [2e58336]
- Updated dependencies [cb5f8b3]
- Updated dependencies [225d9ff]
- Updated dependencies [cabb47f]
- Updated dependencies [521887e]
- Updated dependencies [e2e6189]
- Updated dependencies [04d12d2]
- Updated dependencies [1f5ad29]
- Updated dependencies [53439f5]
- Updated dependencies [4caa719]
- Updated dependencies [40f4529]
- Updated dependencies [e883a6c]
- Updated dependencies [7481387]
- Updated dependencies [4bf9118]
- Updated dependencies [3bff3e4]
- Updated dependencies [ee3ed12]
- Updated dependencies [c36bec7]
- Updated dependencies [6813693]
- Updated dependencies [35716f4]
- Updated dependencies [8f19a6f]
- Updated dependencies [06456d8]
- Updated dependencies [41703b7]
- Updated dependencies [193a1dc]
- Updated dependencies [84492cc]
- Updated dependencies [af40637]
- Updated dependencies [cae2745]
- Updated dependencies [751be72]
- Updated dependencies [ee3ed12]
- Updated dependencies [aa86b77]
- Updated dependencies [0fe3bb8]
- Updated dependencies [016a825]
- Updated dependencies [9adcc6a]
- Updated dependencies [e75111f]
- Updated dependencies [422716e]
- Updated dependencies [9d59d01]
- Updated dependencies [0566056]
- Updated dependencies [aa5b060]
- Updated dependencies [3f6e4d3]
- Updated dependencies [e6a21fe]
- Updated dependencies [6a0e899]
- Updated dependencies [17021ae]
- Updated dependencies [9b68795]
- Updated dependencies [38c5152]
- Updated dependencies [556a8ac]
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
- Updated dependencies [f7977b4]
- Updated dependencies [d67b91d]
- Updated dependencies [14fb2da]
- Updated dependencies [1c8f77c]
- Updated dependencies [99938b6]
- Updated dependencies [73d2a00]
- Updated dependencies [9ad26b7]
- Updated dependencies [d430829]
- Updated dependencies [4551e0d]
- Updated dependencies [c50395f]
- Updated dependencies [169b231]
- Updated dependencies [9ec09ee]
- Updated dependencies [5af729d]
- Updated dependencies [760d6fe]
- Updated dependencies [aa86b77]
- Updated dependencies [3f2c800]
- Updated dependencies [3d4f60d]
- Updated dependencies [aa86b77]
- Updated dependencies [2f7db75]
- Updated dependencies [f0df197]
- Updated dependencies [f4c6e87]
- Updated dependencies [3d4f60d]
- Updated dependencies [8b2c2c9]
- Updated dependencies [63a5d79]
- Updated dependencies [880688c]
- Updated dependencies [4021fa2]
- Updated dependencies [3e5a800]
- Updated dependencies [49407c5]
- Updated dependencies [8c08241]
- Updated dependencies [eb72dc6]
- Updated dependencies [162fdef]
- Updated dependencies [0511928]
- Updated dependencies [1c37be9]
- Updated dependencies [7b714e9]
- Updated dependencies [0fab5aa]
- Updated dependencies [1d532e6]
- Updated dependencies [193a32f]
- Updated dependencies [d06a557]
- Updated dependencies [6e84052]
- Updated dependencies [79f42b3]
- Updated dependencies [4136a83]
- Updated dependencies [5b6e2c6]
- Updated dependencies [3b80f47]
- Updated dependencies [8d7f654]
- Updated dependencies [24cab5c]
- Updated dependencies [ffd5e1d]
- Updated dependencies [9b42307]
- Updated dependencies [385daef]
- Updated dependencies [19a75fc]
- Updated dependencies [bc4d146]
- Updated dependencies [61c27a4]
- Updated dependencies [99d6c75]
- Updated dependencies [4bafe52]
- Updated dependencies [89578d0]
- Updated dependencies [8977dbc]
- Updated dependencies [e70ded2]
- Updated dependencies [3d4f60d]
- Updated dependencies [841489e]
- Updated dependencies [445f41d]
- Updated dependencies [dd4a2d5]
- Updated dependencies [397efa8]
- Updated dependencies [94bbccd]
- Updated dependencies [5e636bc]
- Updated dependencies [2edbb85]
- Updated dependencies [2729700]
- Updated dependencies [32d1d97]
- Updated dependencies [695ebd3]
- Updated dependencies [e0b1aed]
- Updated dependencies [e3749ab]
- Updated dependencies [af313f4]
- Updated dependencies [1e91092]
- Updated dependencies [ff13d2e]
- Updated dependencies [227367b]
- Updated dependencies [736d6f8]
- Updated dependencies [5f2ae4b]
- Updated dependencies [b5b374b]
- Updated dependencies [eb08d7d]
- Updated dependencies [fdc6fd9]
- Updated dependencies [bba247c]
- Updated dependencies [68668b8]
- Updated dependencies [7b5a70e]
- Updated dependencies [c3555b2]
- Updated dependencies [7f04afd]
- Updated dependencies [7c990a9]
- Updated dependencies [c567127]
- Updated dependencies [98ce2db]
- Updated dependencies [4f086d5]
- Updated dependencies [3d4f60d]
- Updated dependencies [8b5f618]
- Updated dependencies [e4ab01d]
- Updated dependencies [24f0502]
- Updated dependencies [ba0ddad]
- Updated dependencies [ee3ed12]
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
- Updated dependencies [8977dbc]
- Updated dependencies [6b7aa3e]
- Updated dependencies [92b39c4]
- Updated dependencies [a4dd6d2]
- Updated dependencies [dbc9581]
- Updated dependencies [34182d0]
- Updated dependencies [76aa320]
- Updated dependencies [be526b1]
- Updated dependencies [80b4217]
- Updated dependencies [7c052b2]
- Updated dependencies [da6046a]
- Updated dependencies [91f1272]
- Updated dependencies [24f0502]
- Updated dependencies [80b392e]
- Updated dependencies [f900467]
- Updated dependencies [42566fb]
- Updated dependencies [9366f96]
- Updated dependencies [05f671d]
- Updated dependencies [4b7f23f]
- Updated dependencies [d331020]
- Updated dependencies [e2c630f]
- Updated dependencies [f6f45fd]
- Updated dependencies [b490ef2]
- Updated dependencies [707f373]
- Updated dependencies [22e9c89]
- Updated dependencies [0093fcc]
- Updated dependencies [0481caa]
- Updated dependencies [8977dbc]
- Updated dependencies [8977dbc]
- Updated dependencies [386dd5f]
- Updated dependencies [5eac876]
- Updated dependencies [43f41c7]
- Updated dependencies [cfb2598]
- Updated dependencies [36cfd63]
- Updated dependencies [0c2f150]
- Updated dependencies [760aa3f]
- Updated dependencies [6b87df9]
- Updated dependencies [c716004]
- Updated dependencies [6abf31a]
- Updated dependencies [830b0a4]
- Updated dependencies [60f4610]
- Updated dependencies [49c4c10]
- Updated dependencies [8e66cef]
- Updated dependencies [c5fefc7]
- Updated dependencies [bbeaa87]
- Updated dependencies [36ae4ac]
- Updated dependencies [736c15f]
- Updated dependencies [0caebd6]
- Updated dependencies [6e5f54a]
- Updated dependencies [9ef0c7f]
- Updated dependencies [2af9b9b]
- Updated dependencies [382ccda]
- Updated dependencies [bda2ca1]
- Updated dependencies [747ece9]
- Updated dependencies [1809980]
- Updated dependencies [83d6b39]
- Updated dependencies [a375c09]
- Updated dependencies [7d28ca4]
- Updated dependencies [4e608c3]
- Updated dependencies [7cfdece]
- Updated dependencies [eafa071]
- Updated dependencies [37b60b9]
- Updated dependencies [ef529cd]
- Updated dependencies [90707ed]
- Updated dependencies [06e077a]
- Updated dependencies [7f802a3]
- Updated dependencies [ae4b93b]
- Updated dependencies [95a895c]
- Updated dependencies [95cf363]
- Updated dependencies [3af90e7]
- Updated dependencies [19c2f6e]
- Updated dependencies [68c7746]
- Updated dependencies [6e035e2]
- Updated dependencies [4689a3c]
- Updated dependencies [7b714e9]
- Updated dependencies [f277544]
- Updated dependencies [5a28e4b]
- Updated dependencies [10862b8]
- Updated dependencies [42f221f]
- Updated dependencies
- Updated dependencies [5623a8a]
- Updated dependencies [b03d7e9]
- Updated dependencies [5585e93]
- Updated dependencies [166323a]
- Updated dependencies [37df1eb]
- Updated dependencies [8077076]
- Updated dependencies [b4a19ed]
- Updated dependencies [9283d64]
- Updated dependencies [8759866]
- Updated dependencies [24861ec]
- Updated dependencies [01f83c0]
- Updated dependencies [dc61c0f]
- Updated dependencies [caf5644]
- Updated dependencies [487d659]
- Updated dependencies [8294baa]
- Updated dependencies [c5751e9]
- Updated dependencies [422d8f7]
- Updated dependencies [d02aa0f]
- Updated dependencies [44b3317]
- Updated dependencies [9f0d232]
- Updated dependencies [55990c8]
- Updated dependencies [6eaeed7]
- Updated dependencies [854b6e5]
- Updated dependencies [19c6c1d]
- Updated dependencies [ff773de]
- Updated dependencies [cc5958d]
- Updated dependencies [e354a1c]
- Updated dependencies [5e85706]
- Updated dependencies [5608de4]
- Updated dependencies [d8bf93d]
- Updated dependencies [2a5278d]
- Updated dependencies [06c7ef3]
- Updated dependencies [bfff2ca]
- Updated dependencies [ac753af]
- Updated dependencies [27c501f]
- Updated dependencies [4842d2d]
- Updated dependencies [19d358a]
- Updated dependencies [36de2a3]
- Updated dependencies [cee4d3f]
- Updated dependencies [d3bae78]
- Updated dependencies [edb2047]
- Updated dependencies [48bc462]
- Updated dependencies [4e3155b]
- Updated dependencies [ac0478f]
- Updated dependencies [2c0449a]
- Updated dependencies [e8cc685]
- Updated dependencies [18b9109]
- Updated dependencies [2736fd4]
- Updated dependencies [6885b7f]
- Updated dependencies [f71b130]
- Updated dependencies [3ce73d9]
- Updated dependencies [c80dfde]
- Updated dependencies [29e05e7]
- Updated dependencies [9e7f4b7]
- Updated dependencies [3d4f60d]
- Updated dependencies [6c4cc2e]
- Updated dependencies [21d4907]
- Updated dependencies [fcf828f]
- Updated dependencies [55350ca]
- Updated dependencies [5db9356]
- Updated dependencies [1caddcd]
- Updated dependencies [8494c46]
- Updated dependencies [6e1e24d]
- Updated dependencies [006d454]
- Updated dependencies [3d4f60d]
- Updated dependencies [f3ed3c1]
- Updated dependencies [ccabb2c]
- Updated dependencies [4046de1]
- Updated dependencies [832aa9e]
- Updated dependencies [bc5a02e]
- Updated dependencies [522494b]
- Updated dependencies [362627d]
- Updated dependencies [1c43e8c]
- Updated dependencies [0911112]
- Updated dependencies [92f5f68]
- Updated dependencies [b6daf78]
- Updated dependencies [af378ce]
- Updated dependencies [1c15040]
- Updated dependencies [3d4cc88]
- Updated dependencies [a75fddc]
- Updated dependencies [7c394b8]
- Updated dependencies [0657029]
- Updated dependencies [0f77992]
- Updated dependencies [074cfd0]
- Updated dependencies [dfa479f]
- Updated dependencies [3d4f60d]
- Updated dependencies [04ec19b]
- Updated dependencies [009f724]
- Updated dependencies [419e615]
- Updated dependencies [1f3d0f1]
- Updated dependencies [944e275]
- Updated dependencies [db3de47]
- Updated dependencies [2a63a01]
- Updated dependencies [af0c205]
- Updated dependencies [0d2cce6]
- Updated dependencies [3fe0f77]
- Updated dependencies [2374b18]
- Updated dependencies [4a7cddd]
- Updated dependencies [7d7fff0]
- Updated dependencies [5d99891]
- Updated dependencies [be5a12a]
- Updated dependencies [1ddf026]
- Updated dependencies [e49b621]
- Updated dependencies [9ad26b7]
- Updated dependencies [e880317]
- Updated dependencies [ed63bc0]
- Updated dependencies [1f63d23]
- Updated dependencies [e05b51c]
- Updated dependencies [3d4f60d]
- Updated dependencies [06d339c]
- Updated dependencies [5126f56]
- Updated dependencies [e618f35]
- Updated dependencies [0f0c456]
- Updated dependencies [4ef6e85]
- Updated dependencies [49c4c10]
- Updated dependencies [d95a481]
- Updated dependencies [d50762d]
- Updated dependencies [ee594e0]
- Updated dependencies [2c1aaf9]
- Updated dependencies [d32f8f1]
- Updated dependencies [2851793]
- Updated dependencies [a84880c]
- Updated dependencies [ca3eeda]
- Updated dependencies [d605b10]
- Updated dependencies [45d6799]
- Updated dependencies [92c9baa]
- Updated dependencies [50d44d8]
- Updated dependencies [e65df0a]
- Updated dependencies [8950cf8]
- Updated dependencies [ce9c3c8]
- Updated dependencies [1ca0dae]
- Updated dependencies [60e5886]
- Updated dependencies [e9cd124]
- Updated dependencies [022e903]
- Updated dependencies [b58a98c]
- Updated dependencies [7b2a1aa]
- Updated dependencies [908d53b]
- Updated dependencies [c9cff1a]
- Updated dependencies [e265118]
- Updated dependencies [2c6b769]
- Updated dependencies [6f20cbd]
- Updated dependencies [3a1af69]
- Updated dependencies [dcc1742]
- Updated dependencies [55dfb53]
- Updated dependencies [4c6a795]
- Updated dependencies [29383ef]
- Updated dependencies [0f344aa]
- Updated dependencies [ee3ed12]
- Updated dependencies [79c0398]
- Updated dependencies [4d5c87e]
- Updated dependencies [397b378]
- Updated dependencies [1fb4f64]
- Updated dependencies [2306dc3]
- Updated dependencies [7864afe]
- Updated dependencies [9f81508]
- Updated dependencies [f5b0654]
- Updated dependencies [ff027e4]
- Updated dependencies [6f7ed42]
- Updated dependencies [a2639d2]
- Updated dependencies [ffba90f]
  - @fourjs/assets@0.2.0
  - @fourjs/render@0.2.0
  - @fourjs/animation@0.2.0
  - @fourjs/materials@0.2.0
  - @fourjs/render-webgl@0.2.0
  - @fourjs/render-webgpu@0.2.0
  - @fourjs/input@0.2.0
  - @fourjs/ui@0.2.0
  - @fourjs/scene@0.2.0
  - @fourjs/geometry@0.2.0
  - @fourjs/math@0.2.0
  - @fourjs/render-canvas@0.2.0
  - @fourjs/motion@0.2.0
  - @fourjs/core@0.2.0
  - @fourjs/particles@0.2.0
  - @fourjs/text@0.2.0
  - @fourjs/serialization@0.2.0
  - @fourjs/diagnostics@0.2.0
  - @fourjs/physics@0.2.0
  - @fourjs/render-svg@0.2.0
  - @fourjs/physics-rapier@0.2.0
  - @fourjs/physics-soft@0.2.0
  - @fourjs/physics-box2d@0.2.0
  - @fourjs/physics-physjs@0.1.1

## 0.1.0

### Minor Changes

- b3ec9d6: §81 tokens for the five remaining extension points: `ASSET_LOADERS`, `SHADER_OPERATORS`, `UI_CONTROLS`, `EDITOR_TOOLS` (host-side, umbrella), and `COMPUTE_WORKLOADS`, each with a named registry. The umbrella re-exports the same objects.
- 3f48b1d: Add waypoint planning and steering, opt-in HarfBuzz text shaping, GPU raster snapshots, CPU skinning integrated with picking/culling/serialization, shader composition and diagnostics, regional/host texture updates and preparation, and WebGL normal/occlusion maps with glTF factors. Preserve default entry-point WASM isolation and explicitly retain unfinished roadmap items.

### Patch Changes

- 5737b7e: Add bounded raw gzip asset loading through an injected streaming decoder. Isolate asynchronous texture residency by GPU allocation and preserve identity shaping for custom character atlases without glyph-ID maps.

  Skip winding tests for points outside ring bounds, preserving exact containment while reducing disjoint-path fill work.

- Updated dependencies [b3ec9d6]
- Updated dependencies [5737b7e]
- Updated dependencies [d9347f2]
- Updated dependencies [3f48b1d]
- Updated dependencies [d9347f2]
  - @fourjs/assets@0.1.0
  - @fourjs/materials@0.1.0
  - @fourjs/ui@0.1.0
  - @fourjs/render@0.1.0
  - @fourjs/geometry@0.1.0
  - @fourjs/render-webgl@0.1.0
  - @fourjs/render-webgpu@0.1.0
  - @fourjs/text@0.1.0
  - @fourjs/motion@0.1.0
  - @fourjs/render-canvas@0.1.0
  - @fourjs/render-svg@0.1.0
  - @fourjs/animation@0.1.0
  - @fourjs/physics@0.1.0
  - @fourjs/physics-box2d@0.1.0
  - @fourjs/physics-rapier@0.1.0
  - @fourjs/physics-soft@0.1.0

## 0.0.2

### Patch Changes

- Updated dependencies [13748d1]
- Updated dependencies [13748d1]
- Updated dependencies [13748d1]
- Updated dependencies [871a545]
  - @fourjs/assets@0.0.1
  - @fourjs/physics@0.1.0
  - @fourjs/scene@0.0.1
  - @fourjs/motion@0.1.0
  - @fourjs/render-webgl@0.1.0
  - @fourjs/physics-box2d@0.1.0
  - @fourjs/physics-rapier@0.1.0
  - @fourjs/physics-soft@0.1.0
  - @fourjs/animation@0.0.1
  - @fourjs/diagnostics@0.0.1
  - @fourjs/input@0.0.1
  - @fourjs/particles@0.0.1
  - @fourjs/render@0.1.0
  - @fourjs/serialization@0.0.1
  - @fourjs/ui@0.0.1
  - @fourjs/render-canvas@0.1.0
  - @fourjs/render-svg@0.1.0
  - @fourjs/render-webgpu@0.1.0

## 0.0.1

### Patch Changes

- Updated dependencies [b4e0ac8]
  - @fourjs/render-webgl@0.0.1
