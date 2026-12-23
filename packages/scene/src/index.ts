export { SunLight } from "./sun-light.js";
export { setSpotShadowProjection } from "./spot-shadow-projection.js";
export { getLightPower, setLightPower } from "./light-power.js";
export { LightProbeGrid } from "./light-probe-grid.js";
export const PACKAGE_NAME = "@fourjs/scene";

export type { AuthorityNode, TransformAuthority } from "./authority.js";
export {
  DEFAULT_TRANSFORM_AUTHORITY,
  TRANSFORM_AUTHORITIES,
  beginOwnedTransformWrite,
  endOwnedTransformWrite,
  isOwnedTransformWrite,
  runOwnedTransformWrite,
  warnApplicationTransformWrite,
  warnAuthorityConflict,
} from "./authority.js";
export type {
  CameraViewOffset,
  OrthographicCameraOptions,
  PerspectiveCameraOptions,
} from "./camera.js";
export {
  estimateCameraWindowFieldOfView,
  frameCameraWindow,
} from "./window-camera.js";
export {
  getCameraViewBounds,
  projectWorldToNdc,
  unprojectNdcToWorld,
  getCameraViewSize,
} from "./camera-framing.js";
export {
  Camera,
  copyCameraProjection,
  OrthographicCamera,
  PerspectiveCamera,
} from "./camera.js";
export { ObliqueCamera, type ObliqueCameraOptions } from "./oblique-camera.js";
export type {
  ScreenCameraOptions,
  ScreenOrigin,
  ScreenUnits,
  SurfaceSizedCamera,
} from "./screen-camera.js";
export {
  DEFAULT_SCREEN_FAR,
  DEFAULT_SCREEN_NEAR,
  DEFAULT_SCREEN_ORIGIN,
  DEFAULT_SCREEN_UNITS,
  SCREEN_ORIGINS,
  SCREEN_UNITS,
  ScreenCamera,
} from "./screen-camera.js";
export type { TrackballRigOptions } from "./trackball.js";
export { DEFAULT_TRACKBALL_RADIUS, TrackballRig } from "./trackball.js";
export { Gyroscope } from "./gyroscope.js";
export { Group, BundleGroup, getGroupRenderOrder } from "./group.js";
export { LOD, isLODGroup, isLODVisible, type LODLevel } from "./lod.js";
export type {
  NodeSpaceOptions,
  NodeSpaceSerializerShape,
} from "./node-space.js";
export { NODE_SPACE_SERIALIZER, NodeSpace } from "./node-space.js";
export type { LayerMask, LayeredNode } from "./layers.js";
export {
  ALL_LAYERS,
  DEFAULT_LAYER,
  DEFAULT_LAYER_MASK,
  DEFAULT_LAYER_NAME,
  LAYER_COUNT,
  NO_LAYERS,
  applyLayers,
  assertLayerMask,
  defineLayer,
  isLayerMask,
  layerIndex,
  layerMask,
  layerMaskNames,
  layerName,
  layerNames,
  layersMatch,
  resetLayers,
} from "./layers.js";
export type {
  ColorRGB,
  DirectionalLightOptions,
  HemisphereLightOptions,
  RectAreaLightOptions,
  LightColorInput,
  DirectionalLightShadowOptions,
  PunctualLightOptions,
  PunctualLightShadowOptions,
  SpotLightOptions,
  IesAngularTexture,
  LightImageTexture,
} from "./light.js";
export {
  MAXIMUM_SHADOW_MAP_SIZE,
  DirectionalLight,
  DirectionalLightShadow,
  HemisphereLight,
  RectAreaLight,
  LightProbe,
  PointLight,
  PunctualLight,
  PunctualLightShadow,
  SpotLight,
} from "./light.js";
export type {
  PoseSnapshotSystem,
  SnapshotSystemOptions,
} from "./interpolation.js";
export {
  POSE_SNAPSHOT_PRIORITY,
  PoseBuffer,
  createSnapshotSystem,
} from "./interpolation.js";
export type {
  HitTestMode,
  NodeEventMap,
  NodeHierarchyEvent,
  NodeOptions,
  NodeType,
} from "./node.js";
export { MAXIMUM_SCENE_DEPTH, Node, restoreNodeId } from "./node.js";
export { PoseTarget } from "./pose-target.js";
export { SkeletonRetarget, type RetargetOptions } from "./retarget.js";
export {
  captureSkeletonBindPose,
  restoreSkeletonBindPose,
} from "./bind-pose.js";
export type { MorphWeightsSerializerShape } from "./skeleton.js";
export {
  Bone,
  MORPH_WEIGHTS_SERIALIZER,
  MorphWeights,
  Skeleton,
} from "./skeleton.js";
export { Scene, QueryableScene, type SceneMaterial } from "./scene.js";
export { SceneIndex } from "./scene-index.js";
export { Transform } from "./transform.js";
export type { Viewport } from "./viewport.js";
export { createFullscreenViewport, createStereoViewports } from "./viewport.js";
export type { WorldTransformStats } from "./world-transforms.js";
export {
  resolveWorldTransform,
  resolveWorldTransforms,
} from "./world-transforms.js";

export {
  PlanarReflectionCamera,
  PlanarRefractionCamera,
} from "./planar-reflection.js";
export { StereoCamera, type StereoCameraOptions } from "./stereo-camera.js";
export {
  findNodeByProperty,
  findNodesByProperty,
  walkAncestors,
  walkSubtree,
} from "./traversal.js";
export {
  localToWorld,
  worldToLocal,
  reparentPreservingWorld,
} from "./reparent.js";
export { copyCamera } from "./camera-copy.js";
export {
  applyNodeMatrix4,
  rotateNodeOnAxis,
  translateNodeOnAxis,
  setNodeWorldMatrix,
  getNodeWorldPosition,
  getNodeWorldQuaternion,
  getNodeWorldScale,
} from "./node-transform-operations.js";

export { appendNodeChild, clearNodeChildren } from "./child-operations.js";
export { NodeSpaceView, type NodeSpaceFrame } from "./node-space-view.js";
