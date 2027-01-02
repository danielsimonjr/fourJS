export {
  ShaderMaterialProperties,
  type ShaderMaterialMember,
  type ShaderPhysicalTerm,
  type ShaderMaterialDetails,
} from "./shader-material-properties.js";
export { GlitchPass, type DigitalGlitchSettings } from "./glitch-pass.js";
export {
  computeMorphedAttributes,
  type MorphedAttributes,
} from "./morphed-attributes.js";
export { compileStaticBatch, type StaticBatchScene } from "./static-batch.js";
export const PACKAGE_NAME = "@fourjs/render";

export type {
  BatchableItem,
  BatchableMaterial,
  BatchAtlasStatistics,
  InstanceableItem,
  InstancedRun,
  RenderBatch,
  RenderBatchOptions,
} from "./batch.js";
export {
  DEFAULT_MAX_BATCH_VERTICES,
  INSTANCE_FLOATS,
  RenderBatcher,
} from "./batch.js";

export type {
  AtlasEntry,
  TextureAtlasOptions,
  TextureAtlasStatistics,
} from "./texture-atlas.js";
export {
  ATLAS_PADDING,
  DEFAULT_ATLAS_MAX_PAGES,
  DEFAULT_ATLAS_PAGE_SIZE,
  MAX_ATLAS_PAGE_SIZE,
  TextureAtlas,
} from "./texture-atlas.js";

export { rasterizeGaussianSplats } from "./gaussian-raster.js";
export type { GaussianRasterSource } from "./gaussian-source.js";
export {
  Lensflare,
  LensflareElement,
  createLensflarePasses,
  type LensflareOptions,
} from "./lensflare.js";
export {
  ShaderCameraBindings,
  type ShaderCameraMember,
} from "./shader-camera.js";
export {
  isViewMirrored,
  materialFace,
  orderedTransparentFaces,
  renderItemFace,
} from "./material-face.js";
export {
  scheduleShaderUpdate,
  type ShaderUpdateFrequency,
  type ShaderUpdateTiming,
} from "./shader-update.js";
export { shaderFrameNumber, withShaderFrame } from "./shader-frame.js";
export {
  ShaderUniformGroup,
  type ShaderUniformFrequency,
} from "./shader-uniform-group.js";
export {
  beginShaderDrawUpdates,
  setShaderDrawHooks,
  type ShaderDrawContext,
  type ShaderDrawHooks,
} from "./shader-draw-hooks.js";
export {
  createShaderPropertyUpdates,
  type ShaderPropertyBindings,
  type ShaderPropertyValue,
} from "./shader-property-bindings.js";
export {
  createShaderTransformReader,
  serializeShaderObjectTransform,
  deserializeShaderObjectTransform,
  type ShaderObjectTransformJSON,
  type ShaderTransformMember,
} from "./shader-transform.js";
export { GaussianSplatMesh } from "./gaussian-mesh.js";
export type { BoundingSphere } from "./bounds.js";
export {
  computeWorldBoundingSphere,
  computeWorldBoundingSphereFromBox,
} from "./bounds.js";

// §81's render-side capability tokens (RFC 0002), declared by the package
// that owns each registry; `@fourjs/four`'s `plugins.ts` re-exports the same
// objects, so both import paths hand out one identity.
export {
  COMPUTE_WORKLOADS,
  RENDERER_REGISTRY,
  RENDER_GRAPH,
} from "./capabilities.js";
export type { ComputeWorkloadFactory } from "./compute-workloads.js";
export { ComputeWorkloadRegistry } from "./compute-workloads.js";

export type { ClipScope, RenderItemClip, RenderItemStencil } from "./clip.js";
export { ClipPlaneAllocator, MAX_CLIP_PLANES } from "./clip.js";

