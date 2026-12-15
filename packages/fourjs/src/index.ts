export { Sculptor, type SculptTool, type SculptSurface } from "./sculptor.js";
export { TileCreasedNormalsPlugin } from "./tile-creased-normals.js";
export { createVertexDirectionGuide } from "./vertex-direction-guide.js";
export { createCity, type CitySurface } from "./city-scene.js";
export { createMaterialXUnlitGraph } from "./materialx-sampled.js";
export { instantiateMaterialXSurface } from "./materialx.js";
export type { LwoMaterialOptions } from "./lwo-material.js";
export {
  instantiateLwo,
  createNativeLwoLoader,
  type NativeLwoLoaderOptions,
  type LwoInstance,
} from "./lwo.js";
export { DirectionalLightHelper } from "./directional-light-helper.js";
export { ArrowGuide, type ArrowGuideOptions } from "./arrow-guide.js";
export { PlaneGuide } from "./plane-guide.js";
export { createPanoramaPmrem } from "./panorama-pmrem.js";
export { instantiateFbx, type FbxInstance } from "./fbx.js";
// The umbrella package (§98): one namespace per workspace package, plus the
// §45 composition root, which is the only API `four` owns rather than re-exports.
export * as core from "@fourjs/core";
export * as math from "@fourjs/math";
export * as scene from "@fourjs/scene";
export * as geometry from "@fourjs/geometry";
export * as materials from "@fourjs/materials";
export * as assets from "@fourjs/assets";
export * as motion from "@fourjs/motion";
export * as input from "@fourjs/input";
export * as serialization from "@fourjs/serialization";
export * as diagnostics from "@fourjs/diagnostics";
export * as particles from "@fourjs/particles";
export * as text from "@fourjs/text";
export * as render from "@fourjs/render";
export * as animation from "@fourjs/animation";
export * as physics from "@fourjs/physics";
export * as renderWebgpu from "@fourjs/render-webgpu";
export * as renderWebgl from "@fourjs/render-webgl";
export * as renderCanvas from "@fourjs/render-canvas";
export * as renderSvg from "@fourjs/render-svg";
export * as ui from "@fourjs/ui";
export * as physicsRapier from "@fourjs/physics-rapier";
export * as physicsBox2d from "@fourjs/physics-box2d";
export * as physicsSoft from "@fourjs/physics-soft";
// @fourjs/physics-physjs is deliberately NOT re-exported from the root entry.
// Its dependency (@danielsimonjr/physjs -> mathts-functions -> mathts-workerpool)
// instantiates a Web Worker via `new URL("./worker.js", import.meta.url)`, so a
// namespace re-export here would make every bundle that imports "fourjs" emit
// that worker chunk (and Vite 8 drops its shared chunk, breaking `bun run size`
// on 2026-11-04). Import it from the "fourjs/physics-physjs" subpath instead.

export type {
  ApplicationEventMap,
  ApplicationOptions,
  PhysicsWorldContext,
  PhysicsWorldFactory,
  SurfaceObserver,
  SurfaceResize,
} from "./application.js";
export { Application, registerPhysicsWorld } from "./application.js";
export { readLiveResourceCounts } from "./live-resource-counts.js";

// §81's capability tokens (RFC 0002, A-3). Declared by their owning packages
// since 2026-08-29 (RFC 0002 §2's spelling) and re-exported here as the very
// same objects, so every import that predates the move keeps working —
// `plugins.ts` records the history and the identity argument.
export {
  ASSET_LOADERS,
  COMPONENT_SERIALIZERS,
  COMPUTE_WORKLOADS,
  EDITOR_TOOLS,
  RENDERER_REGISTRY,
  RENDER_GRAPH,
  SCENE_MIGRATIONS,
  SHADER_OPERATORS,
  SIMULATION_SYSTEMS,
  PATH_PLANNERS,
  SOLVER_REGISTRY,
  UI_CONTROLS,
} from "./plugins.js";
export type { EditorToolFactory } from "./plugins.js";
export { EditorToolRegistry } from "./plugins.js";

