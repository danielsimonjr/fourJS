export {
  applyShaderClipping,
  type ShaderClippingOptions,
} from "./shader-clipping.js";
export {
  shaderBumpMap,
  shaderBumpNormal,
  shaderNormalMap,
  type ShaderBumpMapOptions,
  type ShaderNormalMapOptions,
} from "./graph-surface-normal.js";
export {
  shaderDirectionToFaceDirection,
  shaderNegateOnBackSide,
} from "./shader-front-facing.js";
export {
  shaderMeshTangents,
  type ShaderMeshTangentInputs,
} from "./shader-mesh-tangents.js";
export {
  shaderMeshNormals,
  shaderTransformNormal,
  type ShaderMeshNormalInputs,
} from "./shader-mesh-normals.js";
export {
  shaderMeshPositions,
  type ShaderMeshPositionInputs,
} from "./shader-mesh-positions.js";
export {
  shaderVolumeNormal,
  shaderParallaxCorrectNormal,
  shaderBlurredTexture,
} from "./shader-texture-accessors.js";
export {
  shaderBrdfGgx,
  shaderBrdfLambert,
  shaderBrdfSheen,
  shaderDFGLUT,
  shaderDGGX,
  shaderDGGXAnisotropic,
  shaderFSchlick,
  shaderGetGeometryRoughness,
  shaderGetRoughness,
  shaderSchlickToF0,
  shaderVGGXSmithCorrelated,
  shaderVGGXSmithCorrelatedAnisotropic,
  type ShaderBrdfGgxInputs,
} from "./shader-bsdf.js";
export {
  SHADER_VIEWPORT_COLOR_SAMPLER,
  SHADER_VIEWPORT_DEPTH_SAMPLER,
  SHADER_VIEWPORT_SHARED_SAMPLER,
  shaderScreenUv,
  shaderViewportTexture,
  shaderViewportSharedTexture,
  shaderViewportDepthTexture,
  shaderViewportMipTexture,
  shaderViewportOpaqueMipTexture,
} from "./shader-viewport-texture.js";

export const PACKAGE_NAME = "@fourjs/materials";

// §81's materials / shader-node token (RFC 0002): declared here;
// `@fourjs/four`'s `plugins.ts` re-exports the same object.
export { SHADER_OPERATORS } from "./capabilities.js";
export type { ShaderOperatorFactory } from "./shader-operators.js";
export { ShaderOperatorRegistry } from "./shader-operators.js";

