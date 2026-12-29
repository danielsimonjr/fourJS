import {
  CameraHelper,
  DirectionalLightHelper,
  HemisphereLightHelper,
  PointLightHelper,
  SpotLightHelper,
} from "fourJS";
import { sphereGeometry } from "fourJS/geometry";
import { createMeshPickable } from "fourJS/input";
import { UnlitMaterial } from "fourJS/materials";
import { Vector3, parseColor } from "fourJS/math";
import { Mesh } from "fourJS/render";
import {
  Bone,
  Camera,
  DirectionalLight,
  Group,
  HemisphereLight,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  SpotLight,
  getNodeWorldPosition,
  type Node,
} from "fourJS/scene";
import { buildObject, linearColor } from "./objects.ts";
import { buildImportedMesh } from "./imported-mesh.ts";
import type { Item, ViewSettings, Vec } from "./types.ts";

/** Construct native scene objects. Ambient contributions are accumulated on Scene. */
export function buildSceneNode(item: Item): Node {
  switch (item.kind) {
    case "Group":
      return item.bone ? new Bone() : new Group();
    case "Ambient Light":
      return new Group();
    case "Directional Light":
      return new DirectionalLight();
    case "Hemisphere Light":
      return new HemisphereLight();
    case "Point Light":
      return new PointLight();
    case "Spot Light":
      return new SpotLight();
    case "Perspective Camera":
      return new PerspectiveCamera();
    case "Orthographic Camera":
      return new OrthographicCamera();
    case "Mesh":
      return buildImportedMesh(item);
    default:
      return buildObject(item);
  }
}

/** Refresh a lens for the live canvas or a differently proportioned export. */
export function updateLens(node: Node, item: Item, aspect: number) {
  if (!(node instanceof Camera)) return;
  const lens = item.camera;
  node.near = Math.max(0.001, lens?.near ?? 0.1);
  node.far = Math.max(node.near + 0.01, lens?.far ?? 1000);
  if (node instanceof PerspectiveCamera) {
    node.zoom = lens?.zoom ?? 1;
    node.aspect = aspect;
    node.fieldOfView = ((lens?.fov ?? 50) * Math.PI) / 180;
  } else if (node instanceof OrthographicCamera) {
    node.zoom = lens?.zoom ?? 1;
    if (lens?.customFrustum) {
      node.left = lens.left ?? -3;
      node.right = lens.right ?? 3;
      node.top = lens.top ?? 3;
      node.bottom = lens.bottom ?? -3;
    } else {
      node.top = (lens?.size ?? 6) / 2;
      node.bottom = -node.top;
      node.right = node.top * aspect;
      node.left = -node.right;
    }
  }
  node.updateProjectionMatrix(node.projectionDepthRange);
}

/** Keep transform and user metadata on the assembly root, independent of its mesh count. */
export function updateNode(node: Node, item: Item, settings: ViewSettings) {
  node.name = item.name;
  node.visible = item.visible;
  node.metadata = {
    ...item.userData,
    editorId: item.id,
    editorAmbient:
      item.kind === "Ambient Light"
        ? {
            color: linearColor(item.color),
            intensity: item.light?.intensity ?? 1,
          }
        : undefined,
    gltfExtras: item.userData,
  };
  node.position.set(...item.position);
  node.scale.set(...item.scale);
  const [x, y, z] = item.rotation.map((n) => (n * Math.PI) / 180);
  node.rotation.setFromEuler({ x, y, z, order: "XYZ" });
  if (
    node instanceof DirectionalLight ||
    node instanceof PointLight ||
    node instanceof SpotLight ||
    node instanceof HemisphereLight
  ) {
    const [r, g, b] = linearColor(item.color);
    Object.assign(node.color, [r, g, b]);
    node.intensity = item.light?.intensity ?? 1;
    if (node instanceof HemisphereLight) {
      const [r, g, b] = linearColor(item.light?.groundColor ?? "#606080");
      Object.assign(node.groundColor, [r, g, b]);
    } else {
      node.shadow.mapSize = Number(settings.shadowResolution);
      node.shadow.intensity = item.light?.shadowIntensity ?? 1;
      node.shadow.bias =
        item.light?.shadowBias ??
        (node instanceof DirectionalLight ? 0.0015 : 0.001);
      node.shadow.normalBias = item.light?.shadowNormalBias ?? 0;
      node.shadow.radius = item.light?.shadowRadius ?? 1;
      node.castShadow =
        settings.shadows &&
        settings.shading === "realistic" &&
        !!item.castShadow;
    }
    if (node instanceof PointLight || node instanceof SpotLight) {
      node.range = item.light?.distance ?? 0;
      node.decay = item.light?.decay ?? 2;
    }
    if (node instanceof SpotLight) {
      node.outerConeAngle = Math.max(
        0.001,
        Math.min(Math.PI / 2, ((item.light?.angle ?? 30) * Math.PI) / 180),
      );
      node.innerConeAngle =
        node.outerConeAngle * (1 - (item.light?.penumbra ?? 0));
    }
  }
}

