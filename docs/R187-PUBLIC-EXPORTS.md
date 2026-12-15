# r187 exports outside three/tsl

This index covers the 513 names in [the public bundle inventory](R187-PARITY-STATUS.md) after subtracting every TSL spelling. Both means the same binding on `three` and `three/webgpu`. The two route-dependent names `log` and `PMREMGenerator` also occur on TSL, so neither belongs to this subtraction. A shader logarithm says nothing about diagnostic logging, and the two environment generators require separate checks.

| Evidence   | Names |
| ---------- | ----: |
| Package    |   482 |
| Browser    |    17 |
| Excluded   |    12 |
| Divergence |     2 |

Only the **Package** row contributes to the non-TSL score. Each name appears once, even if several tests exercise it. Browser tests can use a software renderer. This inventory does not certify physical devices or all methods of a class.

## Reviewed comparisons

These [scored](parity-score.json) tests cover the stated operations. Some use simulated host or device interfaces. See [other evidence and limits](#other-evidence-and-limits) for browser fixtures, exclusions and known differences.

### Comparisons — A

| Export                       | Assertion                                                                                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AddEquation`                | [RGB and independent alpha blend operations in WebGPU descriptors. Min and max use unit factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                        |
| `AddOperation`               | [Lambert and Phong imports match r187 shader selection for addition of scaled environment RGB and preserve reflectivity.](../packages/fourjs/tests/three-material-modes.test.mjs) |
| `AdditiveAnimationBlendMode` | [Forward action poses and pause state across loop boundaries with normal and additive blending.](../packages/animation/tests/three-action-constants.test.mjs)                     |
| `AdditiveBlending`           | [Transparent straight-alpha WebGPU blend descriptor after JSON import.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                  |
| `AlphaFormat`                | [Unsigned-byte alpha textures expand to RGBA8 with zero RGB and preserve alpha through row flips.](../packages/fourjs/tests/three-packed-rgb.test.mjs)                            |
| `AlwaysCompare`              | [Planar and cube shadow graphs emit `constant one` for the r187 nearest comparison sampler predicate.](../packages/materials/tests/shader-depth-compare-r187.test.mjs)            |
| `AlwaysDepth`                | [Imported depth predicates against the r187 WebGPU pipeline descriptor.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                 |
| `AlwaysStencilFunc`          | [Front and back stencil predicates from imported r187 state.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                            |
| `AmbientLight`               | [Ambient intensity after Lambert unit conversion](../packages/fourjs/tests/three-object-light-json.test.mjs)                                                                      |
| `AmbientLightNode`           | [Compares intensity updates with imported ambient irradiance including Lambert scaling.](../packages/fourjs/tests/r187-light-packets.test.mjs)                                    |
| `AnimationAction`            | [Scheduling and pause state](../packages/animation/tests/action-roots.test.mjs)                                                                                                   |
| `AnimationClip`              | [Fractional frame duration](../packages/animation/tests/three-clip-writing.test.mjs)                                                                                              |
| `AnimationLoader`            | [Frame-rate conversion, Bézier samples and scene poses from serialized clips.](../packages/animation/tests/three-clip.test.ts)                                                    |
| `AnimationMixer`             | [Independent roots and restoration](../packages/animation/tests/action-roots.test.mjs)                                                                                            |
| `AnimationObjectGroup`       | [Active and cached member counts and sampled poses through removal, reactivation and eviction.](../packages/animation/tests/three-binding-ledger.test.mjs)                        |
| `AnimationUtils`             | [Flattened keyframes](../packages/animation/tests/three-binding-ledger.test.mjs)                                                                                                  |
| `ArcCurve`                   | [Imported sampled positions for a sweep of Number.EPSILON at radius 2^53. Native triangle indices can skip collinear samples.](../packages/fourjs/tests/three-shape.test.ts)      |
| `ArrayCamera`                | [Shared and per-eye frustum draw lists](../packages/render/tests/array-camera-culling.test.mjs)                                                                                   |
| `ArrowHelper`                | [Shaft, cone base and tip after length and direction edits](../packages/fourjs/tests/arrow-guide-reference.test.mjs)                                                              |
| `AttachedBindMode`           | [World vertex positions after shared skeleton motion with the imported bind mode.](../packages/fourjs/tests/three-object-rigs.test.ts)                                            |
| `Audio`                      | [Scheduled start time, offset and duration on a simulated buffer source.](../packages/fourjs/tests/audio-r187.test.mjs)                                                           |
| `AudioAnalyser`              | [Frequency bins and arithmetic mean on a deterministic spectrum.](../packages/fourjs/tests/audio-r187.test.mjs)                                                                   |
| `AudioContext`               | [Changing the default context preserves existing playback clocks. Native players take independent contexts explicitly.](../packages/fourjs/tests/audio-r187.test.mjs)             |
| `AudioListener`              | [World position and rotated forward and up vectors on simulated Web Audio parameters.](../packages/fourjs/tests/audio-r187.test.mjs)                                              |
| `AudioLoader`                | [Both loaders copy fetched bytes before a simulated decoder detaches its input.](../packages/fourjs/tests/audio-r187.test.mjs)                                                    |
| `AxesHelper`                 | [Axis coordinates and RGB gradients](../packages/geometry/tests/core-guide-colors.test.mjs)                                                                                       |

### Comparisons — B

| Export                 | Assertion                                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BackSide`             | [Imported material and shadow face selections from r187 JSON.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                       |
| `Backend`              | [Checks that the initialized backend reports its renderer’s scaled drawing-buffer dimensions.](../packages/render-webgpu/tests/r187-storage-images.test.mjs)                                                  |
| `BasicDepthPacking`    | [Inverted raster depth and opacity in the imported graph against the r187 MaterialLoader shader variant.](../packages/fourjs/tests/three-material-modes.test.mjs)                                             |
| `BasicEnvironmentNode` | [Checks classic Phong cube bindings through the r187 environment context.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                             |
| `BasicLightMapNode`    | [Evaluates unlit map, alpha and baked RGB at three intensities using the r187 irradiance multiplier.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                  |
| `BasicNodeLibrary`     | [Compares reflected RGB and exposure inputs for all six registered tone curves.](../packages/render/tests/r187-renderer-nodes.test.mjs)                                                                       |
| `BasicShadowMap`       | [Compared the typed basic filter’s single texture read and depth comparison direction against r187’s selected GLSL for forward and reversed depth.](../packages/fourjs/tests/r187-shadow-selection.test.mjs)  |
| `BatchedMesh`          | [Instance geometry, visibility, transforms and packed indices](../packages/fourjs/tests/three-object-batch-json.test.mjs)                                                                                     |
| `BezierInterpolant`    | [Packed multichannel samples with default and per-component time and value handles.](../packages/animation/tests/packed-interpolant.test.mjs)                                                                 |
| `Bone`                 | [Posed joint world matrices](../packages/fourjs/tests/three-object-rigs.test.ts)                                                                                                                              |
| `BooleanKeyframeTrack` | [Discrete visibility](../packages/animation/tests/three-clip-writing.test.mjs)                                                                                                                                |
| `Box2`                 | [Point containment and distance](../packages/math/tests/box2.test.ts)                                                                                                                                         |
| `Box3`                 | [Point bounds](../packages/math/tests/bounds3.test.ts)                                                                                                                                                        |
| `Box3Helper`           | [World-box edges after bound edits](../packages/fourjs/tests/box-guide.test.mjs)                                                                                                                              |
| `BoxGeometry`          | [Segmented face groups](../packages/geometry/tests/segmented-box.test.mjs)                                                                                                                                    |
| `BoxHelper`            | [Subtree edge positions after mesh motion](../packages/fourjs/tests/box-guide.test.mjs)                                                                                                                       |
| `BufferAttribute`      | [Normalized writes, raw copies and affine transforms.](../packages/geometry/tests/core-attribute-operations.test.ts)                                                                                          |
| `BufferGeometry`       | [Index, groups, bounds and normalized attributes after JSON import.](../packages/geometry/tests/three-geometry-json.test.ts)                                                                                  |
| `BufferGeometryLoader` | [Interleaved indexed geometry, normalized color, groups, custom attributes and bounds.](../packages/geometry/tests/three-geometry-json.test.ts)                                                               |
| `BundleGroup`          | [Compares static policy, revision updates and hierarchy JSON. WebGPU reuses commands per eligible unlit draw, with ordinary submission for other draws.](../packages/fourjs/tests/r187-bundle-group.test.mjs) |
| `ByteType`             | [Typed texture storage and data format in r187 image round trips.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                              |

### Comparisons — C

| Export                    | Assertion                                                                                                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Cache`                   | [Enabled file-cache hits and refetch after eviction against the manager-local cache.](../packages/assets/tests/loader-contracts-r187.test.mjs)                                                                                   |
| `Camera`                  | [View inverse and world aim with scale removal enabled](../packages/render/tests/camera-clipping-r187.test.mjs)                                                                                                                  |
| `CameraHelper`            | [Frustum vertices and mutable colors for two lens types](../packages/fourjs/tests/camera-helper.test.mjs)                                                                                                                        |
| `CanvasTarget`            | [Compares drawing-buffer sizing at three scales with integral pixel products. Fractional products round differently.](../packages/render-webgpu/tests/r187-storage-images.test.mjs)                                              |
| `CanvasTexture`           | [Compares the first upload and two explicit canvas refresh revisions. Native updates skip clean frames.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                                                               |
| `CapsuleGeometry`         | [Positions, normals and UVs](../packages/geometry/tests/capsule-body-reference.test.mjs)                                                                                                                                         |
| `CatmullRomCurve3`        | [Open and closed trajectory samples under uniform, centripetal and chordal parameterization.](../packages/motion/tests/arc-length-path.test.ts)                                                                                  |
| `CircleGeometry`          | [Sector geometry](../packages/geometry/tests/circle-sector.test.mjs)                                                                                                                                                             |
| `ClampToEdgeWrapping`     | [Sampler round trips against r187 texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                                                                   |
| `ClippingGroup`           | [Color and shadow point rejection for union and intersection](../packages/render/tests/camera-clipping-r187.test.mjs)                                                                                                            |
| `Clock`                   | [Elapsed and delta seconds after explicit start, using a controlled host clock.](../packages/fourjs/tests/core-host-r187.test.mjs)                                                                                               |
| `Color`                   | [Packed RGB and CSS output](../packages/math/tests/color-scalar-reference.test.ts)                                                                                                                                               |
| `ColorKeyframeTrack`      | [Stepped RGB values](../packages/animation/tests/three-clip-writing.test.mjs)                                                                                                                                                    |
| `ColorManagement`         | [Both sRGB transfer directions at threshold, negative and extended-range channel values.](../packages/math/tests/coordinate-reference.test.mjs)                                                                                  |
| `Compatibility`           | [Compared both r187 depth comparison sampler states and WGSL tests. Native software comparison requires an explicit nearest-depth graph and does not switch by device.](../packages/fourjs/tests/r187-depth-comparison.test.mjs) |
| `CompressedArrayTexture`  | [Checks distinct dirty layers for duplicate block edits and a second upload cycle.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                                                                                    |
| `CompressedCubeTexture`   | [Compares copied BC7 faces with native face packing at two mip levels.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                                                                                                |
| `CompressedTexture`       | [Checks that a clone keeps both authored BC7 mip payloads in order.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                                                                                                   |
| `CompressedTextureLoader` | [Compares DDS cube face and mip ordering for BC1 blocks in a single file.](../packages/assets/tests/dds-blocks.test.mjs)                                                                                                         |
| `ConeGeometry`            | [Low-segment draw counts and UVs](../packages/geometry/tests/low-segment-revolutions.test.mjs)                                                                                                                                   |
| `ConstantAlphaFactor`     | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                     |
| `ConstantColorFactor`     | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                     |
| `Controls`                | [FlyControls releases the old surface and binds the new one on reconnect. The comparison covers the base lifecycle only.](../packages/input/tests/controls-reconnect.test.mjs)                                                   |
| `CubeCamera`              | [Off-axis WebGL projections on all six faces](../packages/render/tests/camera-clipping-r187.test.mjs)                                                                                                                            |
| `CubeDepthTexture`        | [Checks depth allocation size and six per-face layer views against the reference images.](../packages/render-webgpu/tests/r187-storage-images.test.mjs)                                                                          |
| `CubeMapNode`             | [Compares the borrowed cube input on the direct cube path. Panorama conversion is separate.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                              |
| `CubeReflectionMapping`   | [Texture dimensions and original mapping tag after import and export of r187 images.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                                                   |
| `CubeRefractionMapping`   | [Texture dimensions and original mapping tag after import and export of r187 images.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                                                   |
| `CubeTexture`             | [Compares embedded cube face tables, orientation and decoded pixels through both readers.](../packages/fourjs/tests/three-texture-json-image.test.mjs)                                                                           |
| `CubeTextureLoader`       | [Six image requests finish in reverse order. Native packing accounts for X-face exchange and horizontal reversal.](../packages/fourjs/tests/cube-texture-loader.test.mjs)                                                        |
| `CubicBezierCurve`        | [Editable cubic segments survive path serialization and match sampled points at two resolutions.](../packages/geometry/tests/three-path-writer.test.mjs)                                                                         |
| `CubicBezierCurve3`       | [Cubic trajectory positions match 33 parameter samples and participate in distance-based traversal.](../packages/motion/tests/arc-length-path.test.ts)                                                                           |
| `CubicInterpolant`        | [Cubic endpoint modes](../packages/animation/tests/packed-interpolant.test.mjs)                                                                                                                                                  |
| `CullFaceBack`            | [Front-sided material draws select back-face culling across winding changes and transitions from front-face culling, matching r187 WebGLState.](../packages/render-webgl/tests/r187-raster-state.test.mjs)                       |
| `CullFaceFront`           | [Back-sided draws select front-face culling after back-cull and double-sided draws across both windings, matching r187 WebGLState.](../packages/render-webgl/tests/r187-raster-state.test.mjs)                                   |
| `CullFaceNone`            | [Double-sided draws disable culling after front-cull draws across ordinary and mirrored transforms, matching r187 WebGLState.](../packages/render-webgl/tests/r187-raster-state.test.mjs)                                        |
| `Curve`                   | [A custom cubic polynomial section checks sampled length and distance-to-point mapping on a nonuniform curve.](../packages/motion/tests/arc-length-path.test.ts)                                                                 |
| `CurvePath`               | [Cumulative lengths, joint traversal and closure of composite paths with unequal segment durations.](../packages/motion/tests/arc-length-path.test.ts)                                                                           |
| `CustomBlending`          | [Straight-alpha custom blend descriptors, constant color and alpha, and transparent flag.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                              |
| `CylinderGeometry`        | [Low-segment draw counts and UVs](../packages/geometry/tests/low-segment-revolutions.test.mjs)                                                                                                                                   |
| `Cylindrical`             | [Signed azimuth, radius, height and Cartesian reconstruction including the negative Z seam.](../packages/math/tests/coordinate-reference.test.mjs)                                                                               |
| `createCanvasElement`     | [XHTML namespace, fresh canvas and block display on a simulated document.](../packages/fourjs/tests/core-host-r187.test.mjs)                                                                                                     |

### Comparisons — D

| Export                   | Assertion                                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Data3DTexture`          | [Compares volume clone dimensions and shared CPU data with independent native upload revisions.](../packages/render/tests/copy-texture.test.mjs)                                    |
| `DataArrayTexture`       | [Compares ordered, deduplicated layer edits across two revisions of an uncompressed array.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                               |
| `DataTexture`            | [Compares image UUID linkage, serialized pixel tables and decoded texture data.](../packages/fourjs/tests/three-texture-json-image.test.mjs)                                        |
| `DataTextureLoader`      | [Unflipped raw RGBA rows and dimensions through the data texture factory and native decoder.](../packages/assets/tests/loader-contracts-r187.test.mjs)                              |
| `DataUtils`              | [All binary16 patterns decode against r187 and exactly representable finite values re-encode.](../packages/core/tests/float16.test.ts)                                              |
| `DecrementStencilOp`     | [Imported stencil fail, depth fail and pass operations on both faces.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                     |
| `DecrementWrapStencilOp` | [Imported stencil fail, depth fail and pass operations on both faces.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                     |
| `DefaultLoadingManager`  | [Default URL modifier routing compared with an explicit per-manager modifier.](../packages/assets/tests/loader-contracts-r187.test.mjs)                                             |
| `DepthFormat`            | [Ordinary and sampled WebGPU depth attachments allocate the r187 unsigned-int and float formats respectively.](../packages/render-webgpu/tests/depth-descriptors-r187.test.mjs)     |
| `DepthStencilFormat`     | [WebGPU stencil targets allocate the r187 unsigned 24/8 depth-stencil attachment format without texture sampling.](../packages/render-webgpu/tests/depth-descriptors-r187.test.mjs) |
| `DepthTexture`           | [Checks that cloned depth attachment dimensions survive an independent resize of the original target.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                    |
| `DetachedBindMode`       | [World vertex positions after shared skeleton motion with the imported bind mode.](../packages/fourjs/tests/three-object-rigs.test.ts)                                              |
| `DirectRenderPipeline`   | [Compares before, draw and after callback order for two successful direct draws. XR overrides and failure paths differ.](../packages/render/tests/r187-drawing-pipeline.test.mjs)   |
| `DirectionalLight`       | [Shared world target and imported intensity](../packages/fourjs/tests/three-object-light-json.test.mjs)                                                                             |
| `DirectionalLightHelper` | [Emitter corners and moving target ray](../packages/fourjs/tests/directional-light-helper.test.mjs)                                                                                 |
| `DirectionalLightNode`   | [Compares directional color after intensity changes and Lambert scaling.](../packages/fourjs/tests/r187-light-packets.test.mjs)                                                     |
| `DiscreteInterpolant`    | [Stepped samples](../packages/animation/tests/packed-interpolant.test.mjs)                                                                                                          |
| `DodecahedronGeometry`   | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)                                                                                           |
| `DoubleSide`             | [Imported material and shadow face selections from r187 JSON.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                             |
| `DstAlphaFactor`         | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                        |
| `DstColorFactor`         | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                        |
| `DynamicCopyUsage`       | [WebGL2 bufferData receives DYNAMIC_COPY for authored and imported streams, including new ring allocations.](../packages/render-webgl/tests/geometry-usage-r187.test.mjs)           |
| `DynamicDrawUsage`       | [WebGL2 bufferData receives DYNAMIC_DRAW for authored and imported streams, including new ring allocations.](../packages/render-webgl/tests/geometry-usage-r187.test.mjs)           |
| `DynamicReadUsage`       | [WebGL2 bufferData receives DYNAMIC_READ for authored and imported streams, including new ring allocations.](../packages/render-webgl/tests/geometry-usage-r187.test.mjs)           |

### Comparisons — E

| Export                             | Assertion                                                                                                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `EdgesGeometry`                    | [Crease extraction compares segment positions across angle thresholds from zero through 180 degrees.](../packages/geometry/tests/mesh-edges.test.ts)                                 |
| `EllipseCurve`                     | [Rotated clockwise ellipse samples and implicit joining segments after editable JSON round trip.](../packages/geometry/tests/three-path-writer.test.mjs)                             |
| `EnvironmentNode`                  | [Checks the shared scene cube selected for physical radiance and irradiance before filtering.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                |
| `EqualCompare`                     | [Planar and cube shadow graphs emit `reference == stored` for the r187 nearest comparison sampler predicate.](../packages/materials/tests/shader-depth-compare-r187.test.mjs)        |
| `EqualDepth`                       | [Imported depth predicates against the r187 WebGPU pipeline descriptor.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                    |
| `EqualStencilFunc`                 | [Front and back stencil predicates from imported r187 state.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                               |
| `EquirectangularReflectionMapping` | [Texture dimensions and original mapping tag after import and export of r187 images.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                       |
| `EquirectangularRefractionMapping` | [Texture dimensions and original mapping tag after import and export of r187 images.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                       |
| `Euler`                            | [Rotation matrix extraction](../packages/math/tests/quaternion.test.ts)                                                                                                              |
| `EventDispatcher`                  | [Callback membership through registration and removal. Duplicate registrations have different semantics.](../packages/core/tests/event-membership.test.mjs)                          |
| `ExternalTexture`                  | [Checks host allocation identity after disposing the first wrapper. Native callers explicitly construct a second wrapper.](../packages/render/tests/r187-texture-lifetimes.test.mjs) |
| `ExtrudeGeometry`                  | [Bevel positions and groups](../packages/geometry/tests/default-extrusion.test.mjs)                                                                                                  |
| `error`                            | [Error level, prefix-adjusted message and extra arguments in development.](../packages/core/tests/console-r187.test.mjs)                                                             |

### Comparisons — F

| Export                   | Assertion                                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FileLoader`             | [Request credentials, headers, priority and HTTP cache policy after URL rewriting.](../packages/assets/tests/loading-request-options.test.mjs)     |
| `Float16BufferAttribute` | [Binary16 values](../packages/geometry/tests/attribute-aliases.test.mjs)                                                                           |
| `Float32BufferAttribute` | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)                                                         |
| `FloatType`              | [Typed texture storage and data format in r187 image round trips.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                   |
| `Fog`                    | [Linear range, cloning and JSON](../packages/render/tests/fog-values.test.mjs)                                                                     |
| `FogExp2`                | [Density, cloning and JSON](../packages/render/tests/fog-values.test.mjs)                                                                          |
| `FramebufferTexture`     | [Checks cloned framebuffer dimensions remain independent of later source edits.](../packages/render/tests/r187-texture-lifetimes.test.mjs)         |
| `FrontSide`              | [Imported material and shadow face selections from r187 JSON.](../packages/fourjs/tests/three-state-constants.test.mjs)                            |
| `Frustum`                | [Point and sphere culling for WebGL and WebGPU clip depth, including reversed WebGPU depth.](../packages/math/tests/coordinate-reference.test.mjs) |
| `FrustumArray`           | [Shared and per-eye frustum culling compare visible draw lists for array cameras.](../packages/render/tests/array-camera-culling.test.mjs)         |

### Comparisons — G

| Export                    | Assertion                                                                                                                                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GLBufferAttribute`       | [Borrowed GL buffer identity, layout and normalization with a simulated context.](../packages/render-webgl/tests/external-buffer-attribute.test.ts)                                                                                |
| `GLSL3`                   | [Compared both WebGL shader stage versions and explicit fragment output without the legacy color alias against r187 GLSL3. Native shader generation fixes the version.](../packages/render-webgl/tests/r187-raster-state.test.mjs) |
| `GLSLNodeBuilder`         | [Compares parsed GLSL function arguments and return type to a typed native graph signature.](../packages/fourjs/tests/shader-build-descriptors.test.mjs)                                                                           |
| `GLSLNodeParser`          | [Compares names, input and return types for a typed arithmetic function.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                                   |
| `GreaterCompare`          | [Planar and cube shadow graphs emit `reference > stored` for the r187 nearest comparison sampler predicate.](../packages/materials/tests/shader-depth-compare-r187.test.mjs)                                                       |
| `GreaterDepth`            | [Imported depth predicates against the r187 WebGPU pipeline descriptor.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                                  |
| `GreaterEqualCompare`     | [Planar and cube shadow graphs emit `reference >= stored` for the r187 nearest comparison sampler predicate.](../packages/materials/tests/shader-depth-compare-r187.test.mjs)                                                      |
| `GreaterEqualDepth`       | [Imported depth predicates against the r187 WebGPU pipeline descriptor.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                                  |
| `GreaterEqualStencilFunc` | [Front and back stencil predicates from imported r187 state.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                                             |
| `GreaterStencilFunc`      | [Front and back stencil predicates from imported r187 state.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                                             |
| `GridHelper`              | [Even and odd grid vertices and center colors](../packages/geometry/tests/core-guide-colors.test.mjs)                                                                                                                              |
| `Group`                   | [Parent world transform with reflected scale](../packages/fourjs/tests/three-object.test.ts)                                                                                                                                       |
| `getConsoleFunction`      | [Callback identity and restored null default.](../packages/core/tests/console-r187.test.mjs)                                                                                                                                       |

### Comparisons — H

| Export                  | Assertion                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `HTMLTexture`           | [Checks parent paint requests, repeated invalidation and detachment on disposal using a recording host.](../packages/render/tests/r187-texture-lifetimes.test.mjs) |
| `HalfFloatType`         | [Typed texture storage and data format in r187 image round trips.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                   |
| `HemisphereLight`       | [Ground color and intensity after import](../packages/fourjs/tests/three-object-light-json.test.mjs)                                                               |
| `HemisphereLightHelper` | [Moving wireframe and sky and ground colors](../packages/fourjs/tests/hemisphere-light-helper.test.mjs)                                                            |
| `HemisphereLightNode`   | [Compares upper and lower hemisphere contributions across intensity updates.](../packages/fourjs/tests/r187-light-packets.test.mjs)                                |

### Comparisons — I

| Export                       | Assertion                                                                                                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IESSpotLight`               | [Photometric profile identity on copy](../packages/fourjs/tests/light-copy-r187.test.mjs)                                                                                                                               |
| `IESSpotLightNode`           | [Checks the analytic fallback cone, range and decay without an IES profile.](../packages/fourjs/tests/r187-light-packets.test.mjs)                                                                                      |
| `IcosahedronGeometry`        | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)                                                                                                                               |
| `ImageBitmapLoader`          | [Bitmap dimensions and rejected decode promises using an injected decoder.](../packages/assets/tests/loader-contracts-r187.test.mjs)                                                                                    |
| `ImageLoader`                | [Image path resolution and decoded dimensions using a simulated image element.](../packages/fourjs/tests/cube-texture-loader.test.mjs)                                                                                  |
| `ImageUtils`                 | [All-channel sRGB conversion for byte, clamped byte and floating-point image buffers.](../packages/render-canvas/tests/linear-image.test.mjs)                                                                           |
| `IncrementStencilOp`         | [Imported stencil fail, depth fail and pass operations on both faces.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                         |
| `IncrementWrapStencilOp`     | [Imported stencil fail, depth fail and pass operations on both faces.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                         |
| `InstancedBufferAttribute`   | [Expand repeated tuples using the declared instance divisor.](../packages/geometry/tests/three-geometry-json.test.ts)                                                                                                   |
| `InstancedBufferGeometry`    | [Finite instance counts in JSON and clones.](../packages/geometry/tests/three-geometry-json.test.ts)                                                                                                                    |
| `InstancedInterleavedBuffer` | [Repeated interleaved records expanded for instance draws.](../packages/geometry/tests/interleaved-stream.test.ts)                                                                                                      |
| `InstancedMesh`              | [Instance transform and color table round trips](../packages/fourjs/tests/three-object-batch-json.test.mjs)                                                                                                             |
| `Int16BufferAttribute`       | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)                                                                                                                              |
| `Int32BufferAttribute`       | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)                                                                                                                              |
| `Int8BufferAttribute`        | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)                                                                                                                              |
| `IntType`                    | [Int32Array uploads and scalar type on recorded WebGL named attributes against r187 WebGLAttributes and WebGLUtils. Shader inputs remain floating-point.](../packages/render-webgl/tests/attribute-types-r187.test.mjs) |
| `InterleavedBuffer`          | [Shared backing storage after normalized edits.](../packages/geometry/tests/interleaved-stream.test.ts)                                                                                                                 |
| `InterleavedBufferAttribute` | [Overlapping fields and normalized scalar reads.](../packages/geometry/tests/interleaved-stream.test.ts)                                                                                                                |
| `Interpolant`                | [Custom step subclasses compare interval selection, endpoint clamping and reuse of caller storage across seeks.](../packages/animation/tests/packed-interpolant.test.mjs)                                               |
| `InterpolateBezier`          | [Imported Bézier samples after frame-rate conversion.](../packages/animation/tests/three-clip.test.ts)                                                                                                                  |
| `InterpolateDiscrete`        | [Edited clip samples against r187 keyframe interpolation.](../packages/animation/tests/sampled-window.test.mjs)                                                                                                         |
| `InterpolateLinear`          | [Forward action poses and pause state across loop boundaries with normal and additive blending.](../packages/animation/tests/three-action-constants.test.mjs)                                                           |
| `InterpolateSmooth`          | [Edited clip samples against r187 keyframe interpolation.](../packages/animation/tests/sampled-window.test.mjs)                                                                                                         |
| `InterpolationSamplingMode`  | [Compares centroid and flat either declarations for shared vertex results. Explicit first-vertex and per-sample selection remain unsupported.](../packages/fourjs/tests/r187-interpolation.test.mjs)                    |
| `InterpolationSamplingType`  | [Compares r187 perspective and flat stage declarations in WGSL and GLSL ES. Linear nonperspective interpolation is outside the portable subset.](../packages/fourjs/tests/r187-interpolation.test.mjs)                  |
| `InvertStencilOp`            | [Imported stencil fail, depth fail and pass operations on both faces.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                         |

### Comparisons — K

| Export          | Assertion                                                                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `KeepStencilOp` | [Imported stencil fail, depth fail and pass operations on both faces.](../packages/fourjs/tests/three-state-constants.test.mjs)                     |
| `KeyframeTrack` | [Stepped numeric key serialization including name, type, times, values and interpolation.](../packages/animation/tests/three-clip-writing.test.mjs) |

### Comparisons — L

| Export                      | Assertion                                                                                                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LOD`                       | [Level switching with camera zoom and hysteresis](../packages/fourjs/tests/three-lod-writing.test.mjs)                                                                                  |
| `LatheGeometry`             | [Low-segment draw counts and UVs](../packages/geometry/tests/low-segment-revolutions.test.mjs)                                                                                          |
| `Layers`                    | [All 32 channels, including unsigned high-bit membership.](../packages/scene/tests/hierarchy-r187.test.mjs)                                                                             |
| `LessCompare`               | [Planar and cube shadow graphs emit `reference < stored` for the r187 nearest comparison sampler predicate.](../packages/materials/tests/shader-depth-compare-r187.test.mjs)            |
| `LessDepth`                 | [Imported depth predicates against the r187 WebGPU pipeline descriptor.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                       |
| `LessEqualCompare`          | [Planar and cube shadow graphs emit `stored >= reference` for the r187 nearest comparison sampler predicate.](../packages/materials/tests/shader-depth-compare-r187.test.mjs)           |
| `LessEqualDepth`            | [Imported depth predicates against the r187 WebGPU pipeline descriptor.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                       |
| `LessEqualStencilFunc`      | [Front and back stencil predicates from imported r187 state.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                  |
| `LessStencilFunc`           | [Front and back stencil predicates from imported r187 state.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                  |
| `Light`                     | [Independent intensity and color copies in native punctual units](../packages/fourjs/tests/light-copy-r187.test.mjs)                                                                    |
| `LightProbe`                | [All nine RGB harmonic coefficients through JSON](../packages/fourjs/tests/three-object-light-json.test.mjs)                                                                            |
| `LightProbeNode`            | [Compares nine intensity-scaled SH coefficients with diffuse convolution weights.](../packages/fourjs/tests/r187-light-packets.test.mjs)                                                |
| `LightShadow`               | [Filter radius, blur samples and map type in copies and documents](../packages/fourjs/tests/light-copy-r187.test.mjs)                                                                   |
| `Lighting`                  | [Compares empty and ordered point-light membership from the lighting factory. Scene cache lifetime is separate.](../packages/render/tests/r187-renderer-nodes.test.mjs)                 |
| `LightingModel`             | [Compares direct and indirect hook order with zero and two lights.](../packages/fourjs/tests/r187-light-packets.test.mjs)                                                               |
| `Line`                      | [Connected indices and shared geometry on reload](../packages/fourjs/tests/three-object-draw-json.test.mjs)                                                                             |
| `Line3`                     | [Closest points between segments](../packages/math/tests/line3.test.ts)                                                                                                                 |
| `LineBasicMaterial`         | [Imports r187 linear line tint and transparent opacity.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                         |
| `LineBasicNodeMaterial`     | [Checks constant color and opacity overrides and rejects unsupported graph inputs.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                              |
| `LineCurve`                 | [Explicit and implicit line segments preserve endpoints and connectivity through path serialization.](../packages/geometry/tests/three-path-writer.test.mjs)                            |
| `LineCurve3`                | [Linear sections with unequal durations match r187 cumulative lengths including the closing edge.](../packages/motion/tests/arc-length-path.test.ts)                                    |
| `LineDashedMaterial`        | [Checks authored dash length, gap and distance scale alongside tint and opacity.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                |
| `LineDashedNodeMaterial`    | [Checks constant dash, gap and scale inputs in addition to surface tint and opacity.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                            |
| `LineLoop`                  | [Closed-line type and shared index buffer on reload](../packages/fourjs/tests/three-object-draw-json.test.mjs)                                                                          |
| `LineSegments`              | [Independent segments and partial strip expansion](../packages/fourjs/tests/three-object-draw-json.test.mjs)                                                                            |
| `LinearFilter`              | [Sampler round trips against r187 texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                          |
| `LinearInterpolant`         | [Five-channel samples](../packages/animation/tests/packed-interpolant.test.mjs)                                                                                                         |
| `LinearMipMapLinearFilter`  | [Legacy mip filter round trip against the current r187 filter ID.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                             |
| `LinearMipMapNearestFilter` | [Legacy mip filter round trip against the current r187 filter ID.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                             |
| `LinearMipmapLinearFilter`  | [Sampler round trips against r187 texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                          |
| `LinearMipmapNearestFilter` | [Sampler round trips against r187 texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                          |
| `LinearSRGBColorSpace`      | [Transfer selection and working-space channel conversion below zero, at the sRGB threshold and above one.](../packages/math/tests/three-transfer-constants.test.mjs)                    |
| `LinearTransfer`            | [Transfer selection and working-space channel conversion below zero, at the sRGB threshold and above one.](../packages/math/tests/three-transfer-constants.test.mjs)                    |
| `Loader`                    | [Base loadAsync resolves text and rejects failed requests like managed loading.](../packages/assets/tests/loader-contracts-r187.test.mjs)                                               |
| `LoaderUtils`               | [Hosted base directories, absolute references and significant repeated path separators.](../packages/assets/tests/asset-uri.test.mjs)                                                   |
| `LoadingManager`            | [Start, progress, error and completion ordering across overlapping requests.](../packages/assets/tests/loading-manager-lifecycle.test.mjs)                                              |
| `LoopOnce`                  | [Forward action poses and pause state across loop boundaries with normal and additive blending.](../packages/animation/tests/three-action-constants.test.mjs)                           |
| `LoopPingPong`              | [Forward ping-pong poses. Native clamping holds the third endpoint while r187 samples the opposite endpoint for one tick.](../packages/animation/tests/three-action-constants.test.mjs) |
| `LoopRepeat`                | [Forward action poses and pause state across loop boundaries with normal and additive blending.](../packages/animation/tests/three-action-constants.test.mjs)                           |

### Comparisons — M

| Export                     | Assertion                                                                                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MOUSE`                    | [Camera pose and target after remapped pointer gestures against OrbitControls.](../packages/fourjs/tests/orbit-gesture-reference.test.mjs)                                                                         |
| `Material`                 | [Compares default and changed coverage, visibility, depth, override and color-write state.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                 |
| `MaterialLoader`           | [Basic material opacity, linear RGB and externally resolved map identity.](../packages/fourjs/tests/three-material.test.ts)                                                                                        |
| `MathUtils`                | [Angles and power-of-two rounding](../packages/math/tests/math-utils.test.ts)                                                                                                                                      |
| `Matrix2`                  | [Element order and identity](../packages/math/tests/matrix2.test.ts)                                                                                                                                               |
| `Matrix3`                  | [In-place products](../packages/math/tests/three-alias-boundaries.test.mjs)                                                                                                                                        |
| `Matrix4`                  | [In-place products](../packages/math/tests/three-alias-boundaries.test.mjs)                                                                                                                                        |
| `MaxEquation`              | [RGB and independent alpha blend operations in WebGPU descriptors. Min and max use unit factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                         |
| `Mesh`                     | [Imported world matrices with pivot and shear](../packages/fourjs/tests/three-object.test.ts)                                                                                                                      |
| `MeshBasicMaterial`        | [Checks linear tint, opacity and common render flags from producer JSON.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                   |
| `MeshBasicNodeMaterial`    | [Checks fallback linear color and evaluates mapped color, alpha and baked light.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                           |
| `MeshDepthMaterial`        | [Checks the opacity rule for all four depth packing modes and rejects unknown modes.](../packages/fourjs/tests/three-material.test.ts)                                                                             |
| `MeshDistanceMaterial`     | [Imports the distance graph with a supplied point-light position and near/far range.](../packages/fourjs/tests/three-material.test.ts)                                                                             |
| `MeshLambertMaterial`      | [Checks diffuse and emissive graph values from the r187 Lambert producer.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                  |
| `MeshLambertNodeMaterial`  | [Compares diffuse and emission uniforms and the Lambert lighting switch.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                   |
| `MeshMatcapMaterial`       | [Checks the linear tint uniform for the untextured matcap fallback.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                        |
| `MeshMatcapNodeMaterial`   | [Compares authored tint with the untextured node graph uniform.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                            |
| `MeshNormalMaterial`       | [Compares vertex-normal selection on smooth and flat surfaces with transparent opacity.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                    |
| `MeshNormalNodeMaterial`   | [Checks geometric versus vertex normals and transparent opacity.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                           |
| `MeshPhongMaterial`        | [Compares imported diffuse, emission and specular exponent.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                                |
| `MeshPhongNodeMaterial`    | [Compares emission, gloss exponent and specular graph selection.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                           |
| `MeshPhysicalMaterial`     | [Object JSON round trip preserves untextured physical factors, sheen and HDR emission. Mapped materials need caller-provided records.](../packages/fourjs/tests/r187-physical-export.test.mjs)                     |
| `MeshPhysicalNodeMaterial` | [Checks constant physical inputs including IOR, coating, iridescence and transmission.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                     |
| `MeshSSSNodeMaterial`      | [Compares thickness tint and five thickness defaults on the native Blinn–Phong scattering graph.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                           |
| `MeshStandardMaterial`     | [Checks linear color, roughness, metalness and opacity from standard JSON.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                 |
| `MeshStandardNodeMaterial` | [Checks shared constant opacity, emission, roughness and metalness overrides.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                              |
| `MeshToonMaterial`         | [Compares linear base color and transparent opacity in the toon pipeline.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                  |
| `MeshToonNodeMaterial`     | [Checks the producer tint and opacity without a custom shading graph.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                      |
| `MinEquation`              | [RGB and independent alpha blend operations in WebGPU descriptors. Min and max use unit factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                         |
| `MirroredRepeatWrapping`   | [Sampler round trips against r187 texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                                                     |
| `MixOperation`             | [Lambert and Phong imports match r187 shader selection for mixing toward environment RGB and preserve reflectivity.](../packages/fourjs/tests/three-material-modes.test.mjs)                                       |
| `MultiplyBlending`         | [Compares r187 WebGL and WebGPU factors and premultiplied basic-material output with live opacity, sampled alpha and destination alpha preserved.](../packages/fourjs/tests/three-premultiplied-blending.test.mjs) |
| `MultiplyOperation`        | [Lambert and Phong imports match r187 shader selection for multiplication by environment RGB before mixing and preserve reflectivity.](../packages/fourjs/tests/three-material-modes.test.mjs)                     |

### Comparisons — N

| Export                       | Assertion                                                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NearestFilter`              | [Sampler round trips against r187 texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                          |
| `NearestMipMapLinearFilter`  | [Legacy mip filter round trip against the current r187 filter ID.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                             |
| `NearestMipMapNearestFilter` | [Legacy mip filter round trip against the current r187 filter ID.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                             |
| `NearestMipmapLinearFilter`  | [Sampler round trips against r187 texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                          |
| `NearestMipmapNearestFilter` | [Sampler round trips against r187 texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                          |
| `NeverCompare`               | [Planar and cube shadow graphs emit `constant zero` for the r187 nearest comparison sampler predicate.](../packages/materials/tests/shader-depth-compare-r187.test.mjs)                 |
| `NeverDepth`                 | [Imported depth predicates against the r187 WebGPU pipeline descriptor.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                       |
| `NeverStencilFunc`           | [Front and back stencil predicates from imported r187 state.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                  |
| `NoBlending`                 | [Opaque draws disable blending. Transparent materials retain list selection and use one/zero factors to replace all channels.](../packages/fourjs/tests/three-state-constants.test.mjs) |
| `NoColorSpace`               | [Preservation of the empty color space tag in texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                              |
| `NodeAttribute`              | [Checks custom vertex attribute rate, name, type and backend declarations.](../packages/fourjs/tests/shader-build-descriptors.test.mjs)                                                 |
| `NodeBuilder`                | [Compares fragment reuse and isolated construction with the r187 per-node data cache.](../packages/materials/tests/shader-fragment-scope.test.mjs)                                      |
| `NodeCache`                  | [Checks ancestor lookup and branch-local bindings across nested cache scopes.](../packages/materials/tests/shader-fragment-scope.test.mjs)                                              |
| `NodeFrame`                  | [Checks elapsed time, delta and update phases at each frequency across two materials.](../packages/render/tests/shader-update.test.mjs)                                                 |
| `NodeFunctionInput`          | [Compares parsed GLSL and WGSL parameter order, names and types.](../packages/fourjs/tests/shader-build-descriptors.test.mjs)                                                           |
| `NodeMaterialInstance`       | [Compares independent updates on two materials sharing one compiled graph definition.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                           |
| `NodeMaterialLoader`         | [Links an opacity node by UUID and compares its scalar value on a transparent basic material.](../packages/fourjs/tests/three-shader-node.test.mjs)                                     |
| `NodeUniform`                | [Checks deduplication, declarations and updated float values on both backend paths.](../packages/fourjs/tests/shader-build-descriptors.test.mjs)                                        |
| `NodeVar`                    | [Compares typed local declarations before and after graph reassignment.](../packages/fourjs/tests/shader-build-descriptors.test.mjs)                                                    |
| `NodeVarying`                | [Checks smooth floats and flat integer interpolation in emitted GLSL and WGSL.](../packages/fourjs/tests/shader-build-descriptors.test.mjs)                                             |
| `NormalAnimationBlendMode`   | [Forward action poses and pause state across loop boundaries with normal and additive blending.](../packages/animation/tests/three-action-constants.test.mjs)                           |
| `NormalBlending`             | [Transparent straight-alpha WebGPU blend descriptor after JSON import.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                        |
| `NotEqualCompare`            | [Planar and cube shadow graphs emit `reference != stored` for the r187 nearest comparison sampler predicate.](../packages/materials/tests/shader-depth-compare-r187.test.mjs)           |
| `NotEqualDepth`              | [Imported depth predicates against the r187 WebGPU pipeline descriptor.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                       |
| `NotEqualStencilFunc`        | [Front and back stencil predicates from imported r187 state.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                  |
| `NumberKeyframeTrack`        | [Scalar and Hermite samples](../packages/animation/tests/three-clip-writing.test.mjs)                                                                                                   |

### Comparisons — O

| Export                        | Assertion                                                                                                                                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Object3D`                    | [Traversal and parent order after reparenting and removing a subtree.](../packages/scene/tests/hierarchy-r187.test.mjs)                                                                      |
| `ObjectLoader`                | [Perspective and orthographic camera projection, tiles and serialized layer masks.](../packages/fourjs/tests/three-object-camera-json.test.mjs)                                              |
| `ObjectSpaceNormalMap`        | [The imported object-space normal graph omits the tangent scale uniform and base normal attribute, matching the r187 shader branch.](../packages/fourjs/tests/three-material-modes.test.mjs) |
| `OctahedronGeometry`          | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)                                                                                                    |
| `OneFactor`                   | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                 |
| `OneMinusConstantAlphaFactor` | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                 |
| `OneMinusConstantColorFactor` | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                 |
| `OneMinusDstAlphaFactor`      | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                 |
| `OneMinusDstColorFactor`      | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                 |
| `OneMinusSrcAlphaFactor`      | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                 |
| `OneMinusSrcColorFactor`      | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                 |
| `OrthographicCamera`          | [View offsets and depth conventions](../packages/scene/tests/camera-family-ledger.test.mjs)                                                                                                  |

### Comparisons — P

| Export                  | Assertion                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PCFShadowMap`          | [Compared five shader reads, depth comparisons, screen-coordinate use and mean weight against r187 GLSL with hardware filtering disabled.](../packages/fourjs/tests/r187-shadow-selection.test.mjs) |
| `Path`                  | [Joined line, Bézier and rotated ellipse samples, including repeated endpoints and closure.](../packages/geometry/tests/path-points.test.ts)                                                        |
| `PerspectiveCamera`     | [View offsets and depth conventions](../packages/scene/tests/camera-family-ledger.test.mjs)                                                                                                         |
| `PhongLightingModel`    | [Compares specular enablement with the shininess uniform on Lambert and Phong graphs.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                       |
| `PhysicalLightingModel` | [Checks six physical feature switches including retroreflection and diffuse roughness.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                      |
| `Plane`                 | [Signed point distance](../packages/math/tests/plane-triangle.test.ts)                                                                                                                              |
| `PlaneGeometry`         | [Positions, UVs and winding](../packages/geometry/tests/plane-segments.test.mjs)                                                                                                                    |
| `PlaneHelper`           | [Outline and face coordinates after plane edits](../packages/fourjs/tests/plane-guide.test.mjs)                                                                                                     |
| `PointLight`            | [Point flux and intensity updates](../packages/scene/tests/light-power.test.ts)                                                                                                                     |
| `PointLightHelper`      | [Twelve transformed wire edges and emitter color](../packages/fourjs/tests/point-light-helper.test.mjs)                                                                                             |
| `Points`                | [Point size, attenuation and color on reload](../packages/fourjs/tests/three-object-draw-json.test.mjs)                                                                                             |
| `PointsMaterial`        | [Compares point size, attenuation, linear color and opacity.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                |
| `PointsNodeMaterial`    | [Checks size and color constants on square point sprites. Rotated points are rejected.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                      |
| `PolarGridHelper`       | [Spoke positions and colors after aligning angular origins](../packages/geometry/tests/polar-spokes.test.mjs)                                                                                       |
| `PolyhedronGeometry`    | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)                                                                                                           |
| `PositionalAudio`       | [Parented panner position and positive-Z emitter orientation after rotation.](../packages/fourjs/tests/audio-r187.test.mjs)                                                                         |
| `PostProcessing`        | [Checks successful draw callback order through the deprecated pipeline wrapper.](../packages/render/tests/r187-drawing-pipeline.test.mjs)                                                           |
| `ProjectorLight`        | [Shared map and independent projector aspect on copy](../packages/fourjs/tests/light-copy-r187.test.mjs)                                                                                            |
| `ProjectorLightNode`    | [Checks rectangular spot aspect, penumbra, range and decay updates.](../packages/fourjs/tests/r187-light-packets.test.mjs)                                                                          |
| `PropertyBinding`       | [Indexed paths and node names](../packages/animation/tests/three-binding-ledger.test.mjs)                                                                                                           |
| `PropertyMixer`         | [Weighted accumulation, additive composition, restored baselines and redundant writes.](../packages/animation/tests/property-sample-mixer.test.mjs)                                                 |

### Comparisons — Q

| Export                        | Assertion                                                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `QuadraticBezierCurve`        | [Editable quadratic segment serialization and sampled coordinates at two resolutions.](../packages/geometry/tests/three-path-writer.test.mjs) |
| `QuadraticBezierCurve3`       | [Quadratic trajectory positions and distance-based tangents match the reference curve.](../packages/motion/tests/arc-length-path.test.ts)     |
| `Quaternion`                  | [Subclass cloning](../packages/math/tests/quaternion.test.ts)                                                                                 |
| `QuaternionKeyframeTrack`     | [Rotation samples](../packages/animation/tests/three-clip-writing.test.mjs)                                                                   |
| `QuaternionLinearInterpolant` | [Packed rotation pairs](../packages/animation/tests/packed-interpolant.test.mjs)                                                              |

### Comparisons — R

| Export                     | Assertion                                                                                                                                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `R11_EAC_Format`           | [Compressed mip byte counts for "eac-r11unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                         |
| `RED_GREEN_RGTC2_Format`   | [Compressed mip byte counts for "bc5-rg-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                         |
| `RED_RGTC1_Format`         | [Compressed mip byte counts for "bc4-r-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                          |
| `RG11_EAC_Format`          | [Compressed mip byte counts for "eac-rg11unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                        |
| `RGBADepthPacking`         | [The imported depth graph writes depth to RGBA with the active channels and opacity selected by the r187 fragment shader.](../packages/fourjs/tests/three-material-modes.test.mjs)                                           |
| `RGBAFormat`               | [Typed texture storage and data format in r187 image round trips.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                                             |
| `RGBAIntegerFormat`        | [Typed texture storage and data format in r187 image round trips.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                                             |
| `RGBA_ASTC_10x10_Format`   | [Compressed mip byte counts for "astc-10x10-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                     |
| `RGBA_ASTC_10x5_Format`    | [Compressed mip byte counts for "astc-10x5-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                      |
| `RGBA_ASTC_10x6_Format`    | [Compressed mip byte counts for "astc-10x6-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                      |
| `RGBA_ASTC_10x8_Format`    | [Compressed mip byte counts for "astc-10x8-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                      |
| `RGBA_ASTC_12x10_Format`   | [Compressed mip byte counts for "astc-12x10-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                     |
| `RGBA_ASTC_12x12_Format`   | [Compressed mip byte counts for "astc-12x12-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                     |
| `RGBA_ASTC_4x4_Format`     | [Compressed mip byte counts for "astc-4x4-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_ASTC_5x4_Format`     | [Compressed mip byte counts for "astc-5x4-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_ASTC_5x5_Format`     | [Compressed mip byte counts for "astc-5x5-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_ASTC_6x5_Format`     | [Compressed mip byte counts for "astc-6x5-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_ASTC_6x6_Format`     | [Compressed mip byte counts for "astc-6x6-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_ASTC_8x5_Format`     | [Compressed mip byte counts for "astc-8x5-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_ASTC_8x6_Format`     | [Compressed mip byte counts for "astc-8x6-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_ASTC_8x8_Format`     | [Compressed mip byte counts for "astc-8x8-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_BPTC_Format`         | [Compressed mip byte counts for "bc7-rgba-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_ETC2_EAC_Format`     | [Compressed mip byte counts for "etc2-rgba8unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                      |
| `RGBA_PVRTC_2BPPV1_Format` | [Host PVR parsing matches r187 RGBA 2 bpp format selection, dimensions and three mip payloads per face for v2 images and v3 cubes. GPU upload is untested.](../packages/assets/tests/pvr.test.ts)                            |
| `RGBA_PVRTC_4BPPV1_Format` | [Host PVR parsing matches r187 RGBA 4 bpp format selection, dimensions and three mip payloads per face for v2 images and v3 cubes. GPU upload is untested.](../packages/assets/tests/pvr.test.ts)                            |
| `RGBA_S3TC_DXT1_Format`    | [Compressed mip byte counts for "bc1-rgba-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_S3TC_DXT3_Format`    | [Compressed mip byte counts for "bc2-rgba-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBA_S3TC_DXT5_Format`    | [Compressed mip byte counts for "bc3-rgba-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGBDepthPacking`          | [The imported depth graph writes depth to RGB with the active channels and opacity selected by the r187 fragment shader.](../packages/fourjs/tests/three-material-modes.test.mjs)                                            |
| `RGBFormat`                | [Imported RGB bytes preserved with an added opaque alpha channel.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                                                                  |
| `RGBIntegerFormat`         | [Signed and unsigned byte RGB image tables through r187 ObjectLoader before and after expansion to RGBA integers with alpha one. Both row orientations are covered.](../packages/fourjs/tests/three-integer-texels.test.mjs) |
| `RGB_BPTC_SIGNED_Format`   | [Compressed mip byte counts for "bc6h-rgb-float" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGB_BPTC_UNSIGNED_Format` | [Compressed mip byte counts for "bc6h-rgb-ufloat" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                      |
| `RGB_ETC1_Format`          | [The DDS reader decodes ETC1 blocks across six faces and three mips. Three texture JSON omits compressed mip data.](../packages/assets/tests/dds.test.ts)                                                                    |
| `RGB_ETC2_Format`          | [Compressed mip byte counts for "etc2-rgb8unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGB_PVRTC_2BPPV1_Format`  | [Host PVR parsing matches r187 RGB 2 bpp format selection, dimensions and three mip payloads per face for v2 images and v3 cubes. GPU upload is untested.](../packages/assets/tests/pvr.test.ts)                             |
| `RGB_PVRTC_4BPPV1_Format`  | [Host PVR parsing matches r187 RGB 4 bpp format selection, dimensions and three mip payloads per face for v2 images and v3 cubes. GPU upload is untested.](../packages/assets/tests/pvr.test.ts)                             |
| `RGB_S3TC_DXT1_Format`     | [Compressed mip byte counts for "bc1-rgba-unorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                       |
| `RGDepthPacking`           | [The imported depth graph writes depth to RG with the active channels and opacity selected by the r187 fragment shader.](../packages/fourjs/tests/three-material-modes.test.mjs)                                             |
| `RGFormat`                 | [Typed texture storage and data format in r187 image round trips.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                                             |
| `RGIntegerFormat`          | [Signed and unsigned byte RG image tables through r187 ObjectLoader before and after expansion to RGBA integers with alpha one. Both row orientations are covered.](../packages/fourjs/tests/three-integer-texels.test.mjs)  |
| `Ray`                      | [Box, sphere, plane and triangle hits](../packages/math/tests/ray.test.ts)                                                                                                                                                   |
| `Raycaster`                | [Indexed and unindexed triangle picks with active draw ranges.](../packages/input/tests/triangle-range-reference.test.mjs)                                                                                                   |
| `RectAreaLight`            | [Area-dependent flux and intensity](../packages/scene/tests/light-power.test.ts)                                                                                                                                             |
| `RectAreaLightNode`        | [Compares radiance and both rotated half-edge vectors.](../packages/fourjs/tests/r187-light-packets.test.mjs)                                                                                                                |
| `RedFormat`                | [Typed texture storage and data format in r187 image round trips.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                                             |
| `RedIntegerFormat`         | [Signed and unsigned byte R image tables through r187 ObjectLoader before and after expansion to RGBA integers with alpha one. Both row orientations are covered.](../packages/fourjs/tests/three-integer-texels.test.mjs)   |
| `RenderPipeline`           | [Compares two successful fullscreen draws and the surrounding callback order with render graph execution.](../packages/render/tests/r187-drawing-pipeline.test.mjs)                                                          |
| `RenderTarget`             | [Cloned dimensions, depth, stencil, samples and distinct attachment ownership.](../packages/render/tests/copy-texture.test.mjs)                                                                                              |
| `RenderTarget3D`           | [Volume dimensions and base slice bounds. No device readback claim.](../packages/render/tests/volume-target-r187.test.mjs)                                                                                                   |
| `Renderer`                 | [Compares common renderer drawing-buffer dimensions after changes to logical size and pixel ratio.](../packages/render-webgpu/tests/r187-storage-images.test.mjs)                                                            |
| `RepeatWrapping`           | [Sampler round trips against r187 texture JSON.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                                                               |
| `ReplaceStencilOp`         | [Imported stencil fail, depth fail and pass operations on both faces.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                                              |
| `ReverseSubtractEquation`  | [RGB and independent alpha blend operations in WebGPU descriptors. Min and max use unit factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                   |
| `RingGeometry`             | [Sweep positions and UVs](../packages/geometry/tests/ring-sweep-reference.test.mjs)                                                                                                                                          |

### Comparisons — S

| Export                          | Assertion                                                                                                                                                                                                               |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SIGNED_R11_EAC_Format`         | [Compressed mip byte counts for "eac-r11snorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                    |
| `SIGNED_RED_GREEN_RGTC2_Format` | [Compressed mip byte counts for "bc5-rg-snorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                    |
| `SIGNED_RED_RGTC1_Format`       | [Compressed mip byte counts for "bc4-r-snorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                     |
| `SIGNED_RG11_EAC_Format`        | [Compressed mip byte counts for "eac-rg11snorm" across five sizes including partial blocks.](../packages/render/tests/three-block-constants.test.mjs)                                                                   |
| `SRGBColorSpace`                | [Transfer selection and working-space channel conversion below zero, at the sRGB threshold and above one.](../packages/math/tests/three-transfer-constants.test.mjs)                                                    |
| `SRGBTransfer`                  | [Transfer selection and working-space channel conversion below zero, at the sRGB threshold and above one.](../packages/math/tests/three-transfer-constants.test.mjs)                                                    |
| `Scene`                         | [Copied fog and sky settings](../packages/fourjs/tests/scene-render-state.test.mjs)                                                                                                                                     |
| `ShadowMaterial`                | [Checks imported shadow tint and opacity on the native receiver.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                                |
| `ShadowNodeMaterial`            | [Checks r187 receiver tint and opacity with the default node inputs.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                            |
| `Shape`                         | [Serialized outline and hole contours survive shape loading, extraction and triangulation.](../packages/geometry/tests/three-path-writer.test.mjs)                                                                      |
| `ShapeGeometry`                 | [Area and groups](../packages/geometry/tests/shape-geometry.test.mjs)                                                                                                                                                   |
| `ShapePath`                     | [Nested contours, holes and area under nonzero and even-odd filling.](../packages/geometry/tests/extract-path-shapes.test.mjs)                                                                                          |
| `ShapeUtils`                    | [Signed contour area and winding for implicit and explicit closure.](../packages/geometry/tests/contour-area.test.mjs)                                                                                                  |
| `ShortType`                     | [Int16Array uploads and scalar type on recorded WebGL named attributes against r187 WebGLAttributes and WebGLUtils. Shader inputs remain floating-point.](../packages/render-webgl/tests/attribute-types-r187.test.mjs) |
| `Skeleton`                      | [Joint order and packed inverse bind matrices](../packages/fourjs/tests/three-object-rigs.test.ts)                                                                                                                      |
| `SkeletonHelper`                | [Posed joint endpoints and link colors](../packages/fourjs/tests/skeleton-guide-colors.test.mjs)                                                                                                                        |
| `SkinnedMesh`                   | [Attached and detached world-space vertex poses](../packages/fourjs/tests/three-object-rigs.test.ts)                                                                                                                    |
| `Source`                        | [Compares extent and update revisions through the deprecated source name. Native code uses a structural source and texture revisions.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                        |
| `Sphere`                        | [Bounding radius](../packages/math/tests/bounds3.test.ts)                                                                                                                                                               |
| `SphereGeometry`                | [Angular patches compare positions, normals, pole UVs, oriented triangles and boundaries.](../packages/geometry/tests/sphere-patch.test.mjs)                                                                            |
| `Spherical`                     | [Radius, azimuth, polar clamping and Cartesian reconstruction at the origin, poles and general positions.](../packages/math/tests/coordinate-reference.test.mjs)                                                        |
| `SphericalHarmonics3`           | [Harmonic basis](../packages/math/tests/three-vector-arithmetic.test.ts)                                                                                                                                                |
| `SplineCurve`                   | [Editable cubic expansion matches uniform spline samples through repeated knots.](../packages/geometry/tests/path-points.test.ts)                                                                                       |
| `SpotLight`                     | [Spot flux and intensity updates](../packages/scene/tests/light-power.test.ts)                                                                                                                                          |
| `SpotLightHelper`               | [Cone and ray positions after range and angle edits](../packages/fourjs/tests/spot-light-helper.test.mjs)                                                                                                               |
| `SpotLightNode`                 | [Compares inner and outer cone cosines, cutoff and decay across updates.](../packages/fourjs/tests/r187-light-packets.test.mjs)                                                                                         |
| `Sprite`                        | [Center, local matrix, layers and material on reload](../packages/fourjs/tests/three-object-draw-json.test.mjs)                                                                                                         |
| `SpriteMaterial`                | [Checks camera-facing sprite rotation, size attenuation, tint and opacity.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                      |
| `SpriteNodeMaterial`            | [Compares constant rotation, color and opacity on a camera-facing sprite.](../packages/fourjs/tests/r187-surface-import.test.mjs)                                                                                       |
| `SrcAlphaFactor`                | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                            |
| `SrcAlphaSaturateFactor`        | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                            |
| `SrcColorFactor`                | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                                            |
| `StandardDrawingPipeline`       | [Compares orthographic culling of translated planes inside, across and outside the horizontal bounds.](../packages/render/tests/r187-drawing-pipeline.test.mjs)                                                         |
| `StandardNodeLibrary`           | [Checks the standard library’s six tone-mapping input signatures against native graph reflection. Material substitution is separate.](../packages/render/tests/r187-renderer-nodes.test.mjs)                            |
| `StaticCopyUsage`               | [WebGL2 bufferData receives STATIC_COPY for authored and imported streams, including new ring allocations.](../packages/render-webgl/tests/geometry-usage-r187.test.mjs)                                                |
| `StaticDrawUsage`               | [WebGL2 bufferData receives STATIC_DRAW for authored and imported streams, including new ring allocations.](../packages/render-webgl/tests/geometry-usage-r187.test.mjs)                                                |
| `StaticReadUsage`               | [WebGL2 bufferData receives STATIC_READ for authored and imported streams, including new ring allocations.](../packages/render-webgl/tests/geometry-usage-r187.test.mjs)                                                |
| `StereoCamera`                  | [Per-eye projection](../packages/scene/tests/camera-family-ledger.test.mjs)                                                                                                                                             |
| `Storage3DTexture`              | [Compares the resized volume extent and checks mip-specific storage views and shrinking slice readback on a recording device.](../packages/render-webgpu/tests/r187-storage-images.test.mjs)                            |
| `StorageArrayTexture`           | [Compares resized array extent and checks fixed layer counts across mips, compute views, allocation size and slice readback on a recording device.](../packages/render-webgpu/tests/r187-storage-images.test.mjs)       |
| `StorageTexture`                | [Compares 2D storage extent after resize and checks single-mip binding and readback layout on a recording device.](../packages/render-webgpu/tests/r187-storage-images.test.mjs)                                        |
| `StreamCopyUsage`               | [WebGL2 bufferData receives STREAM_COPY for authored and imported streams, including new ring allocations.](../packages/render-webgl/tests/geometry-usage-r187.test.mjs)                                                |
| `StreamDrawUsage`               | [WebGL2 bufferData receives STREAM_DRAW for authored and imported streams, including new ring allocations.](../packages/render-webgl/tests/geometry-usage-r187.test.mjs)                                                |
| `StreamReadUsage`               | [WebGL2 bufferData receives STREAM_READ for authored and imported streams, including new ring allocations.](../packages/render-webgl/tests/geometry-usage-r187.test.mjs)                                                |
| `StringKeyframeTrack`           | [Discrete names](../packages/animation/tests/three-clip-writing.test.mjs)                                                                                                                                               |
| `SubtractEquation`              | [RGB and independent alpha blend operations in WebGPU descriptors. Min and max use unit factors.](../packages/fourjs/tests/three-state-constants.test.mjs)                                                              |
| `SubtractiveBlending`           | [Checks both backend descriptors and inverse-source modulation of the destination on premultiplied basic graphs, preserving destination alpha.](../packages/fourjs/tests/three-premultiplied-blending.test.mjs)         |
| `setConsoleFunction`            | [Install and clear the callback and return to the host console.](../packages/core/tests/console-r187.test.mjs)                                                                                                          |

### Comparisons — T

| Export                  | Assertion                                                                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TOUCH`                 | [Camera pose and target after remapped pointer gestures against OrbitControls.](../packages/fourjs/tests/orbit-gesture-reference.test.mjs)                                                                   |
| `TSL`                   | [Type and value of five scalar constants through the WebGPU namespace.](../packages/materials/tests/namespace-r187.test.mjs)                                                                                 |
| `TangentSpaceNormalMap` | [Imported tangent-space normals retain vertex normals and both signed scale components selected by the r187 shader.](../packages/fourjs/tests/three-material-modes.test.mjs)                                 |
| `TetrahedronGeometry`   | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)                                                                                                                    |
| `Texture`               | [Compares version changes across true, false and repeated dirty notifications.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                                                                    |
| `TextureLoader`         | [Compares the reference image and flipY setting with native bottom-first RGBA rows.](../packages/fourjs/tests/cube-texture-loader.test.mjs)                                                                  |
| `TextureSource`         | [Compares 3D source extents and update revisions with native texture storage.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                                                                     |
| `TextureUtils`          | [Fill, contain and cover UV transforms before and after portrait and landscape image loads.](../packages/materials/tests/fit-texture-uv.test.ts)                                                             |
| `Timer`                 | [Scaled frame deltas and elapsed time, including zero scale.](../packages/fourjs/tests/core-host-r187.test.mjs)                                                                                              |
| `TimestampQuery`        | [Compared WebGPU render-pass timestamp writes and two mapped durations against r187. Native timing covers the views pass only, excluding compute.](../packages/render-webgpu/tests/r187-timestamps.test.mjs) |
| `TorusGeometry`         | [Signed and zero sweeps compare positions and normals after axis conversion and UVs directly.](../packages/geometry/tests/torus-sweep.test.mjs)                                                              |
| `TorusKnotGeometry`     | [A serialized (3,2) knot checks imported positions, normals, UVs and triangle winding.](../packages/fourjs/tests/three-primitive.test.ts)                                                                    |
| `Triangle`              | [Area and closest points](../packages/math/tests/plane-triangle.test.ts)                                                                                                                                     |
| `TriangleFanDrawMode`   | [Face order and winding for explicit and implicit indices, permitting cyclic vertex rotation.](../packages/core/tests/three-draw-constants.test.mjs)                                                         |
| `TriangleStripDrawMode` | [Face order and winding for explicit and implicit indices, permitting cyclic vertex rotation.](../packages/core/tests/three-draw-constants.test.mjs)                                                         |
| `TrianglesDrawMode`     | [Compared indexed and unindexed triangle order, WebGPU topology and full and partial draw arguments against r187 triangle lists.](../packages/render-webgpu/tests/r187-triangle-draw.test.mjs)               |
| `TubeGeometry`          | [Indices and UVs](../packages/geometry/tests/curve-tube.test.mjs)                                                                                                                                            |

### Comparisons — U

| Export                        | Assertion                                                                                                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `UVMapping`                   | [Texture dimensions and original mapping tag after import and export of r187 images.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                                           |
| `Uint16BufferAttribute`       | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)                                                                                                                               |
| `Uint32BufferAttribute`       | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)                                                                                                                               |
| `Uint8BufferAttribute`        | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)                                                                                                                               |
| `Uint8ClampedBufferAttribute` | [Explicit byte clamping](../packages/geometry/tests/attribute-aliases.test.mjs)                                                                                                                                          |
| `Uniform`                     | [Shared vector edits and independent cloned values.](../packages/materials/tests/uniform-group.test.ts)                                                                                                                  |
| `UniformsGroup`               | [Snapshot isolation after group cloning.](../packages/materials/tests/uniform-group.test.ts)                                                                                                                             |
| `UniformsUtils`               | [Merging typed scalar and vector snapshots gives later declarations precedence and isolates the result from the original values.](../packages/materials/tests/uniform-group.test.ts)                                     |
| `UnsignedByteType`            | [Typed texture storage and data format in r187 image round trips.](../packages/fourjs/tests/three-texture-json-sampler.test.mjs)                                                                                         |
| `UnsignedInt101111Type`       | [Finite packed R11G11B10 words expand exactly to RGBA16F, including subnormal values. Nonfinite encodings are rejected.](../packages/fourjs/tests/three-packed-rgb.test.mjs)                                             |
| `UnsignedInt248Type`          | [WebGPU stencil targets select the same depth24plus-stencil8 format as an r187 unsigned 24/8 depth texture. Packed image import remains unsupported.](../packages/render-webgpu/tests/depth-descriptors-r187.test.mjs)   |
| `UnsignedInt5999Type`         | [RGB9E5 shared-exponent words expand to opaque RGBA16F, preserving subnormal and maximum channels through row flips.](../packages/fourjs/tests/three-packed-rgb.test.mjs)                                                |
| `UnsignedIntType`             | [Ordinary WebGPU targets select the same depth24plus format as an r187 unsigned-int depth texture.](../packages/render-webgpu/tests/depth-descriptors-r187.test.mjs)                                                     |
| `UnsignedShort4444Type`       | [Packed RGBA input footprint, channel expansion and row flips. Native export uses expanded bytes.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                              |
| `UnsignedShort5551Type`       | [Packed RGBA input footprint, channel expansion and row flips. Native export uses expanded bytes.](../packages/fourjs/tests/three-texel-constants.test.mjs)                                                              |
| `UnsignedShortType`           | [Uint16Array uploads and scalar type on recorded WebGL named attributes against r187 WebGLAttributes and WebGLUtils. Shader inputs remain floating-point.](../packages/render-webgl/tests/attribute-types-r187.test.mjs) |

### Comparisons — V

| Export                | Assertion                                                                                                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VSMShadowMap`        | [Compared the typed variance shader’s moment read, hard test direction and variance and bleed-remap constants against r187 GLSL for both depth conventions.](../packages/fourjs/tests/r187-shadow-selection.test.mjs) |
| `Vector2`             | [Scalar arithmetic](../packages/math/tests/three-vector-arithmetic.test.ts)                                                                                                                                           |
| `Vector3`             | [Scalar arithmetic](../packages/math/tests/three-vector-arithmetic.test.ts)                                                                                                                                           |
| `Vector4`             | [Scalar arithmetic](../packages/math/tests/three-vector-arithmetic.test.ts)                                                                                                                                           |
| `VectorKeyframeTrack` | [Cubic positions](../packages/animation/tests/three-clip-writing.test.mjs)                                                                                                                                            |
| `VideoFrameTexture`   | [Checks upload revisions and display dimensions for repeated and resized frames. Native storage copies pixels.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                                             |
| `VideoTexture`        | [Compares readiness polling for consecutive frames with the same playback timestamp.](../packages/render/tests/video-texture-reference.test.mjs)                                                                      |

### Comparisons — W

| Export                   | Assertion                                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WGSLNodeBuilder`        | [Compares WGSL function argument names, types and result against a native shader function.](../packages/fourjs/tests/shader-build-descriptors.test.mjs)                             |
| `WebGL3DRenderTarget`    | [Compares volume attachment extents after changing width, height and slice count.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                                        |
| `WebGLArrayRenderTarget` | [Compares resized array attachment dimensions and layer count against a replacement native source.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                       |
| `WebGLBackend`           | [Compares BC, ASTC and ETC2 extension-based feature discovery with native format availability.](../packages/render-webgl/tests/r187-texture-capabilities.test.mjs)                  |
| `WebGLCapabilities`      | [Compares two reported anisotropy ceilings with the native extension query.](../packages/render-webgl/tests/r187-texture-capabilities.test.mjs)                                     |
| `WebGLCoordinateSystem`  | [Copied camera projections and offsets in both clip-space conventions.](../packages/scene/tests/camera-family-ledger.test.mjs)                                                      |
| `WebGLCubeRenderTarget`  | [Checks the six-face RGBA8 footprint for two square target sizes.](../packages/render/tests/r187-texture-lifetimes.test.mjs)                                                        |
| `WebGLRenderTarget`      | [Compares color attachment identity, resize invalidation, depth configuration and sample count.](../packages/render/tests/render-target-r187.test.mjs)                              |
| `WebGLUtils`             | [Compares BC7 linear and sRGB enum conversion to the actual recorded upload arguments.](../packages/render-webgl/tests/r187-texture-capabilities.test.mjs)                          |
| `WebGPUBackend`          | [Compares BC, ETC2 and ASTC feature queries with native device format discovery.](../packages/render-webgpu/tests/r187-storage-images.test.mjs)                                     |
| `WebGPUCoordinateSystem` | [Copied camera projections and offsets in both clip-space conventions.](../packages/scene/tests/camera-family-ledger.test.mjs)                                                      |
| `WebGPURenderer`         | [Compares scaled drawing-buffer dimensions before reference device initialization.](../packages/render-webgpu/tests/r187-storage-images.test.mjs)                                   |
| `WebXRController`        | [Compares the world-space ray from a posed controller target space against native node raycasting. Headset tracking is separate.](../packages/fourjs/tests/scene-raycaster.test.ts) |
| `WireframeGeometry`      | [Indexed and unindexed meshes compare wire segment positions and repeated edges.](../packages/geometry/tests/mesh-edges.test.ts)                                                    |
| `WrapAroundEnding`       | [Cubic interpolant samples across all nine pairs of endpoint conditions.](../packages/animation/tests/packed-interpolant.test.mjs)                                                  |
| `warn`                   | [Warnings delivered with details to an installed development handler.](../packages/core/tests/console-r187.test.mjs)                                                                |
| `warnOnce`               | [Repeat suppression with a stable key and message. Native keys are explicit.](../packages/core/tests/console-r187.test.mjs)                                                         |

### Comparisons — Z

| Export                | Assertion                                                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ZeroCurvatureEnding` | [Cubic interpolant samples across all nine pairs of endpoint conditions.](../packages/animation/tests/packed-interpolant.test.mjs)           |
| `ZeroFactor`          | [Custom source blend factor in the WebGPU descriptor, with separate alpha factors.](../packages/fourjs/tests/three-state-constants.test.mjs) |
| `ZeroSlopeEnding`     | [Cubic interpolant samples across all nine pairs of endpoint conditions.](../packages/animation/tests/packed-interpolant.test.mjs)           |
| `ZeroStencilOp`       | [Imported stencil fail, depth fail and pass operations on both faces.](../packages/fourjs/tests/three-state-constants.test.mjs)              |

## Other evidence and limits

These entries receive no package comparison credit. **Browser** links a browser fixture. **Excluded** identifies an upstream implementation detail or a feature outside the native contract. **Divergence** identifies different results on a shared input.

### Other evidence — A

| Type    | Export                  | Scope                                                                                                                                                     |
| ------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser | `ACESFilmicToneMapping` | [Typed tone mapping graph and r187 tone mapping node readbacks on swatches with varied exposure.](../tests/browser/fixtures/shader-tone-mapping-page.mjs) |
| Browser | `AgXToneMapping`        | [Typed tone mapping graph and r187 tone mapping node readbacks on swatches with varied exposure.](../tests/browser/fixtures/shader-tone-mapping-page.mjs) |

### Other evidence — C

| Type     | Export              | Scope                                                                                                                                                     |
| -------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser  | `CineonToneMapping` | [Typed tone mapping graph and r187 tone mapping node readbacks on swatches with varied exposure.](../tests/browser/fixtures/shader-tone-mapping-page.mjs) |
| Excluded | `CullFaceFrontBack` | [Material side selection has no mode that culls both faces.](../docs/R187-CONSTANTS.md)                                                                   |
| Excluded | `CustomToneMapping` | [No custom callback in the native tone mapping operator set.](../docs/R187-CONSTANTS.md)                                                                  |

### Other evidence — G

| Type     | Export  | Scope                                                                                            |
| -------- | ------- | ------------------------------------------------------------------------------------------------ |
| Excluded | `GLSL1` | [WebGL 2 compiles generated ES 3.00 shaders. No GLSL ES 1.00 switch.](../docs/R187-CONSTANTS.md) |

### Other evidence — I

| Type    | Export                           | Scope                                                                                                                                                               |
| ------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser | `IndirectStorageBufferAttribute` | [Compares GPU-written dispatch counts by reading back the consumer output for five grids including zero work.](../tests/browser/fixtures/indirect-compute-page.mjs) |

### Other evidence — L

| Type    | Export              | Scope                                                                                                                                                     |
| ------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser | `Line2NodeMaterial` | [Compares four-pixel ribbon coverage, round caps, tint and opacity overrides.](../tests/browser/fixtures/node-wide-line-page.mjs)                         |
| Browser | `LinearToneMapping` | [Typed tone mapping graph and r187 tone mapping node readbacks on swatches with varied exposure.](../tests/browser/fixtures/shader-tone-mapping-page.mjs) |

### Other evidence — M

| Type     | Export             | Scope                                                                                          |
| -------- | ------------------ | ---------------------------------------------------------------------------------------------- |
| Excluded | `MaterialBlending` | [No material-driven blend sentinel in the public blend mode union.](../docs/R187-CONSTANTS.md) |

### Other evidence — N

| Type       | Export               | Scope                                                                                                                                                                      |
| ---------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser    | `NeutralToneMapping` | [Typed tone mapping graph and r187 tone mapping node readbacks on swatches with varied exposure.](../tests/browser/fixtures/shader-tone-mapping-page.mjs)                  |
| Browser    | `NoNormalPacking`    | [RGB tangent normal readbacks on front and double-sided materials against r187 NormalMapNode.](../tests/browser/fixtures/shader-bump-normal-page.mjs)                      |
| Browser    | `NoToneMapping`      | [Typed tone mapping graph and r187 tone mapping node readbacks on swatches with varied exposure.](../tests/browser/fixtures/shader-tone-mapping-page.mjs)                  |
| Browser    | `NodeCode`           | [Checks r187 emitted helper records against typed graph pixel output. Raw source passthrough stays excluded.](../tests/browser/fixtures/shader-code-portion-page.mjs)      |
| Divergence | `NodeLoader`         | [r187 fails assigning a read-only UUID. Native parsing restores the serialized scalar uniform.](../packages/fourjs/tests/three-shader-node.test.mjs)                       |
| Divergence | `NodeObjectLoader`   | [r187 rejects shared matcap graph UUID assignment. Native round trips preserve shared identities and updated values.](../packages/fourjs/tests/three-shader-node.test.mjs) |
| Browser    | `NormalGAPacking`    | [Tangent normal readbacks against r187 after channel selection, positive Z reconstruction and XY scaling.](../tests/browser/fixtures/shader-bump-normal-page.mjs)          |
| Browser    | `NormalRGPacking`    | [Tangent normal readbacks against r187 after channel selection, positive Z reconstruction and XY scaling.](../tests/browser/fixtures/shader-bump-normal-page.mjs)          |

### Other evidence — P

| Type     | Export             | Scope                                                                                                                                      |
| -------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Excluded | `PCFSoftShadowMap` | [r187 redirects the removed selector to PCF. Native graphs offer the PCF filter without a deprecated selector.](../docs/R187-CONSTANTS.md) |

### Other evidence — R

| Type     | Export                    | Scope                                                                                                                                                                                |
| -------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Excluded | `REVISION`                | [Upstream version marker. fourJS packages use independent package versions.](../docs/R187-CONSTANTS.md)                                                                              |
| Excluded | `RawShaderMaterial`       | [RFC 0012 excludes arbitrary raw GLSL. The offline transpiler accepts a bounded subset.](../docs/rfcs/0012-shader-source-compatibility.md)                                           |
| Browser  | `ReadbackBuffer`          | [Compares two mapped ranges, handle reuse, busy rejection and release of borrowed storage.](../tests/browser/fixtures/compute-readback-page.mjs)                                     |
| Browser  | `ReinhardToneMapping`     | [Typed tone mapping graph and r187 tone mapping node readbacks on swatches with varied exposure.](../tests/browser/fixtures/shader-tone-mapping-page.mjs)                            |
| Excluded | `RenderObjectRefreshType` | [r187 uses none, shared and full refresh decisions in NodeMaterialObserver. Native renderer caches have no corresponding render-object refresh protocol.](../docs/R187-CONSTANTS.md) |

### Other evidence — S

| Type     | Export           | Scope                                                                                                                                               |
| -------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Excluded | `ShaderChunk`    | [RFC 0012 keeps raw chunk inclusion outside typed material graphs.](../docs/R187-LEGACY-UTILS.md)                                                   |
| Excluded | `ShaderLib`      | [Native materials compile typed graphs without a mutable GLSL program table.](../docs/R187-LEGACY-UTILS.md)                                         |
| Excluded | `ShaderMaterial` | [RFC 0012 excludes runtime GLSL programs and chunk includes. Native authoring uses typed graphs.](../docs/rfcs/0012-shader-source-compatibility.md) |

### Other evidence — T

| Type    | Export     | Scope                                                                                                                                            |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Browser | `TempNode` | [Checks per-stage use counts and readback for reused, split and interpolated samples.](../tests/browser/fixtures/shared-shader-samples-page.mjs) |

### Other evidence — U

| Type     | Export        | Scope                                                                                                                                              |
| -------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Excluded | `UniformsLib` | [Materials declare typed uniform descriptors per material. Shared uniform template tables are outside the contract.](../docs/R187-LEGACY-UTILS.md) |

### Other evidence — V

| Type    | Export               | Scope                                                                                                                                        |
| ------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser | `VolumeNodeMaterial` | [Compares emission marching at varying step counts, density, tint and transforms.](../tests/browser/fixtures/volume-sampling-graph-page.mjs) |

### Other evidence — W

| Type    | Export          | Scope                                                                                                                                             |
| ------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser | `WebGLRenderer` | [Compares point UV pixel readback for three point sizes and offsets with the WebGL renderer.](../tests/browser/fixtures/shader-point-uv-page.mjs) |

## Family and route inventory

Group names follow the declaring module in r187. The operation under each heading is the native comparison target. Each binding has one entry above. A setup call or an inventory reference alone earns no comparison credit.

### Three.TSL.js

Namespace re-export. Its callable bindings belong to the [TSL inventory](R187-TSL-ENTRYPOINT.md).

**three/webgpu (1)** — `TSL`.

### animation

[Clip, track and mixer playback](guides/three-animation-functions.md).

**both (14)** — `AnimationAction`, `AnimationClip`, `AnimationMixer`, `AnimationObjectGroup`, `AnimationUtils`, `BooleanKeyframeTrack`, `ColorKeyframeTrack`, `KeyframeTrack`, `NumberKeyframeTrack`, `PropertyBinding`, `PropertyMixer`, `QuaternionKeyframeTrack`, `StringKeyframeTrack`, `VectorKeyframeTrack`.

### audio

[Audio transport, listener and spatial sources](guides/three-audio.md).

**both (5)** — `Audio`, `AudioAnalyser`, `AudioContext`, `AudioListener`, `PositionalAudio`.

### cameras

[View and projection matrices](guides/three-camera-functions.md).

**both (6)** — `ArrayCamera`, `Camera`, `CubeCamera`, `OrthographicCamera`, `PerspectiveCamera`, `StereoCamera`.

### constants.js

The [constant table](R187-CONSTANTS.md) records each value, including aliases and missing equivalents. Checking a source value alone earns no behavioral credit.

**both (211)** — `ACESFilmicToneMapping`, `AddEquation`, `AddOperation`, `AdditiveAnimationBlendMode`, `AdditiveBlending`, `AgXToneMapping`, `AlphaFormat`, `AlwaysCompare`, `AlwaysDepth`, `AlwaysStencilFunc`, `AttachedBindMode`, `BackSide`, `BasicDepthPacking`, `BasicShadowMap`, `ByteType`, `CineonToneMapping`, `ClampToEdgeWrapping`, `Compatibility`, `ConstantAlphaFactor`, `ConstantColorFactor`, `CubeReflectionMapping`, `CubeRefractionMapping`, `CullFaceBack`, `CullFaceFront`, `CullFaceFrontBack`, `CullFaceNone`, `CustomBlending`, `CustomToneMapping`, `DecrementStencilOp`, `DecrementWrapStencilOp`, `DepthFormat`, `DepthStencilFormat`, `DetachedBindMode`, `DoubleSide`, `DstAlphaFactor`, `DstColorFactor`, `DynamicCopyUsage`, `DynamicDrawUsage`, `DynamicReadUsage`, `EqualCompare`, `EqualDepth`, `EqualStencilFunc`, `EquirectangularReflectionMapping`, `EquirectangularRefractionMapping`, `FloatType`, `FrontSide`, `GLSL1`, `GLSL3`, `GreaterCompare`, `GreaterDepth`, `GreaterEqualCompare`, `GreaterEqualDepth`, `GreaterEqualStencilFunc`, `GreaterStencilFunc`, `HalfFloatType`, `IncrementStencilOp`, `IncrementWrapStencilOp`, `IntType`, `InterpolateBezier`, `InterpolateDiscrete`, `InterpolateLinear`, `InterpolateSmooth`, `InterpolationSamplingMode`, `InterpolationSamplingType`, `InvertStencilOp`, `KeepStencilOp`, `LessCompare`, `LessDepth`, `LessEqualCompare`, `LessEqualDepth`, `LessEqualStencilFunc`, `LessStencilFunc`, `LinearFilter`, `LinearMipMapLinearFilter`, `LinearMipMapNearestFilter`, `LinearMipmapLinearFilter`, `LinearMipmapNearestFilter`, `LinearSRGBColorSpace`, `LinearToneMapping`, `LinearTransfer`, `LoopOnce`, `LoopPingPong`, `LoopRepeat`, `MOUSE`, `MaterialBlending`, `MaxEquation`, `MinEquation`, `MirroredRepeatWrapping`, `MixOperation`, `MultiplyBlending`, `MultiplyOperation`, `NearestFilter`, `NearestMipMapLinearFilter`, `NearestMipMapNearestFilter`, `NearestMipmapLinearFilter`, `NearestMipmapNearestFilter`, `NeutralToneMapping`, `NeverCompare`, `NeverDepth`, `NeverStencilFunc`, `NoBlending`, `NoColorSpace`, `NoNormalPacking`, `NoToneMapping`, `NormalAnimationBlendMode`, `NormalBlending`, `NormalGAPacking`, `NormalRGPacking`, `NotEqualCompare`, `NotEqualDepth`, `NotEqualStencilFunc`, `ObjectSpaceNormalMap`, `OneFactor`, `OneMinusConstantAlphaFactor`, `OneMinusConstantColorFactor`, `OneMinusDstAlphaFactor`, `OneMinusDstColorFactor`, `OneMinusSrcAlphaFactor`, `OneMinusSrcColorFactor`, `PCFShadowMap`, `PCFSoftShadowMap`, `R11_EAC_Format`, `RED_GREEN_RGTC2_Format`, `RED_RGTC1_Format`, `REVISION`, `RG11_EAC_Format`, `RGBADepthPacking`, `RGBAFormat`, `RGBAIntegerFormat`, `RGBA_ASTC_10x10_Format`, `RGBA_ASTC_10x5_Format`, `RGBA_ASTC_10x6_Format`, `RGBA_ASTC_10x8_Format`, `RGBA_ASTC_12x10_Format`, `RGBA_ASTC_12x12_Format`, `RGBA_ASTC_4x4_Format`, `RGBA_ASTC_5x4_Format`, `RGBA_ASTC_5x5_Format`, `RGBA_ASTC_6x5_Format`, `RGBA_ASTC_6x6_Format`, `RGBA_ASTC_8x5_Format`, `RGBA_ASTC_8x6_Format`, `RGBA_ASTC_8x8_Format`, `RGBA_BPTC_Format`, `RGBA_ETC2_EAC_Format`, `RGBA_PVRTC_2BPPV1_Format`, `RGBA_PVRTC_4BPPV1_Format`, `RGBA_S3TC_DXT1_Format`, `RGBA_S3TC_DXT3_Format`, `RGBA_S3TC_DXT5_Format`, `RGBDepthPacking`, `RGBFormat`, `RGBIntegerFormat`, `RGB_BPTC_SIGNED_Format`, `RGB_BPTC_UNSIGNED_Format`, `RGB_ETC1_Format`, `RGB_ETC2_Format`, `RGB_PVRTC_2BPPV1_Format`, `RGB_PVRTC_4BPPV1_Format`, `RGB_S3TC_DXT1_Format`, `RGDepthPacking`, `RGFormat`, `RGIntegerFormat`, `RedFormat`, `RedIntegerFormat`, `ReinhardToneMapping`, `RenderObjectRefreshType`, `RepeatWrapping`, `ReplaceStencilOp`, `ReverseSubtractEquation`, `SIGNED_R11_EAC_Format`, `SIGNED_RED_GREEN_RGTC2_Format`, `SIGNED_RED_RGTC1_Format`, `SIGNED_RG11_EAC_Format`, `SRGBColorSpace`, `SRGBTransfer`, `ShortType`, `SrcAlphaFactor`, `SrcAlphaSaturateFactor`, `SrcColorFactor`, `StaticCopyUsage`, `StaticDrawUsage`, `StaticReadUsage`, `StreamCopyUsage`, `StreamDrawUsage`, `StreamReadUsage`, `SubtractEquation`, `SubtractiveBlending`, `TOUCH`, `TangentSpaceNormalMap`, `TimestampQuery`, `TriangleFanDrawMode`, `TriangleStripDrawMode`, `TrianglesDrawMode`, `UVMapping`, `UnsignedByteType`, `UnsignedInt101111Type`, `UnsignedInt248Type`, `UnsignedInt5999Type`, `UnsignedIntType`, `UnsignedShort4444Type`, `UnsignedShort5551Type`, `UnsignedShortType`, `VSMShadowMap`, `WebGLCoordinateSystem`, `WebGPUCoordinateSystem`, `WrapAroundEnding`, `ZeroCurvatureEnding`, `ZeroFactor`, `ZeroSlopeEnding`, `ZeroStencilOp`.

### core

[Geometry attributes, draw state and scene graph operations](guides/three-core-resources.md).

The [attribute comparisons](../packages/geometry/tests/attribute-aliases.test.mjs) cover seven packed array types, binary16 and explicit conversion from a clamped byte array. Native `BufferAttribute` wraps the supplied typed array and uses component writes. Apply clamping before conversion to `Uint8Array` to retain saturation and round-to-even behavior. Passing a clamped array directly is unsupported.

**both (27)** — `BufferAttribute`, `BufferGeometry`, `Clock`, `EventDispatcher`, `Float16BufferAttribute`, `Float32BufferAttribute`, `GLBufferAttribute`, `InstancedBufferAttribute`, `InstancedBufferGeometry`, `InstancedInterleavedBuffer`, `Int16BufferAttribute`, `Int32BufferAttribute`, `Int8BufferAttribute`, `InterleavedBuffer`, `InterleavedBufferAttribute`, `Layers`, `Object3D`, `Raycaster`, `RenderTarget`, `RenderTarget3D`, `Timer`, `Uint16BufferAttribute`, `Uint32BufferAttribute`, `Uint8BufferAttribute`, `Uint8ClampedBufferAttribute`, `Uniform`, `UniformsGroup`.

### extras

[Path sampling, triangulation, controls and image processing](R187-PARITY-STATUS.md#core-source-directories).

**both (20)** — `ArcCurve`, `CatmullRomCurve3`, `Controls`, `CubicBezierCurve`, `CubicBezierCurve3`, `Curve`, `CurvePath`, `DataUtils`, `EllipseCurve`, `ImageUtils`, `LineCurve`, `LineCurve3`, `Path`, `QuadraticBezierCurve`, `QuadraticBezierCurve3`, `Shape`, `ShapePath`, `ShapeUtils`, `SplineCurve`, `TextureUtils`.

### geometries

[Mesh construction and topology](R187-PARITY-STATUS.md#core-geometry-modules).

**both (21)** — `BoxGeometry`, `CapsuleGeometry`, `CircleGeometry`, `ConeGeometry`, `CylinderGeometry`, `DodecahedronGeometry`, `EdgesGeometry`, `ExtrudeGeometry`, `IcosahedronGeometry`, `LatheGeometry`, `OctahedronGeometry`, `PlaneGeometry`, `PolyhedronGeometry`, `RingGeometry`, `ShapeGeometry`, `SphereGeometry`, `TetrahedronGeometry`, `TorusGeometry`, `TorusKnotGeometry`, `TubeGeometry`, `WireframeGeometry`.

### helpers

[Guide geometry and colors](R187-PARITY-STATUS.md#core-source-directories).

**both (13)** — `ArrowHelper`, `AxesHelper`, `Box3Helper`, `BoxHelper`, `CameraHelper`, `DirectionalLightHelper`, `GridHelper`, `HemisphereLightHelper`, `PlaneHelper`, `PointLightHelper`, `PolarGridHelper`, `SkeletonHelper`, `SpotLightHelper`.

### lights

[Light parameters, probes and shadows](guides/three-light-functions.md).

**both (9)** — `AmbientLight`, `DirectionalLight`, `HemisphereLight`, `Light`, `LightProbe`, `LightShadow`, `PointLight`, `RectAreaLight`, `SpotLight`.

**three/webgpu (2)** — `IESSpotLight`, `ProjectorLight`.

### loaders

[Asset decoding and scene import](guides/three-loader-modules.md).

**both (17)** — `AnimationLoader`, `AudioLoader`, `BufferGeometryLoader`, `Cache`, `CompressedTextureLoader`, `CubeTextureLoader`, `DataTextureLoader`, `DefaultLoadingManager`, `FileLoader`, `ImageBitmapLoader`, `ImageLoader`, `Loader`, `LoaderUtils`, `LoadingManager`, `MaterialLoader`, `ObjectLoader`, `TextureLoader`.

**three/webgpu (3)** — `NodeLoader`, `NodeMaterialLoader`, `NodeObjectLoader`.

### materials

[Surface shading and material graphs](R187-MATERIALS.md).

**both (18)** — `LineBasicMaterial`, `LineDashedMaterial`, `Material`, `MeshBasicMaterial`, `MeshDepthMaterial`, `MeshDistanceMaterial`, `MeshLambertMaterial`, `MeshMatcapMaterial`, `MeshNormalMaterial`, `MeshPhongMaterial`, `MeshPhysicalMaterial`, `MeshStandardMaterial`, `MeshToonMaterial`, `PointsMaterial`, `RawShaderMaterial`, `ShaderMaterial`, `ShadowMaterial`, `SpriteMaterial`.

**three/webgpu (17)** — `Line2NodeMaterial`, `LineBasicNodeMaterial`, `LineDashedNodeMaterial`, `MeshBasicNodeMaterial`, `MeshLambertNodeMaterial`, `MeshMatcapNodeMaterial`, `MeshNormalNodeMaterial`, `MeshPhongNodeMaterial`, `MeshPhysicalNodeMaterial`, `MeshSSSNodeMaterial`, `MeshStandardNodeMaterial`, `MeshToonNodeMaterial`, `NodeMaterialInstance`, `PointsNodeMaterial`, `ShadowNodeMaterial`, `SpriteNodeMaterial`, `VolumeNodeMaterial`.

### math

[Vector, matrix, bounds and interpolation operations](guides/three-math-functions.md).

**both (29)** — `BezierInterpolant`, `Box2`, `Box3`, `Color`, `ColorManagement`, `CubicInterpolant`, `Cylindrical`, `DiscreteInterpolant`, `Euler`, `Frustum`, `FrustumArray`, `Interpolant`, `Line3`, `LinearInterpolant`, `MathUtils`, `Matrix2`, `Matrix3`, `Matrix4`, `Plane`, `Quaternion`, `QuaternionLinearInterpolant`, `Ray`, `Sphere`, `Spherical`, `SphericalHarmonics3`, `Triangle`, `Vector2`, `Vector3`, `Vector4`.

### nodes

[Shader graph construction and evaluation](R187-TSL-ENTRYPOINT.md).

**three/webgpu (26)** — `AmbientLightNode`, `BasicEnvironmentNode`, `BasicLightMapNode`, `CubeMapNode`, `DirectionalLightNode`, `EnvironmentNode`, `GLSLNodeParser`, `HemisphereLightNode`, `IESSpotLightNode`, `LightProbeNode`, `LightingModel`, `NodeAttribute`, `NodeBuilder`, `NodeCache`, `NodeCode`, `NodeFrame`, `NodeFunctionInput`, `NodeUniform`, `NodeVar`, `NodeVarying`, `PhongLightingModel`, `PhysicalLightingModel`, `ProjectorLightNode`, `RectAreaLightNode`, `SpotLightNode`, `TempNode`.

### objects

[Renderables, transforms and rigging](guides/three-object-modules.md).

**both (13)** — `BatchedMesh`, `Bone`, `Group`, `InstancedMesh`, `LOD`, `Line`, `LineLoop`, `LineSegments`, `Mesh`, `Points`, `Skeleton`, `SkinnedMesh`, `Sprite`.

**three/webgpu (1)** — `ClippingGroup`.

### renderers

[Render passes, shader assembly, targets and backend resources](R187-PARITY-STATUS.md#core-source-directories).

The [native render target](../packages/render/tests/render-target.test.ts) owns the 2D attachment contract. Cube, array and 3D [texture dimensions](../packages/render/tests/texture-dimensions.test.ts) alone do not establish layered attachment or writable storage equivalence. For `Storage3DTexture` and `StorageArrayTexture`, the relevant comparison is an actual storage write on the chosen backend. `ReadbackBuffer` is compared at the [readback API](../packages/render/tests/gpu-readback.test.ts) boundary.

Backend libraries (`BasicNodeLibrary`, `StandardNodeLibrary`), pipeline classes (`DirectRenderPipeline`, `StandardDrawingPipeline`), `BundleGroup` and `CanvasTarget` describe upstream orchestration. FourJS applications choose backends, render passes and targets through the [renderer and render graph](guides/materials-and-render-graph.md). Internal registry and command caching behavior is outside that contract.

**both (4)** — `WebGL3DRenderTarget`, `WebGLArrayRenderTarget`, `WebGLRenderTarget`, `WebXRController`.

**three (7)** — `ShaderChunk`, `ShaderLib`, `UniformsLib`, `UniformsUtils`, `WebGLCubeRenderTarget`, `WebGLRenderer`, `WebGLUtils`.

**three/webgpu (22)** — `Backend`, `BasicNodeLibrary`, `BundleGroup`, `CanvasTarget`, `DirectRenderPipeline`, `GLSLNodeBuilder`, `IndirectStorageBufferAttribute`, `Lighting`, `PostProcessing`, `ReadbackBuffer`, `RenderPipeline`, `Renderer`, `StandardDrawingPipeline`, `StandardNodeLibrary`, `Storage3DTexture`, `StorageArrayTexture`, `StorageTexture`, `WGSLNodeBuilder`, `WebGLBackend`, `WebGLCapabilities`, `WebGPUBackend`, `WebGPURenderer`.

### scenes

[Scene state and fog](R187-SCENES.md).

**both (3)** — `Fog`, `FogExp2`, `Scene`.

### textures

[Texture source, format and upload behavior](R187-TEXTURES.md).

**both (18)** — `CanvasTexture`, `CompressedArrayTexture`, `CompressedCubeTexture`, `CompressedTexture`, `CubeDepthTexture`, `CubeTexture`, `Data3DTexture`, `DataArrayTexture`, `DataTexture`, `DepthTexture`, `ExternalTexture`, `FramebufferTexture`, `HTMLTexture`, `Source`, `Texture`, `TextureSource`, `VideoFrameTexture`, `VideoTexture`.

### utils.js

The [legacy utility table](R187-LEGACY-UTILS.md) distinguishes browser and diagnostic helpers from public native operations.

**both (6)** — `createCanvasElement`, `error`, `getConsoleFunction`, `setConsoleFunction`, `warn`, `warnOnce`.
