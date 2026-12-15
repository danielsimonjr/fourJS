# r187 exports outside three/tsl

This index covers the 513 names in [the public bundle inventory](R187-PARITY-STATUS.md) after subtracting every TSL spelling. Both means the same binding on `three` and `three/webgpu`. The two route-dependent names `log` and `PMREMGenerator` also occur on TSL, so neither belongs to this subtraction. A shader logarithm says nothing about diagnostic logging, and the two environment generators require separate checks.

## Reviewed comparisons

Each link identifies a differential fixture. Credit applies only to its tested operation. The [score](parity-score.json) guards these names separately from the TSL lower bound.

| Export                        | Assertion                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------- |
| `AnimationAction`             | [Scheduling and pause state](../packages/animation/tests/action-roots.test.mjs)                |
| `AnimationClip`               | [Fractional frame duration](../packages/animation/tests/three-clip-writing.test.mjs)           |
| `AnimationMixer`              | [Independent roots and restoration](../packages/animation/tests/action-roots.test.mjs)         |
| `AnimationUtils`              | [Flattened keyframes](../packages/animation/tests/three-binding-ledger.test.mjs)               |
| `BooleanKeyframeTrack`        | [Discrete visibility](../packages/animation/tests/three-clip-writing.test.mjs)                 |
| `Box2`                        | [Point containment and distance](../packages/math/tests/box2.test.ts)                          |
| `Box3`                        | [Point bounds](../packages/math/tests/bounds3.test.ts)                                         |
| `BoxGeometry`                 | [Segmented face groups](../packages/geometry/tests/segmented-box.test.mjs)                     |
| `CapsuleGeometry`             | [Positions, normals and UVs](../packages/geometry/tests/capsule-body-reference.test.mjs)       |
| `CircleGeometry`              | [Sector geometry](../packages/geometry/tests/circle-sector.test.mjs)                           |
| `Color`                       | [Packed RGB and CSS output](../packages/math/tests/color-scalar-reference.test.ts)             |
| `ColorKeyframeTrack`          | [Stepped RGB values](../packages/animation/tests/three-clip-writing.test.mjs)                  |
| `ConeGeometry`                | [Low-segment draw counts and UVs](../packages/geometry/tests/low-segment-revolutions.test.mjs) |
| `CubicInterpolant`            | [Cubic endpoint modes](../packages/animation/tests/packed-interpolant.test.mjs)                |
| `CylinderGeometry`            | [Low-segment draw counts and UVs](../packages/geometry/tests/low-segment-revolutions.test.mjs) |
| `DiscreteInterpolant`         | [Stepped samples](../packages/animation/tests/packed-interpolant.test.mjs)                     |
| `DodecahedronGeometry`        | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)      |
| `Euler`                       | [Rotation matrix extraction](../packages/math/tests/quaternion.test.ts)                        |
| `ExtrudeGeometry`             | [Bevel positions and groups](../packages/geometry/tests/default-extrusion.test.mjs)            |
| `Float16BufferAttribute`      | [Binary16 values](../packages/geometry/tests/attribute-aliases.test.mjs)                       |
| `Float32BufferAttribute`      | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)     |
| `Fog`                         | [Linear range, cloning and JSON](../packages/render/tests/fog-values.test.mjs)                 |
| `FogExp2`                     | [Density, cloning and JSON](../packages/render/tests/fog-values.test.mjs)                      |
| `IcosahedronGeometry`         | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)      |
| `Int16BufferAttribute`        | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)     |
| `Int32BufferAttribute`        | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)     |
| `Int8BufferAttribute`         | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)     |
| `LatheGeometry`               | [Low-segment draw counts and UVs](../packages/geometry/tests/low-segment-revolutions.test.mjs) |
| `Line3`                       | [Closest points between segments](../packages/math/tests/line3.test.ts)                        |
| `LinearInterpolant`           | [Five-channel samples](../packages/animation/tests/packed-interpolant.test.mjs)                |
| `MathUtils`                   | [Angles and power-of-two rounding](../packages/math/tests/math-utils.test.ts)                  |
| `Matrix2`                     | [Element order and identity](../packages/math/tests/matrix2.test.ts)                           |
| `Matrix3`                     | [In-place products](../packages/math/tests/three-alias-boundaries.test.mjs)                    |
| `Matrix4`                     | [In-place products](../packages/math/tests/three-alias-boundaries.test.mjs)                    |
| `NumberKeyframeTrack`         | [Scalar and Hermite samples](../packages/animation/tests/three-clip-writing.test.mjs)          |
| `OctahedronGeometry`          | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)      |
| `OrthographicCamera`          | [View offsets and depth conventions](../packages/scene/tests/camera-family-ledger.test.mjs)    |
| `PerspectiveCamera`           | [View offsets and depth conventions](../packages/scene/tests/camera-family-ledger.test.mjs)    |
| `Plane`                       | [Signed point distance](../packages/math/tests/plane-triangle.test.ts)                         |
| `PlaneGeometry`               | [Positions, UVs and winding](../packages/geometry/tests/plane-segments.test.mjs)               |
| `PolyhedronGeometry`          | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)      |
| `PropertyBinding`             | [Indexed paths and node names](../packages/animation/tests/three-binding-ledger.test.mjs)      |
| `Quaternion`                  | [Subclass cloning](../packages/math/tests/quaternion.test.ts)                                  |
| `QuaternionKeyframeTrack`     | [Rotation samples](../packages/animation/tests/three-clip-writing.test.mjs)                    |
| `QuaternionLinearInterpolant` | [Packed rotation pairs](../packages/animation/tests/packed-interpolant.test.mjs)               |
| `Ray`                         | [Box, sphere, plane and triangle hits](../packages/math/tests/ray.test.ts)                     |
| `RingGeometry`                | [Sweep positions and UVs](../packages/geometry/tests/ring-sweep-reference.test.mjs)            |
| `Scene`                       | [Copied fog and sky settings](../packages/fourjs/tests/scene-render-state.test.mjs)            |
| `ShapeGeometry`               | [Area and groups](../packages/geometry/tests/shape-geometry.test.mjs)                          |
| `Sphere`                      | [Bounding radius](../packages/math/tests/bounds3.test.ts)                                      |
| `SphericalHarmonics3`         | [Harmonic basis](../packages/math/tests/three-vector-arithmetic.test.ts)                       |
| `StereoCamera`                | [Per-eye projection](../packages/scene/tests/camera-family-ledger.test.mjs)                    |
| `StringKeyframeTrack`         | [Discrete names](../packages/animation/tests/three-clip-writing.test.mjs)                      |
| `TetrahedronGeometry`         | [Face positions, normals and UVs](../packages/geometry/tests/polyhedron-streams.test.mjs)      |
| `Triangle`                    | [Area and closest points](../packages/math/tests/plane-triangle.test.ts)                       |
| `TubeGeometry`                | [Indices and UVs](../packages/geometry/tests/curve-tube.test.mjs)                              |
| `Uint16BufferAttribute`       | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)     |
| `Uint32BufferAttribute`       | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)     |
| `Uint8BufferAttribute`        | [Packed component reads and writes](../packages/geometry/tests/attribute-aliases.test.mjs)     |
| `Uint8ClampedBufferAttribute` | [Explicit byte clamping](../packages/geometry/tests/attribute-aliases.test.mjs)                |
| `Vector2`                     | [Scalar arithmetic](../packages/math/tests/three-vector-arithmetic.test.ts)                    |
| `Vector3`                     | [Scalar arithmetic](../packages/math/tests/three-vector-arithmetic.test.ts)                    |
| `Vector4`                     | [Scalar arithmetic](../packages/math/tests/three-vector-arithmetic.test.ts)                    |
| `VectorKeyframeTrack`         | [Cubic positions](../packages/animation/tests/three-clip-writing.test.mjs)                     |

## Family and route inventory

Group names follow the declaring module in r187. The operation under each heading is the native comparison target. Names absent from the reviewed table are gaps in the evidence map. An unreviewed name may already have native support or appear as setup in a fixture.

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