/** The helper and its clickable marker live outside the authored hierarchy. */
export function createGuide(node: Node, item: Item) {
  const helper =
    node instanceof Camera
      ? new CameraHelper(node, Math.max(1.5, node.near + 1))
      : node instanceof DirectionalLight
        ? new DirectionalLightHelper(node, 0.35)
        : node instanceof PointLight
          ? new PointLightHelper(node, 0.28)
          : node instanceof HemisphereLight
            ? new HemisphereLightHelper(node, 0.28)
            : node instanceof SpotLight
              ? new SpotLightHelper(node)
              : undefined;
  if (!helper && item.kind !== "Ambient Light" && !item.bone) return;
  const group = new Group();
  const marker = new Mesh(
    sphereGeometry({
      radius: item.bone ? 0.045 : 0.095,
      widthSegments: 12,
      heightSegments: 8,
    }),
    new UnlitMaterial(),
  );
  marker.castShadow = marker.receiveShadow = false;
  if (item.bone) {
    marker.material.depthTest = marker.material.depthWrite = false;
    marker.material.transparent = true;
    marker.renderOrder = 10002;
  }
  group.add(marker);
  if (helper) group.add(helper);
  const target = createMeshPickable(marker);
  function update(next: Item, enabled: boolean, selected: boolean) {
    group.visible = enabled;
    if (!enabled) return;
    getNodeWorldPosition(node, marker.position);
    marker.material.setColor(
      ...parseColor(
        item.bone
          ? selected
            ? "#ff9a18"
            : "#1fcdf0"
          : node instanceof Camera
            ? "#8054e8"
            : next.color,
      ),
    );
    if (helper instanceof CameraHelper)
      helper.farDistance = Math.max(1.5, helper.camera.near + 1);
    if (helper) {
      helper.update();
      // Helpers write a world matrix. Their parent is the identity guide group,
      // so retain the same matrix in the local transform for render interpolation.
      helper.transform.matrixAutoUpdate = false;
      helper.transform.setLocalMatrix(helper.transform.worldMatrix);
    }
  }
  function dispose() {
    helper?.dispose();
    marker.material.dispose();
    marker.geometry.dispose();
    marker.dispose();
  }
  return { group, target, update, dispose };
}

/** Diffuse sky and ground colors for each lighting environment. */
export function lighting(
  settings: ViewSettings,
  entries: Iterable<{ item: Item; root: Node; visible: boolean }>,
) {
  const ambient: Vec = [0, 0, 0],
    sky: Vec = [0, 0, 0],
    ground: Vec = [0, 0, 0];
  function add(out: Vec, col: readonly number[], intensity = 1) {
    for (let i = 0; i < 3; i++) out[i] += col[i] * intensity;
  }
  let directionals = 0,
    points = 0,
    casters = false;
  if (settings.shading === "realistic")
    for (const { root, item, visible } of entries) {
      if (!visible) continue;
      if (item.kind === "Ambient Light")
        add(ambient, linearColor(item.color), item.light?.intensity ?? 1);
      if (root instanceof HemisphereLight) {
        const direction = getNodeWorldPosition(root, new Vector3()).normalize()
          .y;
        const t = (1 + direction) / 2;
        add(sky, root.color, t * root.intensity);
        add(sky, root.groundColor, (1 - t) * root.intensity);
        add(ground, root.groundColor, t * root.intensity);
        add(ground, root.color, (1 - t) * root.intensity);
      }
      if (
        root instanceof DirectionalLight ||
        root instanceof PointLight ||
        root instanceof SpotLight
      ) {
        if (root instanceof DirectionalLight) directionals++;
        else points++;
        if (root.castShadow) casters = true;
      }
    }
  const environment = settings.environment;
  if (environment === "studio") {
    add(ambient, [0.224, 0.197, 0.2], settings.environmentIntensity);
    add(sky, [0.365, 0.365, 0.365], settings.environmentIntensity);
    add(ground, [0.135, 0.135, 0.135], settings.environmentIntensity);
  } else if (environment === "room") {
    add(ambient, [0.22, 0.18, 0.15], settings.environmentIntensity);
    add(sky, [0.57, 0.48, 0.39], settings.environmentIntensity);
    add(ground, [0.23, 0.19, 0.15], settings.environmentIntensity);
  } else if (environment === "outdoor") {
    add(ambient, [0.13, 0.16, 0.2], settings.environmentIntensity);
    add(sky, [0.38, 0.52, 0.7], settings.environmentIntensity);
    add(ground, [0.24, 0.23, 0.19], settings.environmentIntensity);
  } else if (environment === "none" && settings.shading !== "realistic")
    add(ambient, [0.22, 0.22, 0.22]);
  if (
    environment === "background" &&
    (settings.backgroundMode === "color" || !settings.backgroundImage)
  )
    add(
      ambient,
      linearColor(settings.background),
      settings.environmentIntensity,
    );
  const sun =
    directionals === 0 &&
    (environment === "studio" ||
      environment === "outdoor" ||
      environment === "room" ||
      (environment === "none" && settings.shading !== "realistic"));
  return {
    ambient,
    sky,
    ground,
    sun,
    casters,
    extra: Math.min(points, 8) + Math.min(Math.max(0, directionals - 1), 3),
  };
}