// §79 support for the engine's own node classes and components (A-14, PH-17,
// and the drawing tier — A-16, 2026-08-07). It lives here rather than in
// `@fourjs/serialization` for the reason that package's own header gives: the
// §3.1 matrix lets it see `core`/`math`/`scene` only, and the umbrella is the
// one place that may see `ui`, `render`, and `motion` too.
//
// Every `*_NODE_TYPE` the module writes is re-exported, so an application can
// name any type it may meet in a document (the six A-12 control names were
// missed when they shipped, 2026-08-07).
export type {
  SceneNodeTypeOptions,
  SceneNodeTypeSupport,
  SceneResourceCatalog,
  SceneSerializationSupport,
  UnknownResourcePolicy,
} from "./scene-serializers.js";
export {
  cloneSceneNode,
  copySceneNode,
  type SceneNodeCopyOptions,
} from "./scene-node-copy.js";
export {
  BUTTON_NODE_TYPE,
  CHECKBOX_NODE_TYPE,
  CIRCLE_NODE_TYPE,
  DIRECTIONAL_LIGHT_NODE_TYPE,
  HEMISPHERE_LIGHT_NODE_TYPE,
  RECT_AREA_LIGHT_NODE_TYPE,
  LIGHT_PROBE_NODE_TYPE,
  ELLIPSE_NODE_TYPE,
  IMAGE_NODE_TYPE,
  LABEL_NODE_TYPE,
  ORTHOGRAPHIC_CAMERA_NODE_TYPE,
  PANEL_NODE_TYPE,
  PATH_SHAPE_NODE_TYPE,
  PERSPECTIVE_CAMERA_NODE_TYPE,
  POINT_LIGHT_NODE_TYPE,
  POLYGON_NODE_TYPE,
  PROGRESS_NODE_TYPE,
  RADIO_BUTTON_NODE_TYPE,
  RECTANGLE_NODE_TYPE,
  REGULAR_POLYGON_NODE_TYPE,
  RENDERABLE_NODE_TYPE,
  RING_NODE_TYPE,
  SECTOR_NODE_TYPE,
  SLIDER_NODE_TYPE,
  SPOT_LIGHT_NODE_TYPE,
  SPRITE_NODE_TYPE,
  STAR_NODE_TYPE,
  TEXT_NODE_TYPE,
  TOGGLE_NODE_TYPE,
  composeSceneNodeTypes,
  registerPhysicsSerializers,
  registerRenderSerializers,
  registerSceneNodeTypes,
  registerShapeSerializers,
  registerTextSerializers,
  registerUISerializers,
  resourceCatalog,
  restoreNodeId,
} from "./scene-serializers.js";

// §49/§56's `Text` node (R-28, 2026-08-13) — the second API this package owns
// rather than re-exports, and `text-node.ts` records why the frozen §3.1 matrix
// leaves the umbrella as its only legal home.
export type { TextOptions } from "./text-node.js";
export { Text } from "./text-node.js";
export {
  SdfTextMaterial,
  type SdfTextMaterialOptions,
} from "./sdf-text-material.js";

// §82's `Four.ComputePass` (the Q3 promotion, 2026-08-29) — the named-map
// sugar over `@fourjs/render`'s ordered `ComputePassDescriptor`, in the
// umbrella because the spec's example spells it `Four.*` and the recorded
// WP-R1.8 decision assigns the named-map spelling here. Tree-shakes when
// unused; owns no device resource.
export type {
  ComputePassBindingEntry,
  ComputePassBindings,
  ComputePassOptions,
} from "./compute-pass.js";
export { ComputePass } from "./compute-pass.js";

