export {
  createMaterialXLoader,
  type MaterialXImage,
  type MaterialXSurface,
} from "./materialx.js";
export { readMaterialXArchive } from "./materialx-archive.js";
export {
  ModelBudget,
  visitModelXml,
  type ModelXmlTag,
} from "./model-package.js";
/**
 * `@fourjs/assets` — the asset system (§76–78).
 *
 * Phase 11 (WP-11.2) ships the MVP tier: a deduplicating, reference-counted
 * {@link AssetManager} over an injectable `fetch`, plus text, JSON, binary, and
 * image loaders. The §77 texture tier landed 2026-08-21 (`texture.ts`), and the
 * §78 glTF 2.0 parse tier landed 2026-08-29 (`gltf.ts` — its module header
 * states the exact tier, the refusal list, and why assembly lives in `four`).
 *
 * §96's "asset loaders … shall treat external content as untrusted" is enforced
 * by the manager, not the loaders: an input-size limit
 * ({@link DEFAULT_MAXIMUM_BYTES}) and a whole-load deadline
 * ({@link DEFAULT_TIMEOUT_SECONDS}), both finite by default, both overridable
 * per manager. See `docs/guides/security-and-untrusted-content.md`.
 *
 * Content hashing (§76) and the §79 manifest landed on 2026-08-21, together
 * with the texture loader tier (§77's assets half): `load(url, loader, {
 * expectedHash })` refuses bytes that are not the bytes a manifest named, and
 * {@link createTextureLoader} turns encoded images into `TextureSource`-shaped
 * {@link TextureAsset}s under §96 decompression bounds. See `content-hash.ts`,
 * `manifest.ts`, and `texture.ts`.
 *
 * §76's cancellation landed on 2026-08-09: `load(url, loader, { signal })`
 * rejects and gives back its reference, and — when the manager was built with an
 * {@link AssetManagerOptions.abortController} — the last waiter's abort cancels
 * the request itself. The A-18 remainder (2026-09-06) adds progress
 * (`onProgress`), `stream()`, dependency graphs (`registerDependency` /
 * `loadGraph`), worker decoding (`decodeInWorker` + `workerFactory`), and
 * hot reload (`watch`). The rules are in `asset-manager.ts`'s module comment.
 */

export const PACKAGE_NAME = "@fourjs/assets";
export { SpriteAtlas, type AtlasFrame } from "./sprite-atlas.js";

// §81's asset-format token (RFC 0002): declared here; `@fourjs/four`'s
// `plugins.ts` re-exports the same object.
export { ASSET_LOADERS } from "./capabilities.js";
export {
  AssetLoadingLifecycle,
  type AssetLoadingCallbacks,
} from "./loading-lifecycle.js";
export type { RegisteredAssetLoader } from "./loader-registry.js";
export { AssetLoaderRegistry } from "./loader-registry.js";

export type {
  AbortHandle,
  AbortSignalLike,
  AssetGraph,
  AssetGraphLoadOptions,
  AssetLoadOptions,
  AssetLoadContext,
  AssetLoader,
  AssetManagerOptions,
  AssetProgressEvent,
  AssetRequestOptions,
  AssetWatchLike,
  AssetWithDependencies,
  ByteReaderLike,
  FetchInit,
  FetchLike,
  FetchResponse,
  ReadableBodyLike,
  ResponseHeadersLike,
  TimerLike,
  WorkerLike,
} from "./asset-manager.js";
export {
  AssetManager,
  DEFAULT_MAXIMUM_BYTES,
  DEFAULT_MAXIMUM_GRAPH_ASSETS,
  DEFAULT_TIMEOUT_SECONDS,
} from "./asset-manager.js";
export type { DigestLike, TextDecodeLike } from "./content-hash.js";
export { CONTENT_HASH_ALGORITHM } from "./content-hash.js";
export type {
  AssetManifest,
  AssetManifestEntry,
  ManifestLoadOptions,
  ManifestParseOptions,
} from "./manifest.js";
export {
  loadFromManifest,
  manifestLoader,
  manifestUrl,
  parseAssetManifest,
} from "./manifest.js";
export type {
  DecodedTexels,
  TexelDecodeLike,
  TexelProbeLike,
  TextureColorSpace,
  TextureFilterMode,
  TextureMinFilterMode,
  TextureLoaderOptions,
  TextureWrapMode,
} from "./texture.js";
export {
  DEFAULT_MAXIMUM_DECODED_BYTES,
  DEFAULT_MAXIMUM_EXPANSION_RATIO,
  TextureAsset,
  createTextureDecoder,
  createTextureLoader,
} from "./texture.js";
export type {
  GltfAnimationRecord,
  GltfChannelPath,
  GltfCompressedTexture,
  GltfTexture,
  GltfChannelRecord,
  GltfLoaderOptions,
  GltfMaterialRecord,
  GltfTextureTransform,
  GltfTextureSlot,
  GltfMeshRecord,
  GltfLightRecord,
  GltfNodeRecord,
  GltfCameraRecord,
  GltfPrimitiveMode,
  GltfGaussianSplats,
  GltfPrimitiveRecord,
  GltfCustomAttribute,
  GltfSceneRecord,
  GltfSkinRecord,
} from "./gltf.js";
export type { GltfMeshoptDecoder } from "./gltf-meshopt.js";
export { GltfAsset, createGltfLoader } from "./gltf.js";
export { decodeGltfGaussianSplats } from "./gltf-gaussian-splats.js";
export type {
  ImageBitmapLike,
  ImageDecodeLike,
  ImageLoaderOptions,
} from "./loaders.js";
export {
  ImageAsset,
  binaryLoader,
  createImageLoader,
  jsonLoader,
  textLoader,
  createTextLoader,
} from "./loaders.js";

