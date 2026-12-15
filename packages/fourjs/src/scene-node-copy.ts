import { Matrix3, Matrix4 } from "@fourjs/math";
import type { Material } from "@fourjs/materials";
import {
  Bone,
  Camera,
  DirectionalLight,
  SunLight,
  BundleGroup,
  Group,
  Gyroscope,
  HemisphereLight,
  LightProbe,
  LOD,
  Node,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  PunctualLight,
  RectAreaLight,
  Scene,
  SpotLight,
  setNodeWorldMatrix,
} from "@fourjs/scene";
import {
  BatchedMesh,
  CameraFacingSprite,
  PointCloud,
  Sprite,
  Mesh,
  Renderable,
  getCubeBackgroundSettings,
  getEnvironmentIntensity,
  getEnvironmentLight,
  getSceneBackgroundColor,
  getSceneBackgroundDefaults,
  setSceneBackgroundDefaults,
  getSceneFog,
  getSceneTextureBackground,
  setCubeBackground,
  setEnvironmentLight,
  setSceneBackgroundColor,
  setSceneFog,
  setSceneTextureBackground,
} from "@fourjs/render";
import type { ComponentSerializerRegistry } from "@fourjs/serialization";
import { registerSceneNodeTypes } from "./scene-serializers.js";

/** Controls descendant copying and serialization of application-defined components. */
export interface SceneNodeCopyOptions {
  recursive?: boolean;
  components?: ComponentSerializerRegistry;
}
/** Constructs an independent node of the same supported native class, sharing mesh assets. */
export function cloneSceneNode<T extends Node>(
  source: T,
  options: SceneNodeCopyOptions = {},
): T {
  let node: Node;
  if (source instanceof Mesh && source.constructor === Mesh)
    node = new Mesh(
      source.bindGeometry,
      source.material as Material | readonly Material[],
    );
  else if (
    source instanceof BatchedMesh &&
    source.constructor === BatchedMesh
  ) {
    const batch = new BatchedMesh(source.material as Material, {
      sortMode: source.sortMode,
      perObjectFrustumCulled: source.perObjectFrustumCulled,
    });
    try {
      for (const id of source.geometryIds())
        batch.addGeometry(source.getGeometryAt(id)!, id);
      if (source.instanceColorsAllocated) batch.markInstanceColorsAllocated();
      const matrix = new Matrix4();
      for (const id of source.instanceIds()) {
        batch.addInstance(source.getGeometryIdAt(id), id);
        batch.setMatrixAt(id, source.getMatrixAt(id, matrix));
        if (source.instanceColorsAllocated)
          batch.setColorAt(id, source.getColorAt(id));
        batch.setVisibleAt(id, source.getVisibleAt(id));
        const { start, count } = source.getDrawRangeAt(id);
        batch.setDrawRangeAt(id, start, count);
      }
    } catch (error) {
      batch.dispose();
      throw error;
    }
    node = batch;
  } else if (source instanceof PointCloud && source.constructor === PointCloud)
    node = new PointCloud(source.source, source.material);
  else if (
    source instanceof Sprite &&
    [Sprite, CameraFacingSprite].some((type) => source.constructor === type)
  ) {
    const settings = {
      width: source.width,
      height: source.height,
      anchor: source.anchor,
      frame: source.frame ?? undefined,
      uvMatrix: source.uvMatrix?.clone(),
    };
    node =
      source instanceof CameraFacingSprite
        ? new CameraFacingSprite(source.material, {
            ...settings,
            billboardMode: source.billboardMode,
            sizeMode: source.sizeMode,
            screenRotation: source.screenRotation,
            sizeAttenuation: source.sizeAttenuation,
          })
        : new Sprite(source.material, settings);
  } else if (source instanceof Renderable && source.constructor === Renderable)
    node = new Renderable(
      source.geometry,
      source.material as Material | readonly Material[],
    );
  else {
    const type = constructors.find((type) => type === source.constructor);
    if (!type)
      throw new TypeError(
        `Cannot clone unregistered node class ${source.constructor.name}.`,
      );
    node = new type();
  }
  return copyAuthoredState(node, source, options) as T;
}
const constructors = [
  BundleGroup,
  Group,
  Scene,
  Bone,
  Gyroscope,
  LOD,
  PerspectiveCamera,
  OrthographicCamera,
  DirectionalLight,
  SunLight,
  PointLight,
  SpotLight,
  HemisphereLight,
  RectAreaLight,
  LightProbe,
] as const;