// §78's glTF assembly (A-19, 2026-08-29): `@fourjs/assets` parses a glTF file
// into plain data (its §3.1 row is `core` alone), and the umbrella — the one
// package that sees geometry, materials, render, scene, and animation at
// once — assembles it into live nodes. `gltf.ts` records the argument and
// §78's sharing rule. Never referenced by `Application`; tree-shakes when
// unused.
export type { GltfInstance } from "./gltf.js";
export { instantiateVox, type VoxInstance } from "./vox.js";
export {
  instantiateTexturedUsd,
  type UsdImageOptions,
} from "./usd-textures.js";
export type { UsdTimeline } from "./usd-time.js";
export {
  createUsdSceneLoader,
  type UsdSceneLoaderOptions,
} from "./usd-loader.js";
export { instantiateUsd, type UsdInstance } from "./usd.js";
export { mergeLdrawParts } from "./merge-ldraw.js";
export { instantiateLdraw, type LdrawInstance } from "./ldraw.js";
export { instantiateAmf, type AmfInstance } from "./amf.js";
export { instantiateTexturedThreeMf } from "./three-mf-images.js";
export { instantiateThreeMf, type ThreeMfInstance } from "./three-mf.js";
export { instantiateGltf } from "./gltf.js";
export type {
  DecompressTexture,
  ExportTexturePixels,
  ExportTexturePixels as GltfTexturePixels,
} from "./export-texture-pixels.js";
export {
  exportMeshSceneGlb,
  exportMeshSceneGlbAsync,
  exportMeshSceneGltfAsync,
  type MeshSceneGlbAsyncOptions,
  exportMeshSceneGltf,
  type MeshSceneGlbOptions,
} from "./export-mesh-scene.js";

// §71's picking adapter (RFC 0005): a render-side `PickingService` presented
// as `@fourjs/input`'s render-free `PickProvider` seam. It lives here because
// the umbrella is the one layer that may name both sides — `pick-provider.ts`
// records the argument. Never referenced by `Application`; tree-shakes when
// unused.
export { createPickProvider } from "./pick-provider.js";

// A-16's remaining half: a §79 manifest is asynchronous (verified bytes),
// while `SceneResourceCatalog.get` is synchronous (deserialization is).
// `preloadManifestIntoCatalog` is the preload-then-catalog walk so callers
// do not write it by hand. `manifest-catalog.ts` records the argument.
// Never referenced by `Application`; tree-shakes when unused.
export type { PreloadManifestIntoCatalogOptions } from "./manifest-catalog.js";
export { preloadManifestIntoCatalog } from "./manifest-catalog.js";

export type { MeshSceneClip } from "./export-transform-clips.js";
export { unwrapMeshUVs, type SceneUvAtlas } from "./unwrap-mesh-uvs.js";
export { MeshletDraw } from "./meshlet-draw.js";
export { WebgpuMeshletDraw } from "./webgpu-meshlet-draw.js";
export {
  WebgpuVisibilityPass,
  type VisibilityDraw,
} from "./webgpu-visibility-pass.js";
export { WebgpuDepthPyramid } from "./webgpu-depth-pyramid.js";
export { CurveFlow, type CurveFlowOptions } from "./curve-flow.js";
export {
  InstancedCurveFlow,
  type InstancedCurveFlowOptions,
} from "./instanced-curve-flow.js";

export type {
  WebXRView,
  WebXRFrame,
  WebXRTransform,
  WebXRInputSource,
  WebXRLayer,
  WebXRSession,
  WebXRPresentationOptions,
  WebXRPresentation,
} from "./webxr.js";
export {
  WebXRController,
  WebXRHand,
  WebXRHandJoint,
  type WebXRControllerEvent,
  type WebXRAction,
} from "./webxr-input.js";
export type {
  WebXREnvironmentHit,
  WebXRHitTest,
  WebXRHitTestOptions,
} from "./webxr-hits.js";
export type {
  WebXRTrackable,
  WebXRHitSource,
  WebXRHitResult,
  WebXRHitRayOptions,
} from "./webxr-types.js";
export type {
  WebXRDepthFormat,
  WebXRDepthBinding,
  WebXRRuntimeCpuDepth,
  WebXRRuntimeGpuDepth,
  WebXRDepthInformation,
} from "./webxr-types.js";
export type { WebXRDepth, WebXRViewport } from "./webxr-depth.js";
export type { WebXRAnchor, WebXRAnchorOptions } from "./webxr-anchors.js";
export type { WebXRNativeAnchor } from "./webxr-types.js";
export type {
  WebXRProjectionLayer,
  WebXRProjectionSubImage,
  WebXRProjectionBinding,
  WebXRProjectionOptions,
} from "./webxr-layers.js";
export { startWebXRPresentation } from "./webxr.js";