export {
  readModelArchive,
  writeModelArchive,
  type ModelArchive,
  type ModelArchiveEntry,
} from "./model-archive.js";
export { createGzipLoader } from "./gzip.js";
export type { GzipDecodeLike, GzipLoaderOptions, GzipReader } from "./gzip.js";
export {
  createBoundedPngDecoder,
  DEFAULT_IMAGE_WORKING_BYTES,
} from "./bounded-png.js";
export type { BoundedPngDecoderOptions } from "./bounded-png.js";
export { createBoundedJpegDecoder } from "./bounded-jpeg.js";
export type { BoundedJpegDecoderOptions } from "./bounded-jpeg.js";
export { createBoundedWebpDecoder } from "./bounded-webp.js";
export type { BoundedWebpDecoderOptions } from "./bounded-webp.js";
export { createBoundedAvifDecoder } from "./bounded-avif.js";
export type { BoundedAvifDecoderOptions } from "./bounded-avif.js";
export {
  BASIS_TARGET_CODES,
  createBoundedBasisTranscoder,
} from "./bounded-basis.js";
export type {
  BasisTextureFormat,
  BasisTextureSource,
  BasisTranscodeRequest,
  BasisTranscoder,
  BoundedBasisTranscoderOptions,
} from "./bounded-basis.js";
export {
  DRACO_COMPONENT_CODES,
  DRACO_INFO_BYTES,
  DRACO_MAX_ATTRIBUTES,
  createBoundedDracoDecoder,
} from "./bounded-draco.js";
export type {
  BoundedDracoDecoderOptions,
  DracoAttributeIds,
  DracoDecoder,
  DracoStreams,
} from "./bounded-draco.js";
export { KTX2_HEADER_BYTES, KTX2_IDENTIFIER, parseKtx2 } from "./ktx2.js";
export type {
  Ktx2BasisCodec,
  Ktx2Dfd,
  Ktx2Info,
  Ktx2Level,
  Ktx2ParseOptions,
  Ktx2Supercompression,
} from "./ktx2.js";
export {
  probeAvif,
  probeImage,
  probeJpeg,
  probePng,
  probeWebp,
} from "./image-probe.js";
export type { ImageDimensions } from "./image-probe.js";
export {
  createRhinoLoader,
  type RhinoAsset,
  type RhinoLight,
  type RhinoLoaderOptions,
  type RhinoObject,
  type RhinoPrimitive,
} from "./rhino.js";