export {
  setMaterialClippingPlanes,
  type MaterialClipping,
} from "./world-clipping.js";
export {
  createAmbientOcclusionPass,
  type AmbientOcclusionOptions,
} from "./ambient-occlusion.js";
export {
  createScreenSpaceReflectionPass,
  screenSpaceReflectionSteps,
  type ScreenSpaceReflectionKernel,
  type ScreenSpaceReflectionOptions,
} from "./screen-space-reflection.js";
export {
  createGroundTruthAmbientOcclusionPasses,
  type GroundTruthAmbientOcclusionOptions,
} from "./ground-truth-ambient-occlusion.js";
export {
  createHemisphereAmbientOcclusionPass,
  type HemisphereAmbientOcclusionOptions,
} from "./hemisphere-ambient-occlusion.js";
export {
  createScalableObscurancePasses,
  type ScalableObscuranceOptions,
} from "./scalable-obscurance.js";
export { SmaaPass, type SmaaOptions } from "./smaa.js";
export {
  createRgbHalftonePasses,
  type RgbHalftoneOptions,
  type HalftoneBlendMode,
  type HalftoneShape,
} from "./rgb-halftone.js";
export { ColorLutEffect, type ColorLutSource } from "./color-lut.js";
export {
  createDepthOfFieldPass,
  createBokehPass,
  type BokehOptions,
  type DepthOfFieldOptions,
} from "./depth-of-field.js";
export {
  createDepthLimitedBlurPass,
  type DepthLimitedBlurOptions,
} from "./depth-limited-blur.js";
export {
  sampleDepthCompare,
  type DepthCompareOptions,
} from "./sample-depth-compare.js";
export { createMipDepthOfFieldEffect } from "./mip-depth-of-field.js";
export {
  createOpticalBokehPass,
  createOpticalBokehPasses,
  createBokehDepthPass,
  type OpticalBokehOptions,
} from "./optical-bokeh.js";
export { AfterimagePass } from "./afterimage.js";
export { SelectiveOutlinePass } from "./selective-outline.js";
export { SceneOptimizer } from "./scene-optimizer.js";
export { MotionVectorPass } from "./motion-vector-pass.js";
export { RenderPixelatedPass } from "./pixelated-pass.js";
export { TemporalAntialiasingPass } from "./temporal-antialiasing.js";
export { SSAARenderPass } from "./spatial-supersampling.js";
export { createMotionBlurPass, type MotionBlurOptions } from "./motion-blur.js";
export {
  createGaussianBloomPasses,
  createBloomPasses,
  type BloomOptions,
} from "./bloom.js";
export {
  createAnaglyphPass,
  createParallaxBarrierPass,
  type AnaglyphOptions,
  type ParallaxBarrierOptions,
  type StereoDisplayInputs,
} from "./stereo-display.js";

export { type PixelRect, resolveViewRect } from "./viewport-pixels.js";
export type { ScissorRect } from "./scissor.js";
export {
  intersectScissor,
  resolveViewScissors,
  scissorsEqual,
} from "./scissor.js";

export type {
  ComputeBinding,
  ComputeBindingAccess,
  ComputeStorageTexture,
  ComputeTextureBinding,
  ComputeBuffer,
  ComputeDispatcher,
  ComputePassDescriptor,
  ComputeWorkgroups,
} from "./compute.js";
export { COMPUTE_ENTRY_POINT, supportsCompute } from "./compute.js";