export {
  createClassicLightingMaterial,
  shaderPhongShininess,
  shaderBasicEnvironment,
  type ClassicLightingOptions,
  type ClassicLightingInputs,
  type SurfaceLightingModel,
  type LightingSurface,
  type RectAreaLightingFrame,
  type IndirectLightingInputs,
  createSubsurfaceMaterial,
  type SubsurfaceMaterialOptions,
} from "./subsurface-material.js";
export type { LitMaterialOptions } from "./lit-material.js";
export { ShadowMaterial } from "./shadow-material.js";
export { LitMaterial } from "./lit-material.js";
export type {
  BlendMode,
  DepthFunc,
  PolygonOffset,
  MaterialOptions,
  MaterialSide,
} from "./material.js";
export { Material, resolveMaterialSide } from "./material.js";
export type { NodeMaterialOptions } from "./node-material.js";
export { NodeMaterial } from "./node-material.js";
export { cloneNodeMaterial } from "./clone-node-material.js";
export {
  NODE_MATERIAL_REFRESH_UNIFORMS,
  NodeMaterialObserver,
  type NodeMaterialObservation,
} from "./node-material-observer.js";
export {
  ShaderRangeNode,
  shaderRange,
  shaderRangeType,
  type ShaderRangeOptions,
  type ShaderRangeWidth,
} from "./shader-range.js";
export {
  ShaderReferenceNode,
  shaderReference,
  type ShaderReference,
  type ShaderReferenceTarget,
  type ShaderReferenceType,
} from "./shader-reference.js";
export { ShaderStructType, type ShaderStructValue } from "./shader-struct.js";
export {
  ShaderGraphError,
  ShaderStackTrace,
  type ShaderAuthorFrame,
} from "./shader-diagnostics.js";
export { ShaderUniformArray } from "./shader-uniform-array.js";
export {
  shaderPmremLevel,
  shaderPmremTexture,
  type ShaderPmremTextureOptions,
} from "./shader-pmrem.js";
export type {
  ShaderOperand,
  ShaderInputValue,
  ShaderFoldControl,
} from "./node-material-builder.js";
export {
  NodeMaterialBuilder,
  ShaderExpression,
  ShaderVariable,
  ShaderGraphBuilder,
  shaderTypeForWidth,
  ShaderGraphOutput,
} from "./node-material-builder.js";
export type {
  ShaderAttributeName,
  ShaderCustomAttribute,
  ShaderBinaryOp,
  ShaderComparisonOp,
  ShaderTernaryOp,
  ShaderDomain,
  ShaderGraph,
  ShaderGraphAnalysis,
  ShaderInterpolation,
  ShaderNode,
  ShaderNodeId,
  ShaderLightArrayMember,
  ShaderLightMember,
  ShaderLightScalarMember,
  ShaderReflection,
  ShaderStorageElementType,
  ShaderStorageReflection,
  ShaderTextureOffset,
  ShaderTextureReflection,
  ShaderUnaryOp,
  ShaderIntegerType,
  ShaderInputType,
  ShaderPrecision,
  ShaderPackedOp,
  ShaderFloatType,
  ShaderUniformReflection,
  ShaderValueType,
} from "./shader-graph.js";
export {
  MAX_SHADER_GRAPH_NODES,
  MAX_SHADER_GRAPH_DEFINES,
  MAX_SHADER_GRAPH_STORAGE,
  MAX_SHADER_GRAPH_TEXTURES,
  MAX_SHADER_STORAGE_COUNT,
  shaderStorageStride,
  isShaderComparison,
  isShaderIntegerType,
  SHADER_ATTRIBUTE_TYPES,
  SHADER_LIGHT_ARRAY_TYPES,
  SHADER_LIGHT_SCALAR_TYPES,
  SHADER_LIGHT_SLOTS,
  SHADER_POSITIONAL_LIGHT_SLOTS,
  SHADER_VALUE_COMPONENTS,
  shaderColorAttachmentIndex,
  analyzeShaderGraph,
  shaderNodeUseCounts,
  graphForTangentStream,
  forEachShaderNodeReference,
  freezeShaderGraph,
  resolveShaderSelect,
  shaderDefineKey,
  specializeShaderGraph,
} from "./shader-graph.js";
export {
  ShaderStorageBuffer,
  createShaderComponentArray,
} from "./shader-storage.js";
export type {
  ShaderSpriteNodeOverrides,
  SpriteMaterialOptions,
  SpriteTexture,
} from "./sprite-material.js";
export {
  SpriteMaterial,
  shaderSpriteNodeClipPosition,
} from "./sprite-material.js";
export type {
  StencilFunc,
  StencilOp,
  StencilStateOptions,
} from "./stencil-state.js";
export { MAX_STENCIL_VALUE, StencilState } from "./stencil-state.js";
export type { ColorRGB, StandardMaterialOptions } from "./standard-material.js";
export { ToonMaterial, type ToonMaterialOptions } from "./toon-material.js";
export { StandardMaterial } from "./standard-material.js";
export { integerSampleType, shaderTextureValueType } from "./texture.js";
export type {
  MaterialTexture,
  MaterialTextureFilter,
  MaterialTextureMinFilter,
  MaterialTextureWrap,
} from "./texture.js";
export { STANDARD_TEXTURE_SLOTS } from "./texture-uv-transform.js";
export type {
  StandardTextureSlot,
  StandardTextureTransforms,
  TextureUvTransform,
} from "./texture-uv-transform.js";
export type { ColorRGBA, UnlitMaterialOptions } from "./unlit-material.js";
export { UnlitMaterial } from "./unlit-material.js";
export { fitTextureUv } from "./fit-texture-uv.js";
export { mapTextureUv } from "./map-texture-uv.js";
export { liveMaterialCount } from "./resource-memory.js";
export {
  ShaderFragmentScope,
  type ShaderFragmentFactory,
} from "./shader-fragment-scope.js";
export { ShaderSubBuilds } from "./shader-sub-builds.js";
export { ShaderFunction } from "./shader-function.js";
export {
  shaderBool,
  shaderBvec2,
  shaderBvec3,
  shaderBvec4,
  shaderColor,
  shaderConvert,
  shaderDefined,
  shaderElement,
  shaderFloat,
  shaderInt,
  shaderIvec2,
  shaderIvec3,
  shaderIvec4,
  shaderMat2,
  shaderMat3,
  shaderMat4,
  shaderSplit,
  shaderUint,
  shaderUvec2,
  shaderUvec3,
  shaderUvec4,
  shaderVec2,
  shaderVec3,
  shaderVec4,
} from "./shader-constructors.js";
export {
  ShaderIfBuilder,
  ShaderTslStack,
  ShaderTslSwitchBuilder,
  shaderAddMethodChaining,
  shaderAddNodeElement,
  shaderAddNodeElementLog,
  shaderFn,
  shaderGetConstNodeType,
  shaderGetCurrentStack,
  shaderIf,
  shaderIfElseColor,
  shaderNodeArray,
  shaderNodeImmutable,
  shaderNodeObject,
  shaderNodeObjectAssignable,
  shaderNodeObjects,
  shaderNodeProxy,
  shaderNodeProxyAssignable,
  shaderNodeProxyConstructor,
  shaderSetCurrentStack,
  shaderShaderNode,
  shaderStack,
  shaderSwitch,
} from "./shader-tsl-authoring.js";
export type {
  ShaderNodeProxyFactory,
  ShaderNodeProxySettings,
  ShaderTslAuthoringNode,
} from "./shader-tsl-authoring.js";
export {
  type ShaderSwizzleSuffix,
  shaderArrayElementNode,
  shaderConvertNode,
  shaderFlipNode,
  shaderJoinNode,
  shaderMemberNode,
  shaderSetNode,
  shaderSplitNode,
  shaderStorageElementNode,
  shaderSwizzleMethod,
} from "./shader-structural.js";
export type {
  ShaderFunctionDefinition,
  ShaderFunctionInput,
} from "./shader-function.js";
export {
  ShaderEventNode,
  shaderDebugNode,
  shaderEventNode,
  shaderFunctionOverloadingNode,
  shaderLoopNode,
  shaderMaxMipLevelNode,
  shaderRotateNode,
  shaderSampleNode,
} from "./shader-loop-utils.js";
export type {
  ShaderDebugReport,
  ShaderDebugStage,
  ShaderEventType,
  ShaderEventUpdateType,
  ShaderLoopNodeOptions,
} from "./shader-loop-utils.js";
export { ShaderVariantSet } from "./shader-variants.js";
export {
  createShaderSourceMap,
  inspectShaderNode,
} from "./shader-source-map.js";
export type {
  ShaderNodeSnippet,
  ShaderSourceLocation,
  ShaderSourceMap,
} from "./shader-source-map.js";
export {
  HullOutlineMaterial,
  type HullOutlineOptions,
} from "./hull-outline-material.js";
export {
  createMatcapMaterial,
  shaderMatcapUv,
  type MatcapMaterialOptions,
} from "./matcap-material.js";

