/**
 * Compatibility identifiers shared by the three and three/webgpu aliases.
 * These bindings describe r187 data. Each native API validates the subset
 * it can handle, including texture formats and renderer features.
 */

/** Targeted Three.js revision for the aliases. fourJS has its own package version. */
export const REVISION = "187";

/** Mouse buttons and orbit actions. */
export const MOUSE = {
  LEFT: 0,
  MIDDLE: 1,
  RIGHT: 2,
  ROTATE: 0,
  DOLLY: 1,
  PAN: 2,
} as const;
/** Touch gesture actions. */
export const TOUCH = {
  ROTATE: 0,
  PAN: 1,
  DOLLY_PAN: 2,
  DOLLY_ROTATE: 3,
} as const;

/** Face culling and shadow filter selections. */
export const CullFaceNone = 0,
  CullFaceBack = 1,
  CullFaceFront = 2,
  CullFaceFrontBack = 3;
export const BasicShadowMap = 0,
  PCFShadowMap = 1,
  PCFSoftShadowMap = 2,
  VSMShadowMap = 3;

/** Material blending presets and separate RGB and alpha blend settings. */
export const NoBlending = 0,
  NormalBlending = 1,
  AdditiveBlending = 2,
  SubtractiveBlending = 3,
  MultiplyBlending = 4,
  CustomBlending = 5,
  MaterialBlending = 6;
export const AddEquation = 100,
  SubtractEquation = 101,
  ReverseSubtractEquation = 102,
  MinEquation = 103,
  MaxEquation = 104;
export const ZeroFactor = 200,
  OneFactor = 201,
  SrcColorFactor = 202,
  OneMinusSrcColorFactor = 203,
  SrcAlphaFactor = 204,
  OneMinusSrcAlphaFactor = 205,
  DstAlphaFactor = 206,
  OneMinusDstAlphaFactor = 207,
  DstColorFactor = 208,
  OneMinusDstColorFactor = 209,
  SrcAlphaSaturateFactor = 210,
  ConstantColorFactor = 211,
  OneMinusConstantColorFactor = 212,
  ConstantAlphaFactor = 213,
  OneMinusConstantAlphaFactor = 214;

/** Material depth tests. Depth texture samplers use the separate Compare values. */
export const NeverDepth = 0,
  AlwaysDepth = 1,
  LessDepth = 2,
  LessEqualDepth = 3,
  EqualDepth = 4,
  GreaterEqualDepth = 5,
  GreaterDepth = 6,
  NotEqualDepth = 7;

/** Stencil operations and fragment tests. */
export const ZeroStencilOp = 0,
  KeepStencilOp = 7680,
  ReplaceStencilOp = 7681,
  IncrementStencilOp = 7682,
  DecrementStencilOp = 7683,
  IncrementWrapStencilOp = 34055,
  DecrementWrapStencilOp = 34056,
  InvertStencilOp = 5386;
export const NeverStencilFunc = 512,
  LessStencilFunc = 513,
  EqualStencilFunc = 514,
  LessEqualStencilFunc = 515,
  GreaterStencilFunc = 516,
  NotEqualStencilFunc = 517,
  GreaterEqualStencilFunc = 518,
  AlwaysStencilFunc = 519;

/** Depth sampler comparison functions. */
export const NeverCompare = 512,
  LessCompare = 513,
  EqualCompare = 514,
  LessEqualCompare = 515,
  GreaterCompare = 516,
  NotEqualCompare = 517,
  GreaterEqualCompare = 518,
  AlwaysCompare = 519;

/** Environment map operations and projection types. */
export const MultiplyOperation = 0,
  MixOperation = 1,
  AddOperation = 2;
export {
  CubeReflectionMapping,
  CubeRefractionMapping,
  EquirectangularReflectionMapping,
  EquirectangularRefractionMapping,
} from "./texture.js";

/** Output transforms and color transfer functions. */
export const NoToneMapping = 0,
  LinearToneMapping = 1,
  ReinhardToneMapping = 2,
  CineonToneMapping = 3,
  ACESFilmicToneMapping = 4,
  CustomToneMapping = 5,
  AgXToneMapping = 6,
  NeutralToneMapping = 7;
export const LinearTransfer = "linear",
  SRGBTransfer = "srgb";

/** Depth packing, normal coordinate spaces and channel layouts. */
export const BasicDepthPacking = 3200,
  RGBADepthPacking = 3201,
  RGBDepthPacking = 3202,
  RGDepthPacking = 3203;
export const TangentSpaceNormalMap = 0,
  ObjectSpaceNormalMap = 1;
export const NoNormalPacking = "",
  NormalRGPacking = "rg",
  NormalGAPacking = "ga";

