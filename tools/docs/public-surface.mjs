// Count names once across the recorded r187 entry points. A class comparison
// covers only the behavior exercised by its fixture, never all of its methods.
import { createHash } from "node:crypto";
import { routes } from "./r187-surface.mjs";

const tsl = routes["three/tsl"];
const names = new Set(
  Object.values(routes).flatMap((bindings) => [...bindings.keys()]),
);
// Keep each reviewed fixture together. A shared test may exercise several
// constructors independently. The public index describes each assertion.
const fixtures = [
  [
    "packages/animation/tests/action-roots.test.mjs",
    ["AnimationAction", "AnimationMixer"],
  ],
  [
    "packages/animation/tests/packed-interpolant.test.mjs",
    [
      "BezierInterpolant",
      "CubicInterpolant",
      "DiscreteInterpolant",
      "Interpolant",
      "LinearInterpolant",
      "QuaternionLinearInterpolant",
      "WrapAroundEnding",
      "ZeroCurvatureEnding",
      "ZeroSlopeEnding",
    ],
  ],
  [
    "packages/animation/tests/property-sample-mixer.test.mjs",
    ["PropertyMixer"],
  ],
  [
    "packages/animation/tests/sampled-window.test.mjs",
    ["InterpolateDiscrete", "InterpolateSmooth"],
  ],
  [
    "packages/animation/tests/three-action-constants.test.mjs",
    [
      "AdditiveAnimationBlendMode",
      "InterpolateLinear",
      "LoopOnce",
      "LoopPingPong",
      "LoopRepeat",
      "NormalAnimationBlendMode",
    ],
  ],
  [
    "packages/animation/tests/three-binding-ledger.test.mjs",
    ["AnimationObjectGroup", "AnimationUtils", "PropertyBinding"],
  ],
  [
    "packages/animation/tests/three-clip-writing.test.mjs",
    [
      "AnimationClip",
      "BooleanKeyframeTrack",
      "ColorKeyframeTrack",
      "KeyframeTrack",
      "NumberKeyframeTrack",
      "QuaternionKeyframeTrack",
      "StringKeyframeTrack",
      "VectorKeyframeTrack",
    ],
  ],
  [
    "packages/animation/tests/three-clip.test.ts",
    ["AnimationLoader", "InterpolateBezier"],
  ],
  ["packages/assets/tests/asset-uri.test.mjs", ["LoaderUtils"]],
  ["packages/assets/tests/dds-blocks.test.mjs", ["CompressedTextureLoader"]],
  ["packages/assets/tests/dds.test.ts", ["RGB_ETC1_Format"]],
  [
    "packages/assets/tests/loader-contracts-r187.test.mjs",
    [
      "Cache",
      "DataTextureLoader",
      "DefaultLoadingManager",
      "ImageBitmapLoader",
      "Loader",
    ],
  ],
  [
    "packages/assets/tests/loading-manager-lifecycle.test.mjs",
    ["LoadingManager"],
  ],
  ["packages/assets/tests/loading-request-options.test.mjs", ["FileLoader"]],
  [
    "packages/assets/tests/pvr.test.ts",
    [
      "RGBA_PVRTC_2BPPV1_Format",
      "RGBA_PVRTC_4BPPV1_Format",
      "RGB_PVRTC_2BPPV1_Format",
      "RGB_PVRTC_4BPPV1_Format",
    ],
  ],
  [
    "packages/core/tests/console-r187.test.mjs",
    ["error", "getConsoleFunction", "setConsoleFunction", "warn", "warnOnce"],
  ],
  ["packages/core/tests/event-membership.test.mjs", ["EventDispatcher"]],
  ["packages/core/tests/float16.test.ts", ["DataUtils"]],
  [
    "packages/core/tests/three-draw-constants.test.mjs",
    ["TriangleFanDrawMode", "TriangleStripDrawMode"],
  ],
  ["packages/fourjs/tests/arrow-guide-reference.test.mjs", ["ArrowHelper"]],
  [
    "packages/fourjs/tests/audio-r187.test.mjs",
    [
      "Audio",
      "AudioAnalyser",
      "AudioContext",
      "AudioListener",
      "AudioLoader",
      "PositionalAudio",
    ],
  ],
  ["packages/fourjs/tests/box-guide.test.mjs", ["Box3Helper", "BoxHelper"]],
  ["packages/fourjs/tests/camera-helper.test.mjs", ["CameraHelper"]],
  [
    "packages/fourjs/tests/core-host-r187.test.mjs",
    ["Clock", "Timer", "createCanvasElement"],
  ],
  [
    "packages/fourjs/tests/cube-texture-loader.test.mjs",
    ["CubeTextureLoader", "ImageLoader", "TextureLoader"],
  ],
  [
    "packages/fourjs/tests/directional-light-helper.test.mjs",
    ["DirectionalLightHelper"],
  ],
  [
    "packages/fourjs/tests/hemisphere-light-helper.test.mjs",
    ["HemisphereLightHelper"],
  ],
  [
    "packages/fourjs/tests/light-copy-r187.test.mjs",
    ["IESSpotLight", "Light", "LightShadow", "ProjectorLight"],
  ],
  [
    "packages/fourjs/tests/orbit-gesture-reference.test.mjs",
    ["MOUSE", "TOUCH"],
  ],
  ["packages/fourjs/tests/plane-guide.test.mjs", ["PlaneHelper"]],
  ["packages/fourjs/tests/point-light-helper.test.mjs", ["PointLightHelper"]],
  ["packages/fourjs/tests/r187-bundle-group.test.mjs", ["BundleGroup"]],
  ["packages/fourjs/tests/r187-depth-comparison.test.mjs", ["Compatibility"]],
  [
    "packages/fourjs/tests/r187-interpolation.test.mjs",
    ["InterpolationSamplingMode", "InterpolationSamplingType"],
  ],
  [
    "packages/fourjs/tests/r187-light-packets.test.mjs",
    [
      "AmbientLightNode",
      "DirectionalLightNode",
      "HemisphereLightNode",
      "IESSpotLightNode",
      "LightProbeNode",
      "LightingModel",
      "ProjectorLightNode",
      "RectAreaLightNode",
      "SpotLightNode",
    ],
  ],
  [
    "packages/fourjs/tests/r187-physical-export.test.mjs",
    ["MeshPhysicalMaterial"],
  ],
  [
    "packages/fourjs/tests/r187-shadow-selection.test.mjs",
    ["BasicShadowMap", "PCFShadowMap", "VSMShadowMap"],
  ],
  [
    "packages/fourjs/tests/r187-surface-import.test.mjs",
    [
      "BasicEnvironmentNode",
      "BasicLightMapNode",
      "CubeMapNode",
      "EnvironmentNode",
      "GLSLNodeParser",
      "LineBasicMaterial",
      "LineBasicNodeMaterial",
      "LineDashedMaterial",
      "LineDashedNodeMaterial",
      "Material",
      "MeshBasicMaterial",
      "MeshBasicNodeMaterial",
      "MeshLambertMaterial",
      "MeshLambertNodeMaterial",
      "MeshMatcapMaterial",
      "MeshMatcapNodeMaterial",
      "MeshNormalMaterial",
      "MeshNormalNodeMaterial",
      "MeshPhongMaterial",
      "MeshPhongNodeMaterial",
      "MeshPhysicalNodeMaterial",
      "MeshSSSNodeMaterial",
      "MeshStandardMaterial",
      "MeshStandardNodeMaterial",
      "MeshToonMaterial",
      "MeshToonNodeMaterial",
      "NodeMaterialInstance",
      "PhongLightingModel",
      "PhysicalLightingModel",
      "PointsMaterial",
      "PointsNodeMaterial",
      "ShadowMaterial",
      "ShadowNodeMaterial",
      "SpriteMaterial",
      "SpriteNodeMaterial",
    ],
  ],
  ["packages/fourjs/tests/scene-raycaster.test.ts", ["WebXRController"]],
  ["packages/fourjs/tests/scene-render-state.test.mjs", ["Scene"]],
  [
    "packages/fourjs/tests/shader-build-descriptors.test.mjs",
    [
      "GLSLNodeBuilder",
      "NodeAttribute",
      "NodeFunctionInput",
      "NodeUniform",
      "NodeVar",
      "NodeVarying",
      "WGSLNodeBuilder",
    ],
  ],
  ["packages/fourjs/tests/skeleton-guide-colors.test.mjs", ["SkeletonHelper"]],
  ["packages/fourjs/tests/spot-light-helper.test.mjs", ["SpotLightHelper"]],
  [
    "packages/fourjs/tests/three-integer-texels.test.mjs",
    ["RGBIntegerFormat", "RGIntegerFormat", "RedIntegerFormat"],
  ],
  ["packages/fourjs/tests/three-lod-writing.test.mjs", ["LOD"]],
  [
    "packages/fourjs/tests/three-material-modes.test.mjs",
    [
      "AddOperation",
      "BasicDepthPacking",
      "MixOperation",
      "MultiplyOperation",
      "ObjectSpaceNormalMap",
      "RGBADepthPacking",
      "RGBDepthPacking",
      "RGDepthPacking",
      "TangentSpaceNormalMap",
    ],
  ],
  [
    "packages/fourjs/tests/three-material.test.ts",
    ["MaterialLoader", "MeshDepthMaterial", "MeshDistanceMaterial"],
  ],
  [
    "packages/fourjs/tests/three-object-batch-json.test.mjs",
    ["BatchedMesh", "InstancedMesh"],
  ],
  ["packages/fourjs/tests/three-object-camera-json.test.mjs", ["ObjectLoader"]],
  [
    "packages/fourjs/tests/three-object-draw-json.test.mjs",
    ["Line", "LineLoop", "LineSegments", "Points", "Sprite"],
  ],
  [
    "packages/fourjs/tests/three-object-light-json.test.mjs",
    ["AmbientLight", "DirectionalLight", "HemisphereLight", "LightProbe"],
  ],
  [
    "packages/fourjs/tests/three-object-rigs.test.ts",
    ["AttachedBindMode", "Bone", "DetachedBindMode", "Skeleton", "SkinnedMesh"],
  ],
  ["packages/fourjs/tests/three-object.test.ts", ["Group", "Mesh"]],
  [
    "packages/fourjs/tests/three-packed-rgb.test.mjs",
    ["AlphaFormat", "UnsignedInt101111Type", "UnsignedInt5999Type"],
  ],
  [
    "packages/fourjs/tests/three-premultiplied-blending.test.mjs",
    ["MultiplyBlending", "SubtractiveBlending"],
  ],
  ["packages/fourjs/tests/three-primitive.test.ts", ["TorusKnotGeometry"]],
  ["packages/fourjs/tests/three-shader-node.test.mjs", ["NodeMaterialLoader"]],
  ["packages/fourjs/tests/three-shape.test.ts", ["ArcCurve"]],
  [
    "packages/fourjs/tests/three-state-constants.test.mjs",
    [
      "AddEquation",
      "AdditiveBlending",
      "AlwaysDepth",
      "AlwaysStencilFunc",
      "BackSide",
      "ConstantAlphaFactor",
      "ConstantColorFactor",
      "CustomBlending",
      "DecrementStencilOp",
      "DecrementWrapStencilOp",
      "DoubleSide",
      "DstAlphaFactor",
      "DstColorFactor",
      "EqualDepth",
      "EqualStencilFunc",
      "FrontSide",
      "GreaterDepth",
      "GreaterEqualDepth",
      "GreaterEqualStencilFunc",
      "GreaterStencilFunc",
      "IncrementStencilOp",
      "IncrementWrapStencilOp",
      "InvertStencilOp",
      "KeepStencilOp",
      "LessDepth",
      "LessEqualDepth",
      "LessEqualStencilFunc",
      "LessStencilFunc",
      "MaxEquation",
      "MinEquation",
      "NeverDepth",
      "NeverStencilFunc",
      "NoBlending",
      "NormalBlending",
      "NotEqualDepth",
      "NotEqualStencilFunc",
      "OneFactor",
      "OneMinusConstantAlphaFactor",
      "OneMinusConstantColorFactor",
      "OneMinusDstAlphaFactor",
      "OneMinusDstColorFactor",
      "OneMinusSrcAlphaFactor",
      "OneMinusSrcColorFactor",
      "ReplaceStencilOp",
      "ReverseSubtractEquation",
      "SrcAlphaFactor",
      "SrcAlphaSaturateFactor",
      "SrcColorFactor",
      "SubtractEquation",
      "ZeroFactor",
      "ZeroStencilOp",
    ],
  ],
  [
    "packages/fourjs/tests/three-texel-constants.test.mjs",
    [
      "CubeReflectionMapping",
      "CubeRefractionMapping",
      "EquirectangularReflectionMapping",
      "EquirectangularRefractionMapping",
      "LinearMipMapLinearFilter",
      "LinearMipMapNearestFilter",
      "NearestMipMapLinearFilter",
      "NearestMipMapNearestFilter",
      "RGBFormat",
      "UVMapping",
      "UnsignedShort4444Type",
      "UnsignedShort5551Type",
    ],
  ],
  [
    "packages/fourjs/tests/three-texture-json-image.test.mjs",
    ["CubeTexture", "DataTexture"],
  ],
  [
    "packages/fourjs/tests/three-texture-json-sampler.test.mjs",
    [
      "ByteType",
      "ClampToEdgeWrapping",
      "FloatType",
      "HalfFloatType",
      "LinearFilter",
      "LinearMipmapLinearFilter",
      "LinearMipmapNearestFilter",
      "MirroredRepeatWrapping",
      "NearestFilter",
      "NearestMipmapLinearFilter",
      "NearestMipmapNearestFilter",
      "NoColorSpace",
      "RGBAFormat",
      "RGBAIntegerFormat",
      "RGFormat",
      "RedFormat",
      "RepeatWrapping",
      "UnsignedByteType",
    ],
  ],
  [
    "packages/geometry/tests/attribute-aliases.test.mjs",
    [
      "Float16BufferAttribute",
      "Float32BufferAttribute",
      "Int16BufferAttribute",
      "Int32BufferAttribute",
      "Int8BufferAttribute",
      "Uint16BufferAttribute",
      "Uint32BufferAttribute",
      "Uint8BufferAttribute",
      "Uint8ClampedBufferAttribute",
    ],
  ],
  [
    "packages/geometry/tests/capsule-body-reference.test.mjs",
    ["CapsuleGeometry"],
  ],
  ["packages/geometry/tests/circle-sector.test.mjs", ["CircleGeometry"]],
  ["packages/geometry/tests/contour-area.test.mjs", ["ShapeUtils"]],
  [
    "packages/geometry/tests/core-attribute-operations.test.ts",
    ["BufferAttribute"],
  ],
  [
    "packages/geometry/tests/core-guide-colors.test.mjs",
    ["AxesHelper", "GridHelper"],
  ],
  ["packages/geometry/tests/curve-tube.test.mjs", ["TubeGeometry"]],
  ["packages/geometry/tests/default-extrusion.test.mjs", ["ExtrudeGeometry"]],
  ["packages/geometry/tests/extract-path-shapes.test.mjs", ["ShapePath"]],
  [
    "packages/geometry/tests/interleaved-stream.test.ts",
    [
      "InstancedInterleavedBuffer",
      "InterleavedBuffer",
      "InterleavedBufferAttribute",
    ],
  ],
  [
    "packages/geometry/tests/low-segment-revolutions.test.mjs",
    ["ConeGeometry", "CylinderGeometry", "LatheGeometry"],
  ],
  [
    "packages/geometry/tests/mesh-edges.test.ts",
    ["EdgesGeometry", "WireframeGeometry"],
  ],
  ["packages/geometry/tests/path-points.test.ts", ["Path", "SplineCurve"]],
  ["packages/geometry/tests/plane-segments.test.mjs", ["PlaneGeometry"]],
  ["packages/geometry/tests/polar-spokes.test.mjs", ["PolarGridHelper"]],
  [
    "packages/geometry/tests/polyhedron-streams.test.mjs",
    [
      "DodecahedronGeometry",
      "IcosahedronGeometry",
      "OctahedronGeometry",
      "PolyhedronGeometry",
      "TetrahedronGeometry",
    ],
  ],
  ["packages/geometry/tests/ring-sweep-reference.test.mjs", ["RingGeometry"]],
  ["packages/geometry/tests/segmented-box.test.mjs", ["BoxGeometry"]],
  ["packages/geometry/tests/shape-geometry.test.mjs", ["ShapeGeometry"]],
  ["packages/geometry/tests/sphere-patch.test.mjs", ["SphereGeometry"]],
  [
    "packages/geometry/tests/three-geometry-json.test.ts",
    ["BufferGeometry", "BufferGeometryLoader", "InstancedBufferAttribute"],
  ],
  [
    "packages/fourjs/tests/compat-instanced-geometry.test.mjs",
    ["InstancedBufferGeometry"],
  ],
  [
    "packages/geometry/tests/three-path-writer.test.mjs",
    [
      "CubicBezierCurve",
      "EllipseCurve",
      "LineCurve",
      "QuadraticBezierCurve",
      "Shape",
    ],
  ],
  ["packages/geometry/tests/torus-sweep.test.mjs", ["TorusGeometry"]],
  ["packages/input/tests/controls-reconnect.test.mjs", ["Controls"]],
  ["packages/input/tests/triangle-range-reference.test.mjs", ["Raycaster"]],
  ["packages/materials/tests/fit-texture-uv.test.ts", ["TextureUtils"]],
  ["packages/materials/tests/namespace-r187.test.mjs", ["TSL"]],
  [
    "packages/materials/tests/shader-depth-compare-r187.test.mjs",
    [
      "AlwaysCompare",
      "EqualCompare",
      "GreaterCompare",
      "GreaterEqualCompare",
      "LessCompare",
      "LessEqualCompare",
      "NeverCompare",
      "NotEqualCompare",
    ],
  ],
  [
    "packages/materials/tests/shader-fragment-scope.test.mjs",
    ["NodeBuilder", "NodeCache"],
  ],
  [
    "packages/materials/tests/uniform-group.test.ts",
    ["Uniform", "UniformsGroup", "UniformsUtils"],
  ],
  ["packages/math/tests/bounds3.test.ts", ["Box3", "Sphere"]],
  ["packages/math/tests/box2.test.ts", ["Box2"]],
  ["packages/math/tests/color-scalar-reference.test.ts", ["Color"]],
  [
    "packages/math/tests/coordinate-reference.test.mjs",
    ["ColorManagement", "Cylindrical", "Frustum", "Spherical"],
  ],
  ["packages/math/tests/line3.test.ts", ["Line3"]],
  ["packages/math/tests/math-utils.test.ts", ["MathUtils"]],
  ["packages/math/tests/matrix2.test.ts", ["Matrix2"]],
  ["packages/math/tests/plane-triangle.test.ts", ["Plane", "Triangle"]],
  ["packages/math/tests/quaternion.test.ts", ["Euler", "Quaternion"]],
  ["packages/math/tests/ray.test.ts", ["Ray"]],
  [
    "packages/math/tests/three-alias-boundaries.test.mjs",
    ["Matrix3", "Matrix4"],
  ],
  [
    "packages/math/tests/three-transfer-constants.test.mjs",
    [
      "LinearSRGBColorSpace",
      "LinearTransfer",
      "SRGBColorSpace",
      "SRGBTransfer",
    ],
  ],
  [
    "packages/math/tests/three-vector-arithmetic.test.ts",
    ["SphericalHarmonics3", "Vector2", "Vector3", "Vector4"],
  ],
  [
    "packages/motion/tests/arc-length-path.test.ts",
    [
      "CatmullRomCurve3",
      "CubicBezierCurve3",
      "Curve",
      "CurvePath",
      "LineCurve3",
      "QuadraticBezierCurve3",
    ],
  ],
  ["packages/render-canvas/tests/linear-image.test.mjs", ["ImageUtils"]],
  [
    "packages/render-webgl/tests/attribute-types-r187.test.mjs",
    ["IntType", "ShortType", "UnsignedShortType"],
  ],
  [
    "packages/render-webgl/tests/external-buffer-attribute.test.ts",
    ["GLBufferAttribute"],
  ],
  [
    "packages/render-webgl/tests/geometry-usage-r187.test.mjs",
    [
      "DynamicCopyUsage",
      "DynamicDrawUsage",
      "DynamicReadUsage",
      "StaticCopyUsage",
      "StaticDrawUsage",
      "StaticReadUsage",
      "StreamCopyUsage",
      "StreamDrawUsage",
      "StreamReadUsage",
    ],
  ],
  [
    "packages/render-webgl/tests/r187-raster-state.test.mjs",
    ["CullFaceBack", "CullFaceFront", "CullFaceNone", "GLSL3"],
  ],
  [
    "packages/render-webgl/tests/r187-texture-capabilities.test.mjs",
    ["WebGLBackend", "WebGLCapabilities", "WebGLUtils"],
  ],
  [
    "packages/render-webgpu/tests/depth-descriptors-r187.test.mjs",
    [
      "DepthFormat",
      "DepthStencilFormat",
      "UnsignedInt248Type",
      "UnsignedIntType",
    ],
  ],
  [
    "packages/render-webgpu/tests/r187-storage-images.test.mjs",
    [
      "Backend",
      "CanvasTarget",
      "CubeDepthTexture",
      "Renderer",
      "Storage3DTexture",
      "StorageArrayTexture",
      "StorageTexture",
      "WebGPUBackend",
      "WebGPURenderer",
    ],
  ],
  ["packages/render-webgpu/tests/r187-timestamps.test.mjs", ["TimestampQuery"]],
  [
    "packages/render-webgpu/tests/r187-triangle-draw.test.mjs",
    ["TrianglesDrawMode"],
  ],
  [
    "packages/render/tests/array-camera-culling.test.mjs",
    ["ArrayCamera", "FrustumArray"],
  ],
  [
    "packages/render/tests/camera-clipping-r187.test.mjs",
    ["Camera", "ClippingGroup", "CubeCamera"],
  ],
  [
    "packages/render/tests/copy-texture.test.mjs",
    ["Data3DTexture", "RenderTarget"],
  ],
  ["packages/render/tests/fog-values.test.mjs", ["Fog", "FogExp2"]],
  [
    "packages/render/tests/r187-drawing-pipeline.test.mjs",
    [
      "DirectRenderPipeline",
      "PostProcessing",
      "RenderPipeline",
      "StandardDrawingPipeline",
    ],
  ],
  [
    "packages/render/tests/r187-renderer-nodes.test.mjs",
    ["BasicNodeLibrary", "Lighting", "StandardNodeLibrary"],
  ],
  [
    "packages/render/tests/r187-texture-lifetimes.test.mjs",
    [
      "CanvasTexture",
      "CompressedArrayTexture",
      "CompressedCubeTexture",
      "CompressedTexture",
      "DataArrayTexture",
      "DepthTexture",
      "ExternalTexture",
      "FramebufferTexture",
      "HTMLTexture",
      "Source",
      "Texture",
      "TextureSource",
      "VideoFrameTexture",
      "WebGL3DRenderTarget",
      "WebGLArrayRenderTarget",
      "WebGLCubeRenderTarget",
    ],
  ],
  ["packages/render/tests/render-target-r187.test.mjs", ["WebGLRenderTarget"]],
  ["packages/render/tests/shader-update.test.mjs", ["NodeFrame"]],
  [
    "packages/render/tests/three-block-constants.test.mjs",
    [
      "R11_EAC_Format",
      "RED_GREEN_RGTC2_Format",
      "RED_RGTC1_Format",
      "RG11_EAC_Format",
      "RGBA_ASTC_10x10_Format",
      "RGBA_ASTC_10x5_Format",
      "RGBA_ASTC_10x6_Format",
      "RGBA_ASTC_10x8_Format",
      "RGBA_ASTC_12x10_Format",
      "RGBA_ASTC_12x12_Format",
      "RGBA_ASTC_4x4_Format",
      "RGBA_ASTC_5x4_Format",
      "RGBA_ASTC_5x5_Format",
      "RGBA_ASTC_6x5_Format",
      "RGBA_ASTC_6x6_Format",
      "RGBA_ASTC_8x5_Format",
      "RGBA_ASTC_8x6_Format",
      "RGBA_ASTC_8x8_Format",
      "RGBA_BPTC_Format",
      "RGBA_ETC2_EAC_Format",
      "RGBA_S3TC_DXT1_Format",
      "RGBA_S3TC_DXT3_Format",
      "RGBA_S3TC_DXT5_Format",
      "RGB_BPTC_SIGNED_Format",
      "RGB_BPTC_UNSIGNED_Format",
      "RGB_ETC2_Format",
      "RGB_S3TC_DXT1_Format",
      "SIGNED_R11_EAC_Format",
      "SIGNED_RED_GREEN_RGTC2_Format",
      "SIGNED_RED_RGTC1_Format",
      "SIGNED_RG11_EAC_Format",
    ],
  ],
  ["packages/render/tests/video-texture-reference.test.mjs", ["VideoTexture"]],
  ["packages/render/tests/volume-target-r187.test.mjs", ["RenderTarget3D"]],
  [
    "packages/scene/tests/camera-family-ledger.test.mjs",
    [
      "OrthographicCamera",
      "PerspectiveCamera",
      "StereoCamera",
      "WebGLCoordinateSystem",
      "WebGPUCoordinateSystem",
    ],
  ],
  ["packages/scene/tests/hierarchy-r187.test.mjs", ["Layers", "Object3D"]],
  [
    "packages/scene/tests/light-power.test.ts",
    ["PointLight", "RectAreaLight", "SpotLight"],
  ],
];
const evidence = {};
for (const [file, bindings] of fixtures) {
  for (const name of bindings) {
    if (Object.hasOwn(evidence, name))
      throw new Error("Duplicate non-TSL comparison for " + name);
    evidence[name] = file;
  }
}

