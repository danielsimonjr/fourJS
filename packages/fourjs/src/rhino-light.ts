import type { RhinoLight } from "@fourjs/assets";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  DirectionalLight,
  PointLight,
  RectAreaLight,
  SpotLight,
} from "@fourjs/scene";

/** Instantiates Rhino world lights, retaining finite area axes and the authored beam direction. */
export function instantiateRhinoLight(source: RhinoLight) {
  const common = {
    color: source.color,
    intensity: source.intensity,
  };
  const position = new Vector3(...source.position);
  const punctualOptions = {
    ...common,
    castShadow: source.castsShadows,
    shadow: { normalBias: 0.1 },
  };
  if (source.type === "point") {
    const light = new PointLight(punctualOptions);
    light.position.copy(position);
    return light;
  }
  const direction = new Vector3(...source.direction).normalize();
  if (source.type === "rectangular") {
    const u = new Vector3(...source.width),
      v = new Vector3(...source.length);
    const light = new RectAreaLight({
      ...common,
      width: u.length(),
      height: v.length(),
    });
    position.addScaledVector(u, 0.5).addScaledVector(v, 0.5);
    u.normalize();
    v.normalize();
    const normal = new Vector3().crossVectors(u, v).normalize();
    if (normal.dot(direction) > 0) {
      v.multiplyScalar(-1);
      normal.multiplyScalar(-1);
    }
    light.transform.matrixAutoUpdate = false;
    light.transform.setLocalMatrix(
      new Matrix4().makeBasis(u, v, normal).setPosition(position),
    );
    return light;
  }
  const light =
    source.type === "directional"
      ? new DirectionalLight(punctualOptions)
      : new SpotLight({
          ...punctualOptions,
          outerConeAngle: source.angle,
          innerConeAngle:
            source.angle * Math.max(0, Math.min(1, source.hotSpot)),
        });
  light.position.copy(position);
  if (direction.lengthSq() > 0)
    light.rotation.setFromUnitVectors(new Vector3(0, 0, -1), direction);
  return light;
}