export {
  createPcdLoader,
  type PcdAsset,
  type PcdLoaderOptions,
} from "./pcd.js";
export { createIesLoader, type IesProfile } from "./ies.js";
export {
  createPdbLoader,
  type PdbAsset,
  type PdbLoaderOptions,
} from "./pdb.js";
export {
  createXyzLoader,
  parseXyz,
  type XyzAsset,
  type XyzLoaderOptions,
} from "./xyz.js";
export {
  createImageLutLoader,
  parseImageLut,
  type ImageLutSource,
  type ImageLutOptions,
} from "./image-lut.js";
export {
  createVtkLoader,
  type VtkAsset,
  type VtkPrimitive,
  type VtkLoaderOptions,
} from "./vtk.js";
export {
  createDracoLoader,
  createDracoPrimitiveDecoder,
  type DracoFileAsset,
  type DracoFileDecoderModule,
} from "./draco.js";
export { limitWasmMemory } from "./wasm-memory.js";
export { createStlLoader } from "./stl.js";
export type { StlAsset, StlLoaderOptions, StlSolid } from "./stl.js";
export type {
  ThreeMfFunctionElement,
  ThreeMfImplicitFunction,
} from "./three-mf-implicit.js";
export type { ThreeMfLattice } from "./three-mf-lattice.js";
export type {
  ThreeMfExtension,
  ThreeMfExtensionContext,
} from "./three-mf-extension.js";
export {
  createThreeMfLoader,
  type ThreeMfAsset,
  type ThreeMfGeometry,
  type ThreeMfLoaderOptions,
  type ThreeMfObject,
  type ThreeMfProperties,
  type ThreeMfMetallicDisplay,
  type ThreeMfRange,
  type ThreeMfReference,
  type ThreeMfTexture,
} from "./three-mf.js";
export {
  createAmfLoader,
  type AmfAsset,
  type AmfColor,
  type AmfLoaderOptions,
  type AmfMaterial,
  type AmfObject,
  type AmfVolume,
} from "./amf.js";
export {
  createVoxLoader,
  createVoxVolumeLoader,
  createVoxChunkLoader,
  rebuildVoxChunk,
  type VoxChunk,
} from "./vox.js";
export type {
  VoxAsset,
  VoxModel,
  VoxNode,
  VoxLoaderOptions,
  VoxVolume,
} from "./vox.js";
export {
  createMtlLoader,
  type MtlLoaderOptions,
  type MtlMaterial,
  type MtlTexture,
} from "./mtl.js";
export { assetDirectory, resolveAssetUri } from "./asset-uri.js";
export { createObjLoader } from "./obj.js";
export type {
  ObjAsset,
  ObjLineData,
  ObjLoaderOptions,
  ObjPointData,
  ObjRange,
} from "./obj.js";
export { createExrLoader, exportExr } from "./exr.js";
export type {
  ExrImage,
  ExrLoader,
  ExrLoaderOptions,
  ExrExportOptions,
  ExrWindow,
  ExrCompression,
} from "./exr.js";
export { exportKtx2, type Ktx2Image } from "./ktx2-export.js";
export {
  createKtx2BlockLoader,
  type Ktx2BlockOptions,
  type Ktx2BlockAsset,
} from "./ktx2-block.js";
export {
  createKtx2ImageLoader,
  type Ktx2ImageAsset,
  type Ktx2ImageOptions,
} from "./ktx2-image.js";
export { exportRgbe } from "./rgbe-export.js";
export {
  createSplatLoader,
  type GaussianSplatAsset,
} from "./gaussian-splat.js";

export { createSpzLoader, type SpzAsset, type SpzOptions } from "./spz.js";
export {
  createPvrLoader,
  parsePvr,
  type PvrMip,
  type PvrTexture,
} from "./pvr.js";
export type {
  BlockTextureAsset,
  BlockTextureFileOptions,
} from "./legacy-block-loader.js";
export {
  createKtx1BlockLoader,
  type Ktx1BlockAsset,
  createKtx1TextureLoader,
  type Ktx1TextureOptions,
} from "./ktx1.js";
export {
  createDdsBlockLoader,
  createDdsTextureLoader,
  type DdsTextureOptions,
} from "./dds.js";
export { createTiffTextureLoader, type TiffTextureOptions } from "./tiff.js";
export { createTgaTextureLoader, type TgaTextureOptions } from "./tga.js";
export {
  createGaussianSplatPlyLoader,
  type GaussianSplatPlyAsset,
} from "./gaussian-splat-ply.js";
export { createPlyLoader } from "./ply.js";
export type { PlyAsset, PlyLoaderOptions, PlyPropertyArray } from "./ply.js";
export {
  createRgbeLoader,
  type RgbeAsset,
  type RgbeLoader,
  type RgbeLoaderOptions,
} from "./rgbe.js";
export {
  equirectangularToCube,
  type EquirectangularCubeOptions,
  type LinearCubeSource,
  type LinearPanorama,
} from "./equirectangular.js";
export {
  createCubeLutLoader,
  parseCubeLut,
  parse3dlLut,
  create3dlLutLoader,
  sampleCubeLut,
  cubeLutTextureSource,
  type CubeLut,
} from "./cube-lut.js";
export {
  createMddLoader,
  parseMdd,
  type MddAsset,
  type MddLoaderOptions,
} from "./mdd.js";

export {
  createBvhLoader,
  parseBvh,
  type BvhAsset,
  type BvhChannel,
  type BvhJoint,
} from "./bvh.js";