export type {
  ColorGradeEffect,
  CopyEffect,
  FxaaEffect,
  EffectDestinationRect,
  EffectRenderPass,
  GraphEffect,
  OutputTransformEffect,
  ScreenEffect,
  ScreenEffectKind,
  ScreenEffectRenderer,
} from "./effect-pass.js";
export {
  COLOR_GRADE_DEFAULTS,
  COPY_EFFECT,
  OUTPUT_TRANSFORM_EFFECT,
  TONE_MAPPING_OPERATORS,
  supportsScreenEffects,
  validateEffectRenderPass,
  effectPassInclusionMask,
  effectPassIncludesContent,
  effectColorAttachments,
  effectAttachmentFeedback,
  writeEffectViewport,
} from "./effect-pass.js";
export type {
  AmbientLightSource,
  DirectionalLightSource,
  PunctualShadowSource,
  DirectionalShadowSource,
  HemisphereLightSource,
  PointLightSource,
  PunctualLightSource,
  PunctualLightSourceBase,
  SceneLights,
  SpotLightSource,
} from "./lights.js";
export { packLightProbeGrids } from "./probe-grid-data.js";
export {
  EXTRA_DIRECTIONAL_FLAG,
  MAX_DIRECTIONAL_LIGHTS,
  MAX_LIGHT_SLOTS,
  MAX_PUNCTUAL_LIGHTS,
  collectSceneLights,
  collectUnshadowedSceneLights,
  unionViewLayerMask,
  createSceneLights,
  isDirectionalLightSource,
  isHemisphereLightSource,
  isPunctualLightSource,
} from "./lights.js";
export {
  LightsNode,
  ShaderAONode,
  ShaderIrradianceNode,
  ShaderLightingNode,
  lights,
  shaderLightingContext,
  shaderShadowNode,
} from "./shader-lighting.js";
export type {
  ShaderDirectLightInput,
  ShaderLightingContext,
  ShaderLightingContextValues,
  ShaderLightingModel,
  ShaderLightTerm,
  ShaderMaterialLighting,
  ShaderReflectedLight,
  ShaderShadowNodeOptions,
} from "./shader-lighting.js";
export { MeshOutline } from "./mesh-outline.js";
export type {
  ShadowAtlasExtent,
  ShadowCubeFace,
  ShadowFitCamera,
} from "./shadow-atlas.js";
export { PlanarShadow } from "./planar-shadow.js";
export {
  MAX_SHADOWED_PUNCTUAL_LIGHTS,
  MAX_SHADOW_CASCADES,
  MAX_SHADOW_TILES,
  MAX_SPOT_SHADOW_FOV,
  SHADOW_ATLAS_MAX_EDGE,
  SHADOW_CUBE_FACES,
  SHADOW_KIND_POINT,
  SHADOW_KIND_SPOT,
  computeAtlasGrid,
  computeCascadeSplits,
  limitShadowAtlasEdge,
  fitDirectionalCascades,
  writeCubeFaceShadowMatrix,
  writeSpotShadowMatrix,
} from "./shadow-atlas.js";
export type { ParticleDrawable } from "./particles.js";
export {
  PARTICLE_COLOR_OFFSET,
  PARTICLE_INSTANCE_FLOATS,
  PARTICLE_POSITION_OFFSET,
  PARTICLE_ROTATION_OFFSET,
  PARTICLE_SIZE_OFFSET,
  PARTICLE_SOFTNESS_OFFSET,
  PARTICLE_WIDE_INSTANCE_FLOATS,
  TRAIL_COLOR_OFFSET,
  TRAIL_POSITION_OFFSET,
  TRAIL_VERTEX_FLOATS,
  isParticleDrawable,
  particleQuadGeometry,
} from "./particles.js";
export type {
  LitRenderItem,
  NodeRenderItem,
  ParticleRenderItem,
  RenderItem,
  RenderItemKind,
  ShadowCutout,
  SkinnedLitRenderItem,
  SkinnedUnlitRenderItem,
  SpriteRenderItem,
  StandardRenderItem,
  UnlitRenderItem,
} from "./render-list.js";
export {
  buildInterpolatedRenderList,
  buildRenderList,
  compareRenderItems,
  groupRenderListByPipeline,
  isLitItem,
  isNodeItem,
  isParticlesItem,
  isSkinnedLitItem,
  isSkinnedUnlitItem,
  isSpriteItem,
  isStandardItem,
  isUnlitItem,
  viewLayerMask,
} from "./render-list.js";

