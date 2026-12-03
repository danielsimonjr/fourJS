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

/**
 * Rejects a light scalar that Object JSON cannot hold.
 *
 * `JSON.stringify` turns `NaN` and the infinities into `null`, so an exported
 * record with `"intensity": null` would reload in r187 as `1` (or, for a cone
 * angle, as `NaN` through `SpotLightShadow`'s `fov`) — a corrupt document
 * leaving the engine silently. The reader rejects the same shapes on import.
 */
function finite(name: string, value: number): number {
  if (!Number.isFinite(value))
    throw new RangeError(
      "Three light JSON requires a finite " +
        name +
        "; got " +
        String(value) +
        ".",
    );
  return value;
}

/** Like `finite`, but rejects overflow after the r187 scale (for example ×π). */
function finiteScaled(name: string, value: number, scale: number): number {
  const scaled = finite(name, value) * scale;
  if (!Number.isFinite(scaled))
    throw new RangeError(
      "Three light JSON requires a finite " +
        name +
        " after scaling; got " +
        String(scaled) +
        ".",
    );
  return scaled;
}

/** Rejects any number in a light record that `JSON.stringify` would turn into null. */
function assertWrittenFinite(record: Fields, path = ""): void {
  for (const key of Object.keys(record)) {
    const value: unknown = record[key];
    const label = path ? `${path}.${key}` : key;
    if (typeof value === "number") {
      if (!Number.isFinite(value))
        throw new RangeError(
          "Three light JSON requires a finite " + label + ".",
        );
    } else if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const item: unknown = value[i];
        if (typeof item === "number" && !Number.isFinite(item))
          throw new RangeError(
            "Three light JSON requires a finite " + label + "[" + i + "].",
          );
        else if (item && typeof item === "object")
          assertWrittenFinite(item as Fields, `${label}[${i}]`);
      }
    } else if (value && typeof value === "object")
      assertWrittenFinite(value as Fields, label);
  }
}

/** Rejects a native light colour component that Object JSON cannot hold. */
function finiteColor(name: string, color: ArrayLike<number>) {
  for (let i = 0; i < 3; i++)
    if (!Number.isFinite(color[i]))
      throw new RangeError(
        "Three light JSON requires a finite " +
          name +
          " channel; got " +
          String(color[i]) +
          ".",
      );
}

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
    const sh = node.sh.toArray([]);
    for (let i = 0; i < sh.length; i++)
      if (!Number.isFinite(sh[i]))
        throw new RangeError(
          "Three light probe JSON requires 27 finite coefficients.",
        );
    if (threeLightAdapter(node) === "ambient") {
      const rgb = node.sh.coefficients[0]
        .clone()
        .scale(1 / Math.sqrt(4 * Math.PI))
        .toArray();
      Object.assign(out, {
        type: "AmbientLight",
        color: writeThreeColor(rgb),
        intensity: finiteScaled("ambient intensity", node.intensity, Math.PI),
      });
    } else
      Object.assign(out, {
        type: "LightProbe",
        sh,
        intensity: finite("probe intensity", node.intensity),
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
  finiteColor("colour", node.color);
  out.intensity = finiteScaled("intensity", node.intensity, Math.PI);
  if (node instanceof RectAreaLight) {
    Object.assign(out, {
      type: "RectAreaLight",
      intensity: finite("intensity", node.intensity),
      width: finite("width", node.width),
      height: finite("height", node.height),
    });
  } else if (node instanceof HemisphereLight) {
    finiteColor("ground colour", node.groundColor);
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
      out.distance = finite("distance", node.range);
      out.decay = finite("decay", node.decay ?? 2);
      projection = {
        type: "PerspectiveCamera",
        up: threeUpDirection(node.shadow.cameraUp),
        fov:
          node instanceof SpotLight
            ? finiteScaled(
                "spot shadow fov",
                (finite("outer cone angle", node.outerConeAngle) *
                  360 *
                  (optics?.focus ?? 1)) /
                  Math.PI,
                1,
              )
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
        const outer = finite("outer cone angle", node.outerConeAngle);
        out.angle = outer;
        out.penumbra =
          outer === 0
            ? 0
            : finite(
                "spot penumbra",
                1 - finite("inner cone angle", node.innerConeAngle) / outer,
              );
      }
    }
    const shadow = node.shadow;
    out.shadow = {
      ...optics,
      mapSize: [shadow.mapSize, shadow.mapSize],
      bias: -shadow.bias,
      intensity: shadow.intensity,
      normalBias: shadow.normalBias,
      radius: shadow.radius,
      blurSamples: shadow.blurSamples,
      mapType: shadow.mapType,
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
  assertWrittenFinite(out);
  return true;
}

export { finiteScaled };