/** Pin the actual spelling and membership of each route, including overlaps. */
export function publicSurface() {
  const bundles = {};
  for (const [route, bindings] of Object.entries(routes)) {
    const keys = [...bindings.keys()];
    bundles[route] = {
      names: keys.length,
      sha256: createHash("sha256").update(JSON.stringify(keys)).digest("hex"),
    };
  }
  return {
    bundles,
    distinctNames: names.size,
    outsideTsl: names.size - tsl.size,
    comparedOutsideTsl: { ...evidence },
  };
}

/**
 * Report invalid credits even when a spelling belongs to more than one route.
 * The evidence callback learns whether the citation is one of the reviewed
 * comparisons above or was added elsewhere.
 */
export function publicSurfaceErrors(surface, credited, hasEvidence) {
  const errors = [];
  const expected = publicSurface();
  if (
    surface?.distinctNames !== 1332 ||
    names.size !== 1332 ||
    surface.outsideTsl !== expected.outsideTsl ||
    JSON.stringify(surface.bundles) !== JSON.stringify(expected.bundles)
  )
    errors.push("Public bundle inventory disagrees with r187");
  for (const name of Object.keys(credited))
    if (!tsl.has(name)) errors.push("Unknown three/tsl credit: " + name);
  if (!surface?.comparedOutsideTsl) errors.push("Missing non-TSL evidence map");
  for (const [name, path] of Object.entries(
    surface?.comparedOutsideTsl ?? {},
  )) {
    if (!names.has(name) || tsl.has(name))
      errors.push("Invalid non-TSL credit: " + name);
    if (
      typeof path !== "string" ||
      !hasEvidence(path, name, path === evidence[name])
    )
      errors.push("Missing comparison evidence for " + name);
  }
  return errors;
}

/** Check recognized calls independently from behavioral credit. */
export function methodCoverageErrors(families, floors) {
  const errors = [];
  for (const [family, minimum] of Object.entries(floors)) {
    const row = families[family];
    if (
      !row ||
      row.ownMethods !== minimum.ownMethods ||
      row.methodsWithSite < minimum.methodsWithSite
    )
      errors.push(
        "Method inventory changed or call coverage regressed in " + family,
      );
  }
  for (const family of Object.keys(families))
    if (!Object.hasOwn(floors, family))
      errors.push("Untracked method family: " + family);
  return errors;
}