export {
  customBlending,
  type CustomBlendState,
  type CustomBlendOptions,
  type BlendEquation,
  type BlendFactor,
} from "./custom-blending.js";
export {
  shaderLineDashMask,
  shaderLineDashDistance,
} from "./shader-line-dash.js";
export {
  PointMaterial,
  ShaderPointMaterial,
  shaderPointSpriteClipPosition,
  shaderPointSpriteNodeClipPosition,
  type PointMaterialOptions,
  type ShaderPointNodeOverrides,
} from "./point-material.js";

export type { ShaderInputContext } from "./shader-input-overrides.js";
export {
  mergeShaderInputContexts,
  shaderBuiltinAOContext,
  shaderBuiltinGIContext,
  shaderBuiltinShadowContext,
  overrideShaderInputs,
} from "./shader-input-overrides.js";
export { MaterialUniformGroup } from "./uniform-group.js";

export {
  createToonShaderMaterial,
  isToonShaderMaterial,
  type ToonShaderMaterialOptions,
} from "./toon-shader-material.js";
export { createWoodSampler } from "./wood-field.js";
export {
  woodPresets,
  type WoodSpecies,
  type WoodParameters,
} from "./wood-presets.js";

export {
  createDistanceMaterial,
  type DistanceMaterialOptions,
} from "./distance-material.js";