export { exportMeshScenePly } from "./ply-scene.js";
export {
  exportMeshSceneUsdz,
  exportMeshSceneUsdzAsync,
  type UsdzExportOptions,
  type UsdzExportAsyncOptions,
} from "./usdz.js";
export { exportMeshSceneStl } from "./stl-scene.js";
export { exportMeshSceneObj } from "./obj-scene.js";
export {
  parseThreeMaterial,
  createThreeMaterialLoader,
  type ThreeMaterialAsset,
  type ThreeMaterialImportOptions,
} from "./three-material.js";
export {
  parseThreeShaderNode,
  type ThreeShaderExpression,
} from "./three-shader-node.js";
export {
  createThreeTextureLoader,
  parseThreeTextureResources,
  writeThreeTexture,
  type ThreeHostImage,
  type ThreeTextureBinding,
  type ThreeTextureImportOptions,
  type ThreeTextureJSONMeta,
  type ThreeTextureResources,
  type ThreeTextureUv,
  type ThreeTextureWriteOptions,
} from "./three-texture.js";
export { instantiateObj, type ObjTextureResolver } from "./obj-import.js";
export {
  createNativeObjLoader,
  type NativeObjLoaderOptions,
} from "./obj-loader.js";
export {
  exportRenderTargetKtx2,
  exportRenderTargetExr,
} from "./render-target-export.js";
export {
  renderTargetToAscii,
  type AsciiEffectOptions,
} from "./ascii-effect.js";
export { HemisphereLightHelper } from "./hemisphere-light-helper.js";
export { SkeletonGuide } from "./skeleton-guide.js";
export { CCDGuide } from "./ccd-guide.js";
export { StaticTriangleIndexHelper } from "./static-triangle-index-helper.js";
export { PointLightHelper } from "./point-light-helper.js";
export { SpotLightHelper } from "./spot-light-helper.js";
export { BoxGuide } from "./box-guide.js";
export { CameraHelper } from "./camera-helper.js";
export { CascadeShadowHelper } from "./cascade-shadow-helper.js";
export { LightProbeGridHelper } from "./light-probe-grid-helper.js";
export { createThreeAnimationLoader } from "./three-animation-loader.js";
export { createThreeBufferGeometryLoader } from "./three-buffer-geometry-loader.js";
export { instantiateBvh, type BvhInstance } from "./bvh.js";

export { bakeRetargetClip, type BakeRetargetOptions } from "./retarget-clip.js";

export {
  SceneCollisionIndex,
  type SceneTriangleSource,
} from "./scene-collision.js";

export { instantiateRhino } from "./rhino.js";

export {
  createTdsSceneLoader,
  type TdsSceneLoaderOptions,
} from "./tds-images.js";
export {
  instantiateTds,
  type TdsInstance,
  type TdsTextureResolver,
} from "./tds.js";

export type {
  WebXRCompositionLayer,
  WebXRLayerRequest,
  WebXRMediaInit,
  WebXRMediaShape,
  WebXRMediaBinding,
  WebXRShapeInit,
  WebXRShapeBinding,
  WebXRShape,
} from "./webxr-composition.js";
export { reduceSceneVertices } from "./reduce-scene-vertices.js";
export {
  instantiateCollada,
  type ColladaInstance,
  type ColladaMorphInstance,
} from "./collada.js";

export { instantiateVrml, type VrmlInstance } from "./vrml.js";

export type { ColladaJointControl } from "./collada-joints.js";
export {
  createKmzSceneLoader,
  createNativeColladaLoader,
  instantiateTexturedCollada,
  type ColladaImageOptions,
  type KmzSceneLoaderOptions,
} from "./collada-images.js";
export type { ColladaTextures } from "./collada.js";

export { collectVertexDirections } from "./vertex-directions.js";

export { collectLightGuide, type LightGuideOptions } from "./light-guides.js";

export {
  createAnimationPathGuide,
  type AnimationPathGuideOptions,
} from "./animation-path-guide.js";