// §60's shader-graph IR (RFC 0001), re-exported from `@fourjs/materials` so a
// backend reads it through the package it already depends on — `render-webgl`'s
// frozen §3.1 row is `core, math, render`, and this re-export is what keeps a
// GLSL emitter legal there without a new edge (the RFC's own legality
// argument, and the §62-registry precedent). Types and the pure analysis
// functions only; `NodeMaterial` itself stays a `@fourjs/materials` export, and
// backends meet it through the `NodeRenderItem` union member.
export type {
  ShaderAttributeName,
  ShaderCustomAttribute,
  ShaderBinaryOp,
  ShaderComparisonOp,
  ShaderDomain,
  ShaderGraph,
  ShaderGraphAnalysis,
  ShaderNode,
  ShaderLightArrayMember,
  ShaderLightMember,
  ShaderLightScalarMember,
  ShaderNodeId,
  ShaderReflection,
  ShaderStorageElementType,
  ShaderStorageReflection,
  ShaderTextureReflection,
  ShaderUnaryOp,
  ShaderIntegerType,
  ShaderPackedOp,
  ShaderFloatType,
  ShaderUniformReflection,
  ShaderValueType,
} from "@fourjs/materials";
export type { ShaderStorageBuffer } from "@fourjs/materials";
export {
  MAX_SHADER_GRAPH_NODES,
  MAX_SHADER_GRAPH_STORAGE,
  MAX_SHADER_GRAPH_TEXTURES,
  SHADER_ATTRIBUTE_TYPES,
  SHADER_LIGHT_ARRAY_TYPES,
  SHADER_LIGHT_SLOTS,
  SHADER_VALUE_COMPONENTS,
  shaderStorageStride,
  createShaderComponentArray,
  isShaderComparison,
  isShaderIntegerType,
  analyzeShaderGraph,
  graphForTangentStream,
  forEachShaderNodeReference,
  integerSampleType,
  resolveShaderSelect,
} from "@fourjs/materials";
export type {
  AddPassOptions,
  CustomRenderPass,
  RenderGraphEvents,
  RenderGraphIssue,
  RenderGraphIssueCode,
  RenderGraphIssueSeverity,
  RenderGraphPass,
  RenderPass,
  RenderPassContext,
  SceneRenderPass,
} from "./render-graph.js";
export { RenderGraph } from "./render-graph.js";
export type { TransientPlan } from "./render-graph.js";
export type {
  PassUsageRecord,
  TransientRequest,
  TransientSlot,
  TransientTargetKey,
  TransientTargetPool,
  TransientTargetSpec,
  TransientTargetUsage,
  UsageTransition,
} from "./transient-pool.js";
export {
  RenderTargetPool,
  planTransientSlots,
  resolveTransientSpec,
  transientKeyString,
} from "./transient-pool.js";
// §77a raster painting (RFC 0004). Nothing on the render path references this
// module — a backend meets a `CanvasTexture` only through `MaterialTexture`,
// which is what keeps the tier at 0 B in every bundle that never paints.
export type {
  CanvasTextureOptions,
  RasterOrigin,
  RasterSource,
} from "./raster.js";
export type {
  DecodedImagePixels,
  DecodedImageSourceOptions,
} from "./decoded-raster-source.js";
export { DecodedImageSource } from "./decoded-raster-source.js";
export { CanvasTexture } from "./raster.js";
export type { PixelReader } from "./read-pixels.js";
export { supportsReadPixels, validateReadbackRegion } from "./read-pixels.js";
export type {
  PickRequest,
  PickResult,
  PickRegionRequest,
  PickRegionResult,
  PickingService,
} from "./picking.js";
export {
  MAX_PICK_CANDIDATES,
  assertEncodableCandidateCount,
  collectPickCandidates,
  collectPickCandidatesStamped,
  decodePickId,
  decodePickRegion,
  resolvePickRegion,
  resolvePickViewport,
  requirePickPass,
  encodePickId,
  supportsPicking,
} from "./picking.js";
export type {
  RenderTargetFormat,
  RenderTargetOptions,
  RenderTargetTexture,
} from "./render-target.js";
export {
  createRgbShiftEffect,
  createBleachBypassEffect,
} from "./channel-effects.js";
export {
  RenderTarget,
  isRenderTargetTexture,
  setRenderTargetDepthTextureEnabled,
} from "./render-target.js";
export {
  RENDER_TARGET_COLOR_BYTES,
  RENDER_TARGET_DEPTH_RENDERBUFFER_BYTES,
  RENDER_TARGET_DEPTH_STENCIL_BYTES,
  RENDER_TARGET_DEPTH_TEXTURE_BYTES,
  RENDER_TARGET_RGBA16F_BYTES,
  RENDER_TARGET_RGBA32F_BYTES,
  RENDER_TARGET_RGBA8_BYTES,
  colorAttachmentBytesPerTexel,
  depthAttachmentBytesPerTexel,
  renderTargetByteLength,
} from "./render-target-bytes.js";
export type { RenderableOptions, SurfaceMaterial } from "./renderable.js";
export { Renderable } from "./renderable.js";
export { MAX_SKINNING_JOINTS, Mesh, restoreMeshSkeleton } from "./mesh.js";
export {
  MAX_TEXTURE_SKINNING_JOINTS,
  SKIN_PALETTE_FLOATS_PER_ROW,
  SKIN_PALETTE_JOINTS_PER_ROW,
  SKIN_PALETTE_TEXELS_PER_JOINT,
  SKIN_PALETTE_TEXTURE_FORMAT,
  SKIN_PALETTE_TEXTURE_WIDTH,
  skinPaletteRows,
  stageSkinPalette,
} from "./skin-palette.js";
export type {
  RendererCapabilityDeclaration,
  RendererCapabilityName,
  RendererCapabilityShortfall,
  RendererFallbackReason,
  RendererFallbackReport,
  RendererRegistration,
  RendererResolveOptions,
  RendererSelection,
} from "./renderer-registry.js";
export {
  AUTO_RENDERER_ORDER,
  RENDERER_CAPABILITY_NAMES,
  RendererRegistry,
  clearRegisteredRenderers,
  missingCapabilities,
  registerRenderer,
  registeredRenderers,
  resolveRenderer,
  validateCapabilityDeclaration,
} from "./renderer-registry.js";
export type {
  RenderInterpolation,
  Renderer,
  RendererBackend,
  RendererCapabilities,
  RendererResourceAllocations,
  RendererEventMap,
  RendererOptions,
  ResizeRecord,
} from "./renderer.js";
export { NullRenderer } from "./renderer.js";
export { CacheSweepSchedule, WeakOwners } from "./weak-owners.js";
export type { SurfaceSize } from "./surface-size.js";
export {
  MAXIMUM_SURFACE_DIMENSION,
  resolveSurfaceSize,
} from "./surface-size.js";
export {
  liveRenderTargetCount,
  renderTargetMemoryBytes,
  liveTextureCount,
  textureDisposalCount,
  textureMemoryBytes,
} from "./resource-memory.js";
export type { DisposedResourceKind } from "./resource-warnings.js";
export { warnDisposedInUse } from "./resource-warnings.js";
export type {
  RenderStatistics,
  RenderStatisticsReporter,
} from "./statistics.js";
export {
  createRenderStatistics,
  countDraw,
  resetRenderStatistics,
  supportsRenderStatistics,
} from "./statistics.js";
export type {
  ArcOptions,
  CircleOptions,
  EllipseOptions,
  ConicGradientPaint,
  GradientStop,
  LinearGradientPaint,
  LineOptions,
  ObjectPaint,
  Paint,
  PathShapeOptions,
  PatternPaint,
  PolygonOptions,
  PolylineOptions,
  RadialGradientPaint,
  RectangleOptions,
  RegularPolygonOptions,
  RingOptions,
  SectorOptions,
  ResolvedConicGradientPaint,
  ResolvedGradientStop,
  ResolvedLinearGradientPaint,
  ResolvedObjectPaint,
  ResolvedPaint,
  ResolvedPatternPaint,
  ResolvedRadialGradientPaint,
  ResolvedShapeFill,
  ResolvedSolidPaint,
  ResolvedStrokeStyle,
  Shape2DOptions,
  ShapeFill,
  ShapePaintPlan,
  ShapePaintSupport,
  SolidPaint,
  StarOptions,
  StrokeStyle,
} from "./shape.js";
export {
  Arc,
  Circle,
  clearRegisteredShapePaints,
  Ellipse,
  Line,
  PathShape,
  Polygon,
  Polyline,
  Rectangle,
  MAXIMUM_SHAPE_COUNT,
  RegularPolygon,
  resolveShapePaintSupport,
  Ring,
  Sector,
  setShapePaintSupport,
  Shape2D,
  Star,
} from "./shape.js";
export { registerShapePaints } from "./shape-paint.js";
export type {
  SpriteFrame,
  SpriteOptions,
  SpriteTextureCarrier,
  SpriteTextureRun,
} from "./sprite.js";
export { Sprite, groupSpritesByTexture } from "./sprite.js";
export {
  NineSliceSprite,
  NormalMappedSprite,
  type NineSliceOptions,
} from "./sprite-extensions.js";
export type {
  TextureDimension,
  TextureFilter,
  TextureMapRole,
  TextureMinFilter,
  TextureSource,
  Float32TextureSource,
  TextureWrap,
} from "./texture.js";
export {
  COMPRESSED_BLOCK_BYTES,
  COMPRESSED_TEXTURE_FORMATS,
  Texture,
  compressedLevelBytes,
  textureChainBytes,
  textureTexelBytes,
  expandNormalizedTexels,
  isNormalizedByteFormat,
} from "./texture.js";
export type { TextureFormat } from "./texture.js";
export type {
  RenderItemSort,
  RenderListViewport,
  ViewRenderListOptions,
} from "./view-list.js";
export {
  RenderListSorting,
  buildViewRenderList,
  buildUnculledViewRenderList,
  sortRenderListByDepth,
} from "./view-list.js";