/** Historical capitalizations refer to the active sampler constants. */
export {
  NearestMipmapNearestFilter as NearestMipMapNearestFilter,
  NearestMipmapLinearFilter as NearestMipMapLinearFilter,
  LinearMipmapNearestFilter as LinearMipMapNearestFilter,
  LinearMipmapLinearFilter as LinearMipMapLinearFilter,
} from "./texture.js";

/** Additional texel storage types and channel formats for serialized data. */
export const ByteType = 1010,
  ShortType = 1011,
  UnsignedShortType = 1012,
  IntType = 1013,
  UnsignedIntType = 1014,
  UnsignedShort4444Type = 1017,
  UnsignedShort5551Type = 1018,
  UnsignedInt248Type = 1020,
  UnsignedInt5999Type = 35902,
  UnsignedInt101111Type = 35899;
export { FloatType, HalfFloatType } from "./texture.js";

export const AlphaFormat = 1021,
  DepthFormat = 1026,
  DepthStencilFormat = 1027,
  RedIntegerFormat = 1029,
  RGIntegerFormat = 1031,
  RGBIntegerFormat = 1032,
  RGBAIntegerFormat = 1033;

/** Compressed texture identifiers. Device and loader support varies by format. */
export const RGB_S3TC_DXT1_Format = 33776,
  RGBA_S3TC_DXT1_Format = 33777,
  RGBA_S3TC_DXT3_Format = 33778,
  RGBA_S3TC_DXT5_Format = 33779;
export const RGB_PVRTC_4BPPV1_Format = 35840,
  RGB_PVRTC_2BPPV1_Format = 35841,
  RGBA_PVRTC_4BPPV1_Format = 35842,
  RGBA_PVRTC_2BPPV1_Format = 35843;
export const RGB_ETC1_Format = 36196,
  RGB_ETC2_Format = 37492,
  RGBA_ETC2_EAC_Format = 37496,
  R11_EAC_Format = 37488,
  SIGNED_R11_EAC_Format = 37489,
  RG11_EAC_Format = 37490,
  SIGNED_RG11_EAC_Format = 37491;
export const RGBA_ASTC_4x4_Format = 37808,
  RGBA_ASTC_5x4_Format = 37809,
  RGBA_ASTC_5x5_Format = 37810,
  RGBA_ASTC_6x5_Format = 37811,
  RGBA_ASTC_6x6_Format = 37812,
  RGBA_ASTC_8x5_Format = 37813,
  RGBA_ASTC_8x6_Format = 37814,
  RGBA_ASTC_8x8_Format = 37815,
  RGBA_ASTC_10x5_Format = 37816,
  RGBA_ASTC_10x6_Format = 37817,
  RGBA_ASTC_10x8_Format = 37818,
  RGBA_ASTC_10x10_Format = 37819,
  RGBA_ASTC_12x10_Format = 37820,
  RGBA_ASTC_12x12_Format = 37821;
export const RGBA_BPTC_Format = 36492,
  RGB_BPTC_SIGNED_Format = 36494,
  RGB_BPTC_UNSIGNED_Format = 36495;
export const RED_RGTC1_Format = 36283,
  SIGNED_RED_RGTC1_Format = 36284,
  RED_GREEN_RGTC2_Format = 36285,
  SIGNED_RED_GREEN_RGTC2_Format = 36286;

/** Skeleton binding, key interpolation and curve endpoint modes. */
export const AttachedBindMode = "attached",
  DetachedBindMode = "detached";
export const InterpolateSmooth = 2302,
  InterpolateBezier = 2303;
export const ZeroCurvatureEnding = 2400,
  ZeroSlopeEnding = 2401,
  WrapAroundEnding = 2402;

/** Primitive assembly and buffer allocation hints. */
export const TrianglesDrawMode = 0,
  TriangleStripDrawMode = 1,
  TriangleFanDrawMode = 2;
export const StaticDrawUsage = 35044,
  DynamicDrawUsage = 35048,
  StreamDrawUsage = 35040,
  StaticReadUsage = 35045,
  DynamicReadUsage = 35049,
  StreamReadUsage = 35041,
  StaticCopyUsage = 35046,
  DynamicCopyUsage = 35050,
  StreamCopyUsage = 35042;

/** Shader language version tags and varying interpolation descriptors. */
export const GLSL1 = "100",
  GLSL3 = "300 es";
export const InterpolationSamplingType = {
  PERSPECTIVE: "perspective",
  LINEAR: "linear",
  FLAT: "flat",
} as const;
export const InterpolationSamplingMode = {
  NORMAL: "normal",
  CENTROID: "centroid",
  SAMPLE: "sample",
  FIRST: "first",
  EITHER: "either",
} as const;

/** Renderer query categories, capability keys and refresh levels. */
export const TimestampQuery = { COMPUTE: "compute", RENDER: "render" } as const;
export const Compatibility = {
  TEXTURE_COMPARE: "depthTextureCompare",
} as const;
export const RenderObjectRefreshType = { NONE: 0, SHARED: 1, FULL: 2 } as const;