export type { FbxAnimationTarget } from "./fbx-animation.js";
export { createCanvasElement } from "./canvas-element.js";
export { FrameTimer } from "./frame-timer.js";
export {
  PointerLockControls,
  type PointerLockSurface,
} from "./pointer-lock-controls.js";
export { createGroundedSkybox } from "./grounded-skybox.js";
export { createColorEnvironment } from "./color-environment.js";
export { DebugEnvironment } from "./debug-environment.js";
export { RoomEnvironment } from "./room-environment.js";
export {
  collectAudioConeGuide,
  type AudioConeGuideOptions,
} from "./audio-cone-guide.js";
export { TextureHelper } from "./texture-helper.js";
export {
  ArcballControls,
  type ArcballClock,
  type ArcballClipboard,
} from "./arcball-controls.js";
export { ArcballGizmo } from "./arcball-gizmo.js";
export { TrackballControls } from "./trackball-controls.js";
export {
  MapControls,
  OrbitControls,
  type MapControlSurface,
} from "./map-controls.js";
export { TransformGizmo } from "./transform-gizmo.js";

export { ViewHelper, type ViewDirection } from "./view-helper.js";
export { StaticBoxContact } from "@fourjs/input";
export { PlanarSurface, type PlanarSurfaceOptions } from "./planar-surface.js";
export { WaterSurface, type WaterSurfaceOptions } from "./water.js";
export type {
  SunlitWaterOptions,
  FlowWaterOptions,
  WaterShadingOptions,
} from "./water-material.js";

export {
  CSS2DObject,
  CSS2DRenderer,
  CSS3DRenderer,
  CSS3DObject,
  CSS3DSprite,
  type CssElement,
  type CssRendererOptions,
} from "./css-renderer.js";

export { SelectionBox } from "./selection-box.js";
export { HTMLMesh } from "./html-mesh.js";
export type { HtmlMeshElement } from "./html-mesh-dom.js";
export { InteractionManager } from "./interaction-manager.js";
export {
  InteractiveGroup,
  type SurfaceInteraction,
} from "./interactive-group.js";

export {
  parseThreeObject,
  createThreeObjectLoader,
  type ThreeObjectAsset,
  type ThreeObjectImportOptions,
} from "./three-object.js";
export type { ThreeGeometryReader } from "./three-primitive.js";

export {
  SceneRaycaster,
  type SceneRayHit,
  type SceneRaycastObject,
} from "./scene-raycaster.js";
export {
  writeThreeCamera,
  type ThreeCameraRecord,
} from "./three-camera-writer.js";

export {
  createSkyscraper,
  skyscraperColor,
  Skyscraper,
  type SkyscraperSurfaceOptions,
} from "./skyscraper.js";

export { createTree } from "./tree.js";
export {
  createTreeMaterial,
  treeBarkGrain,
  type TreeBarkOptions,
} from "./tree-bark.js";
export {
  writeThreeObject,
  type ThreeSceneWriteOptions,
} from "./three-scene-writer.js";
export {
  streetlightGeometry,
  trafficlightGeometry,
  trashcanGeometry,
  benchGeometry,
  hydrantGeometry,
} from "./city-furniture.js";
export { streetTreeGeometry } from "./city-street-tree.js";
export { sidewalkGeometry } from "./city-sidewalk.js";
export { pedestrianGeometry, pedestrianInstances } from "./city-pedestrian.js";
export { createCityCarSurface } from "./city-car-surface.js";
export { carGeometry, carInstances } from "./city-car.js";
export {
  createCubeTextureLoader,
  type CubeTextureLoadOptions,
} from "./cube-texture-loader.js";
export { Md2Character, type Md2CharacterParts } from "./md2-character.js";
export {
  Md2CharacterComplex,
  type Md2Behaviors,
  type Md2Controls,
} from "./md2-character-complex.js";
export { loadMd2CharacterParts } from "./md2-character-loader.js";
export { MorphBlendPlayback } from "./morph-playback.js";
export { MorphClipPlayback } from "./morph-clip-playback.js";
export { SsrGroundReflector } from "./ssr-ground-reflector.js";

export { bakeSvgFillTexture } from "./svg-fill-texture.js";
export { createMeshesFromInstances } from "./instance-mesh-group.js";
export {
  createMeshesFromMaterialGroups,
  createMultiMaterialObject,
} from "./material-mesh-groups.js";

export { createSvgSolidPaintMaterial } from "./svg-solid-paint.js";
export {
  createSceneVoxelVolume,
  type SceneVoxelVolumeOptions,
} from "./scene-voxel-volume.js";
export {
  collectVoxelSceneTriangles,
  type VoxelSceneTriangle,
  type VoxelSceneOptions,
} from "./voxel-scene.js";