function copyRootSettings(target: Node, source: Node): void {
  const color = getSceneBackgroundColor(source),
    fog = getSceneFog(source),
    cube = getCubeBackgroundSettings(source),
    env = getEnvironmentLight(source),
    flat = getSceneTextureBackground(source);
  setSceneBackgroundDefaults(
    target,
    getSceneBackgroundDefaults(source) ?? null,
  );
  setSceneBackgroundColor(
    target,
    color ? [color[0], color[1], color[2]] : null,
  );
  setSceneFog(target, fog ? { ...fog, color: [...fog.color] } : null);
  setCubeBackground(
    target,
    cube?.texture ?? null,
    cube && {
      intensity: cube.intensity,
      blurriness: cube.blurriness,
      rotation: cube.rotation,
    },
  );
  setEnvironmentLight(
    target,
    env?.texture ?? null,
    getEnvironmentIntensity(source),
    env?.rotation,
  );
  const uv = flat?.transform.elements;
  setSceneTextureBackground(
    target,
    flat?.texture ?? null,
    flat && {
      intensity: flat.intensity,
      matrix:
        uv &&
        new Matrix3().set(uv[0], uv[4], uv[12], uv[1], uv[5], uv[13], 0, 0, 1),
    },
  );
}
function copyLocalState(target: Node, source: Node): void {
  const from = source.transform,
    to = target.transform;
  target.name = source.name;
  target.visible = source.visible;
  target.enabled = source.enabled;
  target.opacity = source.opacity;
  target.layers = source.layers;
  if (source.hasCustomUp) target.up.copy(source.up);
  else if (target.hasCustomUp) target.up.set(0, 1, 0);
  if (target instanceof Group && source instanceof Group)
    target.groupRenderOrder = source.groupRenderOrder;
  if (target instanceof BundleGroup && source instanceof BundleGroup)
    target.static = source.static;
  target.clip = source.clip;
  target.hitTestMode = source.hitTestMode;
  target.tags = new Set(source.tags);
  target.metadata = structuredClone(source.metadata);
  to.position.copy(from.position);
  to.rotation.copy(from.rotation);
  to.scale.copy(from.scale);
  to.pivot.copy(from.pivot);
  to.matrixAutoUpdate = from.matrixAutoUpdate;
  to.localMatrix.copy(from.localMatrix);
  setNodeWorldMatrix(target, from.worldMatrix);
  to.matrixWorldAutoUpdate = from.matrixWorldAutoUpdate;
  target.transformAuthority = source.transformAuthority;
}
function copyTypedState(target: Node, source: Node): void {
  if (target instanceof Renderable && source instanceof Renderable) {
    const m = source.material as Material | readonly Material[];
    target.material = Array.isArray(m) ? m.slice() : m;
    if (target instanceof Mesh && source instanceof Mesh) {
      target.geometry = source.bindGeometry;
      target.skinningMode = source.preferredSkinningMode;
      target.skeleton = source.skeleton;
    } else if (!(
      target instanceof Sprite ||
      target instanceof PointCloud ||
      target instanceof BatchedMesh
    )) {
      // Sprites, point clouds and batches own their view-dependent geometry.
      target.geometry = source.geometry;
    }
    target.depthMode = source.depthMode;
    target.renderLayer = source.renderLayer;
    target.renderOrder = source.renderOrder;
    target.castShadow = source.castShadow;
    target.receiveShadow = source.receiveShadow;
    target.frustumCulled = source.frustumCulled;
    target.scissor = source.scissor && { ...source.scissor };
  }
  if (target instanceof Scene && source instanceof Scene) {
    Object.assign(target.ambientLight, source.ambientLight);
    target.overrideMaterial = source.overrideMaterial;
  }
  if (target instanceof Camera && source instanceof Camera) {
    target.near = source.near;
    target.far = source.far;
    target.ignoreViewScale = source.ignoreViewScale;
    target.projectionDepthRange = source.projectionDepthRange;
    target.projectionMatrix.copy(source.projectionMatrix);
    target.inverseProjectionMatrix.copy(source.inverseProjectionMatrix);
    target.viewMatrix.copy(source.viewMatrix);
  }
  if (
    target instanceof PerspectiveCamera &&
    source instanceof PerspectiveCamera
  ) {
    target.fieldOfView = source.fieldOfView;
    target.aspect = source.aspect;
    target.autoAspect = source.autoAspect;
    target.filmGauge = source.filmGauge;
    target.filmOffset = source.filmOffset;
    target.focus = source.focus;
    target.zoom = source.zoom;
    target.view = source.view && { ...source.view };
  }
  if (
    target instanceof OrthographicCamera &&
    source instanceof OrthographicCamera
  ) {
    target.left = source.left;
    target.right = source.right;
    target.top = source.top;
    target.bottom = source.bottom;
    target.zoom = source.zoom;
    target.view = source.view && { ...source.view };
  }
  if (target instanceof LOD && source instanceof LOD)
    target.autoUpdate = source.autoUpdate;
  const lights = [
    DirectionalLight,
    PunctualLight,
    RectAreaLight,
    HemisphereLight,
  ] as const;
  function colored(
    n: Node,
  ): n is DirectionalLight | PunctualLight | RectAreaLight | HemisphereLight {
    return lights.some((t) => n instanceof t);
  }
  if (colored(target) && colored(source)) {
    Object.assign(target.color, source.color);
    target.intensity = source.intensity;
  }
  if (target instanceof RectAreaLight && source instanceof RectAreaLight) {
    target.width = source.width;
    target.height = source.height;
  }
  if (target instanceof HemisphereLight && source instanceof HemisphereLight)
    Object.assign(target.groundColor, source.groundColor);
  if (target instanceof LightProbe && source instanceof LightProbe) {
    target.sh.copy(source.sh);
    target.intensity = source.intensity;
  }
  if (
    (target instanceof DirectionalLight || target instanceof PunctualLight) &&
    (source instanceof DirectionalLight || source instanceof PunctualLight)
  ) {
    target.castShadow = source.castShadow;
    const a = target.shadow,
      b = source.shadow;
    a.mapSize = b.mapSize;
    a.mapType = b.mapType;
    a.radius = b.radius;
    a.blurSamples = b.blurSamples;
    a.bias = b.bias;
    a.intensity = b.intensity;
    a.autoUpdate = b.autoUpdate;
    a.needsUpdate = b.needsUpdate;
    a.normalBias = b.normalBias;
    // Each setter checks its counterpart, so widen the interval before moving it.
    a.far = Math.max(a.far, b.far);
    a.near = b.near;
    a.far = b.far;
  }
  if (
    target instanceof DirectionalLight &&
    source instanceof DirectionalLight
  ) {
    const a = target.shadow,
      b = source.shadow;
    a.extent = b.extent;
    a.cascades = b.cascades;
    a.cascadeLambda = b.cascadeLambda;
    a.cascadeDistance = b.cascadeDistance;
    a.cascadeFade = b.cascadeFade;
    a.cascadeBreaks = b.cascadeBreaks;
  }
  if (target instanceof PunctualLight && source instanceof PunctualLight) {
    target.shadow.cameraUp = source.shadow.cameraUp?.clone();
    target.range = source.range;
    target.decay = source.decay;
  }
  if (target instanceof SpotLight && source instanceof SpotLight) {
    target.innerConeAngle = source.innerConeAngle;
    target.outerConeAngle = source.outerConeAngle;
    target.projector = source.projector;
    target.projectorMap = source.projectorMap;
    target.iesMap = source.iesMap;
    target.shadowProjection = source.shadowProjection && {
      ...source.shadowProjection,
    };
  }
}

