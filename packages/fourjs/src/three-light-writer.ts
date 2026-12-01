import { Matrix4, Vector3 } from "@fourjs/math";
import {
  DirectionalLight,
  HemisphereLight,
  LightProbe,
  PointLight,
  RectAreaLight,
  SpotLight,
  resolveWorldTransform,
  type Node,
  type LightImageTexture,
} from "@fourjs/scene";
import {
  threeCameraLens,
  threeNodeUp,
  threeUpDirection,
} from "./three-camera-writer.js";
import { writeThreeColor } from "./three-color.js";
import {
  threeDirectionalLens,
  threeLightAdapter,
  threeLightTarget,
} from "./three-object-optics.js";

type Fields = Record<string, unknown>;

/** Converts native emitters and target frames into Three ObjectLoader light records. */
export function writeThreeLight(
  node: Node,
  out: Fields,
  options: {
    lightTexture?: (source: LightImageTexture) => string;
    textures?: readonly Fields[];
  },
): boolean {
  if (node instanceof LightProbe) {
    if (threeLightAdapter(node) === "ambient") {
      const rgb = node.sh.coefficients[0]
        .clone()
        .scale(1 / Math.sqrt(4 * Math.PI))
        .toArray();
      Object.assign(out, {
        type: "AmbientLight",
        color: writeThreeColor(rgb),
        intensity: node.intensity * Math.PI,
      });
    } else
      Object.assign(out, {
        type: "LightProbe",
        sh: node.sh.toArray([]),
        intensity: node.intensity,
      });
    return true;
  }
  if (!(
    node instanceof HemisphereLight ||
    node instanceof RectAreaLight ||
    node instanceof DirectionalLight ||
    node instanceof SpotLight ||
    node instanceof PointLight
  ))
    return false;
  out.color = writeThreeColor(node.color);
  out.intensity = node.intensity * Math.PI;
  if (node instanceof RectAreaLight) {
    Object.assign(out, {
      type: "RectAreaLight",
      intensity: node.intensity,
      width: node.width,
      height: node.height,
    });
  } else if (node instanceof HemisphereLight) {
    Object.assign(out, {
      type: "HemisphereLight",
      groundColor: writeThreeColor(node.groundColor),
    });
    if (threeLightAdapter(node) !== "hemisphere") {
      // Three uses the world-space position as the hemisphere axis. Preserve
      // the native transform on a grouping node so descendants keep their pose.
      const light = {
        ...out,
        uuid: node.id + "-emitter",
        name: node.name,
        matrixAutoUpdate: false,
      };
      const dir = node.getWorldUp(new Vector3());
      const local = dir.applyMatrix4(
        resolveWorldTransform(node).clone().invert(),
      );
      Object.assign(light, {
        matrix: Array.from(new Matrix4().makeTranslation(local).elements),
      });
      delete out.groundColor;
      delete out.color;
      delete out.intensity;
      Object.assign(out, { type: "Group", children: [light] });
    }
  } else {
    out.castShadow = node.castShadow;
    let projection: Fields;
    const optics =
      node instanceof SpotLight ? node.shadowProjection : undefined;
    if (node instanceof DirectionalLight) {
      out.type = "DirectionalLight";
      const lens = threeDirectionalLens(node),
        extent = node.shadow.extent;
      projection = {
        type: "OrthographicCamera",
        up: lens ? threeNodeUp(lens) : [0, 1, 0],
        ...(lens
          ? threeCameraLens(lens)
          : { left: -extent, right: extent, bottom: -extent, top: extent }),
      };
    } else {
      out.type = node instanceof SpotLight ? "SpotLight" : "PointLight";
      out.distance = node.range;
      out.decay = node.decay ?? 2;
      projection = {
        type: "PerspectiveCamera",
        up: threeUpDirection(node.shadow.cameraUp),
        fov:
          node instanceof SpotLight
            ? (node.outerConeAngle * 360 * (optics?.focus ?? 1)) / Math.PI
            : 90,
        aspect: optics?.aspect ?? 1,
      };
      if (node instanceof SpotLight) {
        if (node.projectorMap) {
          const uuid =
            options.lightTexture?.(node.projectorMap) ?? node.projectorMap.id;
          if (!options.textures?.some((t) => t.uuid === uuid))
            throw new RangeError(
              "Supply the texture definition for the spotlight image " + uuid,
            );
          out.map = uuid;
        }
        out.angle = node.outerConeAngle;
        out.penumbra = node.outerConeAngle
          ? 1 - node.innerConeAngle / node.outerConeAngle
          : 0;
      }
    }
    const shadow = node.shadow;
    out.shadow = {
      ...optics,
      mapSize: [shadow.mapSize, shadow.mapSize],
      bias: -shadow.bias,
      intensity: shadow.intensity,
      normalBias: shadow.normalBias,
      camera: {
        ...projection,
        uuid: node.id + "-shadow",
        near: shadow.near,
        far:
          node instanceof SpotLight && node.range > 0 ? node.range : shadow.far,
      },
    };
    if (node instanceof DirectionalLight || node instanceof SpotLight) {
      const target = threeLightTarget(node);
      if (target) out.target = target.id;
      else if (target === undefined) {
        out.target = node.id + "-target";
        out.children = [
          { uuid: out.target, type: "Object3D", position: [0, 0, -1] },
        ];
      }
    }
  }
  return true;
}