export type { HtmlReadbackContext } from "./html-texture-readback.js";
export { HTMLTexture, type HTMLTextureOptions } from "./html-texture.js";
export { GpuReadbackSource, isGpuReadbackSource } from "./gpu-readback.js";
export type { GpuReadbackSourceOptions } from "./gpu-readback.js";
export { DEFAULT_RASTER_MAXIMUM_BYTES } from "./raster-limits.js";
export { createShaderSourceMap } from "@fourjs/materials";
export type { ShaderSourceLocation, ShaderSourceMap } from "@fourjs/materials";
export {
  ImageBitmapTexture,
  VideoFrameTexture,
  VideoTexture,
} from "./host-texture.js";
export type {
  ImageReadSurface,
  HostTextureOptions,
  VideoTextureSource,
} from "./host-texture.js";
export { copyCameraProjection } from "@fourjs/scene";
export {
  CubeCamera,
  GL_CUBE_FACE_AIMS,
  unpackCubeAtlas,
  type CubeCameraOptions,
} from "./cube-camera.js";
export {
  bakeLightProbeGrid,
  type LightProbeBakeOptions,
} from "./bake-light-probe-grid.js";

export {
  getCubeBackground,
  getCubeBackgroundSettings,
  setCubeBackground,
  type CubeBackgroundOptions,
  type CubeBackground,
} from "./cube-background.js";
export {
  getEnvironmentIntensity,
  getEnvironmentLight,
  getMaterialEnvironment,
  setMaterialEnvironment,
  setEnvironmentLight,
  type EnvironmentLight,
} from "./environment-light.js";
export { projectCubeToSH } from "./cube-spherical-harmonics.js";
export {
  bindNodeEnvironment,
  resolveNodeEnvironment,
  type NodeEnvironmentBinding,
} from "./node-environment.js";
export { createPrefilteredEnvironment } from "./prefilter-environment.js";
export { createIesTexture } from "./ies-texture.js";
export {
  AtmosphericSky,
  type AtmosphericSkyParameters,
} from "./atmospheric-sky.js";
export { createRadianceCube } from "./radiance-cube.js";
export { encodeFloat16, decodeFloat16, float16Words } from "./float16.js";
export {
  setSceneFog,
  getSceneFog,
  packViewFog,
  type SceneFog,
} from "./scene-fog.js";