export {
  createNormalMaterial,
  type NormalMaterialOptions,
} from "./normal-material.js";

export {
  createDepthMaterial,
  type DepthMaterialOptions,
  type DepthPacking,
} from "./depth-material.js";
export { blendShaderColors, type ShaderBlendMode } from "./shader-blend.js";
export {
  shaderLuminance,
  shaderGrayscale,
  shaderSaturation,
  shaderVibrance,
  shaderHue,
  shaderPosterize,
  shaderCdl,
  shaderHsvToRgb,
  shaderRgbToHsv,
  type ShaderCdlOptions,
} from "./shader-color-adjustment.js";
export {
  referenceBlendBurn,
  referenceBlendColor,
  referenceBlendDodge,
  referenceBlendOverlay,
  referenceBlendScreen,
  referenceShaderCdl,
  referenceShaderGrayscale,
  referenceShaderHue,
  referenceShaderLuminance,
  referenceShaderPosterize,
  referenceShaderSaturation,
  referenceShaderVibrance,
  SHADER_DISPLAY_REFERENCE_LUMA,
} from "./shader-display-reference.js";
export {
  shaderTextureBicubic,
  shaderTextureBicubicLevel,
} from "./shader-bicubic.js";
export {
  shaderCotangentFrame,
  shaderParallaxDirection,
  shaderParallaxUv,
  shaderAnisotropicBentNormal,
} from "./shader-tangent-frame.js";
export {
  shaderSrgbToLinear,
  shaderLinearToSrgb,
  shaderConvertColorSpace,
  shaderWorkingLuminanceCoefficients,
  shaderPremultiplyAlpha,
  shaderUnpremultiplyAlpha,
  type ShaderColorSpaceOptions,
} from "./shader-color-space.js";
export { shaderTriangleNoise3d } from "./shader-triangle-noise.js";
export {
  depthSafeShaderUv,
  type DepthSafeShaderUvOptions,
  rotateShaderUv,
  rotateShaderPosition,
  rotateMaterialXVector,
  spherizeShaderUv,
  shaderCoordinateRandom,
  type ShaderRandomVariant,
  spriteSheetShaderUv,
  shaderChecker,
  shaderShapeCircle,
  equirectShaderUv,
  equirectShaderDirection,
  interleavedGradientNoise,
  vogelDiskSample,
} from "./shader-uv.js";
export {
  shaderBillboard,
  type ShaderBillboardOptions,
} from "./shader-billboard.js";
export {
  shaderParabola,
  shaderGain,
  shaderPowerCurve,
  shaderSinc,
} from "./shader-curves.js";

export { shaderScreenNode, type ShaderScreenScope } from "./shader-screen.js";
export {
  shaderScreenPositionFromClip,
  shaderScreenPosition,
  shaderViewPosition,
  shaderNormalFromDepth,
  shaderIsBackgroundDepth,
  shaderViewZToOrthographicDepth,
  shaderViewZToReversedOrthographicDepth,
  shaderOrthographicDepthToViewZ,
  shaderViewZToPerspectiveDepth,
  shaderViewZToReversedPerspectiveDepth,
  shaderPerspectiveDepthToViewZ,
  shaderViewZToLogarithmicDepth,
  shaderLogarithmicDepthToViewZ,
  shaderProjectionDepth,
  shaderViewportDepth,
  shaderViewportLinearDepth,
  type ShaderViewportDepthScope,
  type ShaderViewportDepthOptions,
} from "./shader-projection.js";