/** Copies authored state onto a same-class destination. Keeps the destination ID, parent,
 * listeners and existing children. Recursive copies append independently cloned descendants.
 * Mesh geometry, materials and skeleton bindings remain shared resources. */
export function copySceneNode<T extends Node>(
  target: T,
  source: Node,
  options: SceneNodeCopyOptions = {},
): T {
  if (target === source || target.constructor !== source.constructor)
    throw new TypeError(
      "Scene node copy needs distinct nodes of the same class.",
    );
  if (
    !constructors.some((t) => source.constructor === t) &&
    source.constructor !== Mesh &&
    source.constructor !== Renderable
  )
    throw new TypeError(
      `Cannot copy unregistered node class ${source.constructor.name}.`,
    );
  return copyAuthoredState(target, source, options);
}

function copyAuthoredState<T extends Node>(
  target: T,
  source: Node,
  options: SceneNodeCopyOptions,
): T {
  let registry = options.components;
  const list = Array.from(source.components);
  if (list.length) registry ??= registerSceneNodeTypes().components;
  const staged =
    registry
      ?.serializeComponents(source)
      .map((doc) => registry.deserializeComponent(doc, target)!) ?? [];
  const children =
    options.recursive !== false
      ? source.children.map((child) =>
          cloneSceneNode(child, { ...options, components: registry }),
        )
      : [];
  copyLocalState(target, source);
  copyTypedState(target, source);
  copyRootSettings(target, source);
  for (const c of Array.from(target.components)) target.removeComponent(c);
  for (const c of staged) target.addComponent(c);
  for (const [i, child] of children.entries()) {
    const original = source.children[i];
    const level =
      source instanceof LOD
        ? source.levels.find((l) => l.node === original)
        : undefined;
    if (target instanceof LOD && source instanceof LOD && level) {
      target.addLevel(child, level.distance, level.hysteresis);
      if (source.initialLevel === original) target.initialLevel = child;
    } else target.add(child);
  }
  return target;
}