export { TransmissionCapture } from "./transmission-capture.js";

export {
  projectVisibilityBounds,
  type VisibilityRegion,
} from "./bounds-visibility.js";

export { ClippingGroup } from "./clipping-group.js";

export { IesProfileBank } from "./ies-bank.js";

export {
  validateColorAttachments,
  type AttachmentShader,
} from "./color-attachments.js";

export {
  TextureSliceTarget,
  textureSliceSize,
  validateTextureSliceCopy,
  type TextureSlice,
} from "./texture-slice.js";

export {
  setVarianceShadows,
  type VarianceShadowOptions,
} from "./variance-shadows.js";

export {
  BatchedMesh,
  shaderBatchInputs,
  type BatchedMeshOptions,
  type BatchSortMode,
} from "./batched-mesh.js";
export { FrustumArray, type FrustumView } from "./frustum-array.js";
export { createConvexHullFromObject } from "./subtree-hull.js";
export { setBoxFromObject, expandBoxByObject } from "./subtree-bounds.js";

export type { BlendMode } from "@fourjs/materials";
export {
  captureVoxelShadowMaps,
  type VoxelShadowVisibility,
} from "./voxel-shadow-maps.js";
export { ShadowMapViewer, type ShadowMapCapture } from "./shadow-map-viewer.js";
export { PointCloud } from "./point-cloud.js";
export {
  createSceneTransitionPass,
  type SceneTransitionOptions,
} from "./scene-transition.js";
export {
  createBrightnessContrastEffect,
  createExposureEffect,
  createHueSaturationEffect,
  createColorCorrectionEffect,
} from "./color-adjustments.js";
export {
  createSepiaEffect,
  createColorifyEffect,
  createTechnicolorEffect,
} from "./photo-color-effects.js";
export { createTriangleBlurEffect } from "./triangle-blur.js";
export { createContrastAdaptiveSharpenEffect } from "./contrast-adaptive-sharpen.js";
export { DotScreenPass, FilmPass } from "./dot-film.js";
export {
  createImageEdgeEffect,
  createHeightNormalEffect,
  type ImageEdgeFilter,
} from "./image-edge-filter.js";