export {
  shaderRangeFogFactor,
  shaderDensityFogFactor,
  shaderExponentialHeightFogFactor,
  shaderFog,
} from "./shader-fog.js";
export {
  materialXAntialiasedStep,
  materialXDirectionalRamp,
  materialXHeightToNormal,
  materialXFourCornerRamp,
  materialXPlace2d,
  type MaterialXPlacement,
} from "./materialx-coordinates.js";

export {
  materialXAtan2,
  materialXSafePower,
  materialXContrast,
  materialXSmoothstep,
  materialXConditional,
  materialXSeparate,
} from "./materialx-numeric.js";

export {
  materialXPerlin,
  materialXCell,
  materialXFractal,
  materialXWorley,
  materialXUnifiedNoise,
} from "./materialx-noise.js";

export {
  TSL_SHADER_EPSILON,
  TSL_SHADER_HALF_PI,
  TSL_SHADER_INFINITY,
  TSL_SHADER_PI,
  TSL_SHADER_PI2,
  TSL_SHADER_TWO_PI,
  shaderBitcastNode,
  shaderBitcountNode,
  shaderConditionalNode,
  shaderMathNode,
  shaderOperatorNode,
  shaderPackFloatNode,
  shaderPacked4x8IntegerNode,
  shaderTslConstant,
  shaderUnpackFloatNode,
  type TslShaderConstantName,
} from "./shader-math-nodes.js";

export {
  ShaderCodeNode,
  ShaderFunctionNode,
  shaderCall,
  shaderCodeNode,
  shaderExpressionNode,
  shaderFunctionCallNode,
  shaderFunctionNode,
} from "./shader-code-nodes.js";
export type {
  ShaderCodeLanguage,
  ShaderSnippetFunction,
  ShaderSnippetInput,
  ShaderSnippetType,
} from "./shader-code-nodes.js";
export { ShaderJsNode, shaderJs } from "./shader-js.js";

export {
  shaderLtcEvaluate,
  shaderLtcEvaluateVolume,
  shaderLtcUv,
} from "./shader-ltc.js";

export {
  SHADER_DELTA_TIME_UNIFORM,
  SHADER_FRAME_ID_UNIFORM,
  SHADER_RTT_TEXTURE,
  ShaderFrameClock,
  shaderDeltaTime,
  shaderFrameId,
  shaderRTT,
  type ShaderRTTOptions,
  type ShaderRTTPass,
  type ShaderRTT,
} from "./shader-time-rtt.js";

export {
  SHADER_TIME_UNIFORM,
  normalizeShaderTslFnLayout,
  shaderTslFn,
  shaderTime,
  type ShaderTslFn,
  type ShaderTslFnArgument,
  type ShaderTslFnInput,
  type ShaderTslFnParameters,
  type ShaderTslFnLayout,
} from "./shader-code-wrappers.js";

export {
  shaderBrdfEon,
  shaderEnvironmentBrdf,
  shaderEonDirectionalAlbedo,
  shaderGetShIrradianceAt,
} from "./shader-eon-sh.js";
export type {
  ShaderBrdfEonInputs,
  ShaderEnvironmentBrdfInputs,
  ShaderEonDirectionalAlbedoInputs,
  ShaderGetShIrradianceAtInputs,
} from "./shader-eon-sh.js";

export {
  shaderBasicPointShadowFilter,
  shaderBasicShadowFilter,
  shaderVSMShadowFilter,
  type ShaderPlanarShadowFilterOptions,
  type ShaderPointShadowFilterOptions,
} from "./shader-shadow-basic.js";

export {
  shaderPcfShadowFilter,
  shaderPointShadowFilter,
  type ShaderPcfShadowFilterOptions,
  type ShaderPointDiskShadowFilterOptions,
} from "./shader-shadow-pcf.js";

export {
  shaderFrontFacing,
  shaderScreenCoordinate,
  shaderScreenSize,
  shaderViewport,
} from "./shader-screen-bindings.js";