export {
  createNrrdLoader,
  sliceNrrd,
  renderNrrdSlice,
  nrrdSlicePlane,
  nrrdVoxelIndex,
  nrrdVoxelCoordinates,
  nrrdValueRange,
  nrrdWorldPoint,
  type NrrdVolume,
} from "./nrrd.js";

export {
  sliceNrrdAnatomical,
  sliceNrrdDisplay,
  type NrrdAnatomicalPlane,
} from "./nrrd-anatomical.js";
export {
  createTdsLoader,
  type TdsAsset,
  type TdsMesh,
  type TdsMap,
  type TdsMaterial,
} from "./tds.js";

export { createGcodeLoader, type GcodeAsset } from "./gcode.js";

export { createMd2Loader, type Md2Asset } from "./md2.js";

export { composeUsd, type UsdComposeOptions } from "./usd-compose.js";
export {
  createLwoLoader,
  parseLwoBuffer,
  type LwoAsset,
  type LwoLoaderOptions,
  type LwoLayer,
  type LwoPrimitive,
} from "./lwo.js";
export {
  createLdrawLoader,
  type LdrawAsset,
  type LdrawBatch,
  type LdrawColor,
  type LdrawOptions,
  type LdrawPart,
} from "./ldraw.js";
export { createUsdLoader, parseUsdBuffer, type UsdAsset } from "./usd.js";
export type { UsdListEdit } from "./usd-list.js";
export type { UsdValue, UsdProperty, UsdPrim, UsdLayer } from "./usda.js";
export { createKsplatLoader, type KsplatAsset } from "./ksplat.js";

export {
  createColladaMeshLoader,
  createColladaSceneLoader,
  type ColladaDocumentLoader,
  type ColladaMeshDraw,
} from "./collada-mesh.js";
export type {
  ColladaScene,
  ColladaSceneNode,
  ColladaGeometryInstance,
} from "./collada-visual.js";

export type { ColladaLight, ColladaCamera } from "./collada-optics.js";

export { sampleColladaMorph, type ColladaMorph } from "./collada-morph.js";

export { type ColladaSkin, type ColladaSkinInstance } from "./collada-skin.js";
export {
  sampleColladaSkin,
  sampleColladaSkinGeometry,
} from "./collada-skin-pose.js";
export {
  sampleColladaTrack,
  type ColladaAnimationTrack,
  type ColladaAnimationClip,
} from "./collada-animation.js";

export { applyColladaTransformAnimation } from "./collada-visual.js";

export type {
  ColladaMaterial,
  ColladaTextureBinding,
} from "./collada-material.js";
export {
  createUltraHdrLoader,
  type UltraHdrImage,
  type UltraHdrFloatImage,
  type UltraHdrLoader,
  type UltraHdrLoaderOptions,
} from "./ultra-hdr.js";

export { composeColladaJointMatrix } from "./collada-visual.js";
export type {
  ColladaJoint,
  ColladaJointBinding,
} from "./collada-kinematics.js";
export { createFbxLoader, type FbxMesh, type FbxAsset } from "./fbx.js";

export type { FbxTexture, FbxTextureSlot } from "./fbx-texture.js";
export type { FbxMaterial } from "./fbx-material.js";
export {
  setFbxMorphWeights,
  type FbxMorphChannel,
  type FbxShapeTarget,
} from "./fbx-shape.js";
export type { FbxRenderGeometry } from "./fbx-layers.js";
export type { FbxModel, FbxTransform } from "./fbx-model.js";

export {
  createVrmlLoader,
  type VrmlAsset,
  type VrmlSceneNode,
  type VrmlTransform,
  type VrmlCamera,
  type VrmlWorldInfo,
  type VrmlAppearance,
} from "./vrml.js";
export type { VrmlBackgroundLayer } from "./vrml-background.js";
export type { VrmlPixelImage } from "./vrml-pixels.js";
export type { VrmlGeometry } from "./vrml-geometry.js";

export type { VrmlPrimitive } from "./vrml-primitive.js";

export { createKmzLoader, type KmzAsset } from "./kmz.js";

export type {
  FbxCurve,
  FbxAnimationTrack,
  FbxAnimationStack,
} from "./fbx-animation.js";
export type { FbxSkin } from "./fbx-skin.js";
export type { LwoSurface, LwoImageMap } from "./lwo-surface.js";
export type { MaterialXExpression } from "./materialx-expression.js";
export type { MaterialXNumericOperator } from "./materialx-numeric.js";