export { registerExtendedTextureFormats } from "@fourjs/core";
export {
  CameraFacingSprite,
  type CameraFacingSpriteOptions,
} from "./camera-facing-sprite.js";

export { ArrayTexture } from "./array-texture.js";

export {
  createVignetteEffect,
  createMirrorEffect,
  createKaleidoscopeEffect,
  type MirrorSide,
} from "./screen-symmetry.js";
export { createTiltShiftEffect, createFocusEffect } from "./focus-effects.js";
export { createLuminosityHighPassEffect } from "./luminosity-high-pass.js";
export {
  createConvolutionEffect,
  createDirectionalBlurEffect,
  createGaussianKernel,
} from "./convolution.js";

export {
  ShaderBackgroundBindings,
  getSceneBackgroundDefaults,
  setSceneBackgroundDefaults,
  type SceneBackgroundDefaults,
} from "./shader-background.js";
export {
  ShaderLightBindings,
  type ShaderBoundLight,
  type ShaderLightProperty,
} from "./shader-light.js";
export {
  setShaderAttributeReferences,
  setGeometryAttributeRates,
  usesGeometryAttributeRate,
  resolveShaderAttributeReference,
  type ShaderAttributeReference,
} from "./shader-attribute-references.js";
export { bindShaderBufferAttribute } from "./shader-buffer-attribute.js";
export { resolveShaderVertexColor } from "./shader-vertex-color.js";
export { ShaderVelocityBindings } from "./shader-velocity.js";
export {
  shaderToneMapRgb,
  shaderToneMapping,
  shaderToneMappingExposure,
  updateShaderToneMappingExposure,
  type ShaderToneMappingOperator,
} from "./shader-tone-mapping.js";
export {
  shaderRenderOutput,
  type ShaderRenderOutputOptions,
} from "./shader-render-output.js";
export { filmicToneShader } from "./filmic-tone-shader.js";

export { ExternalTexture } from "./external-texture.js";
export {
  createPoissonDenoisePass,
  type PoissonDenoiseOptions,
} from "./poisson-denoise.js";

export {
  getSceneBackgroundColor,
  setSceneBackgroundColor,
} from "./scene-background-color.js";
export {
  getSceneTextureBackground,
  setSceneTextureBackground,
} from "./texture-background.js";
export {
  packStandardLightClusters,
  type StandardLightClusterOptions,
} from "./standard-light-clusters.js";
export {
  LightMapper,
  type IrradianceSampler,
  type LightMapperOptions,
} from "./light-mapper.js";
export { assignClusteredLights } from "./clustered-lights.js";
export {
  ClusteredLambertMaterial,
  type ClusteredLambertOptions,
} from "./clustered-lambert.js";
export { scalarVolumeParameters, type ScalarVolume } from "./scalar-volume.js";

export {
  createCopyEffect,
  createBlendEffect,
  createTextureOverlayEffect,
  createDepthVisualizationEffect,
  type DepthVisualizationOptions,
} from "./composite-effects.js";
export {
  MaskedEffectSequence,
  type MaskedEffectStep,
} from "./masked-effects.js";
export {
  ShaderRenderTexture,
  convertToShaderTexture,
  type ShaderRenderTextureOptions,
} from "./shader-render-texture.js";
export { MultiscaleBloomPass } from "./multiscale-bloom.js";
export { markTextureUpdateRanges } from "./texture-component-ranges.js";
export {
  copyTextureSource,
  cloneDataTexture,
  cloneRenderTarget,
} from "./copy-texture.js";
export { createFlakeNormalMap, type FlakeSurface } from "./flake-normal-map.js";
export {
  TextureComputation,
  type TextureVariable,
} from "./texture-computation.js";
export {
  WoodMaterial,
  type WoodMaterialOptions,
  type WoodProjection,
} from "./wood-material.js";
export {
  resolveTextureRegionCopy,
  type TextureRegionCopy,
} from "./texture-region-copy.js";

export {
  LiveWoodMaterial,
  registerLiveWood,
  type LiveWoodOptions,
} from "./live-wood-material.js";
export {
  GGX_ENERGY_WORDS,
  GGX_DFG_LUT_HALVES,
  GGX_DFG_LUT_SIZE,
  ggxDfgLutBytes,
} from "./ggx-energy.js";
export { woodShaders } from "./wood-shader-registration.js";
export {
  resolveFramebufferCopy,
  type FramebufferCopyRegion,
} from "./framebuffer-copy.js";
export {
  validateAttachmentClear,
  type AttachmentClear,
} from "./clear-attachments.js";

export { Fog, FogExp2 } from "./fog-values.js";
export { ShadowAtlasRefresh } from "./shadow-refresh.js";
export { ShadowView } from "./shadow-view.js";

export {
  shaderIntegerLiteral,
  shaderVaryingName,
  shaderPackingExpression,
} from "./shader-packing.js";
export {
  VoxelConeTracer,
  type VoxelConeOptions,
  type VoxelConeSample,
  type VoxelIrradianceVolume,
  type VoxelMipLevel,
} from "./voxel-irradiance.js";
export {
  gatherVoxelScreen,
  voxelDiffuseEffect,
  type VoxelScreenOptions,
} from "./voxel-screen.js";

export { ShaderMorphBindings } from "./shader-morph.js";

export {
  ShaderInstanceBindings,
  type ShaderInstanceSource,
} from "./shader-instance.js";

export {
  materialXNoiseSource,
  materialXNoiseCall,
} from "./materialx-noise-source.js";

export {
  PassNode,
  PassTexture,
  ToonOutlinePassNode,
  depthPass,
  pass,
  passTexture,
  toonOutlineMeshes,
  toonOutlinePass,
  type PassNodeOptions,
  type PassNodeScope,
  type ToonOutlinePassOptions,
} from "./pass-node.js";

export {
  SHADER_REFLECTOR_FLIP,
  SHADER_REFLECTOR_PROJECTION,
  ShaderReflector,
  shaderReflectorSample,
  type ShaderReflectorOptions,
  type ShaderReflectorOutput,
  type ShaderReflectorRenderer,
} from "./shader-reflector.js";

export {
  CubeRenderTarget,
  QuadMesh,
  type CubeCaptureOptions,
  type CubeRenderTargetOptions,
} from "./shader-quad-cube.js";
export {
  ChainMap,
  Color4,
  InspectorBase,
  RendererBlendMode,
  rendererUtils,
  resetRendererAndSceneState,
  resetRendererState,
  resetSceneState,
  restoreRendererAndSceneState,
  restoreRendererState,
  restoreSceneState,
  saveRendererAndSceneState,
  saveRendererState,
  saveSceneState,
  type InspectorEventMap,
  type RendererAndSceneState,
  type RendererBlendingMode,
  type RendererState,
  type RenderObjectFunction,
  type RenderStateHost,
  type SceneState,
} from "./renderer-common-host.js";

export {
  PMREM_BLUR_SAMPLES,
  PMREM_GGX_SAMPLES,
  PMREM_INTEGRATION_LEVELS,
  PMREM_INTEGRATION_SIZE,
  PMREM_LOD_MIN,
  PMREM_MIN_SIZE,
  PmremGenerator,
  createPmremCube,
  pmremCaptureSize,
  pmremCubeDirection,
  pmremLodToRoughness,
  type PmremCube,
  type PmremFromSceneOptions,
  type PmremResult,
} from "./shader-pmrem-tsl.js";
export {
  contactShadowPass,
  weightedTransparencyPass,
  type ContactShadowOptions,
  type DepthImage,
} from "./depth-composite.js";
