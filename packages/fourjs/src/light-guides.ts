import type { DebugColor, DebugDrawBuffer } from "@fourjs/diagnostics";
import { Vector3 } from "@fourjs/math";
import {
  resolveWorldTransform,
  type DirectionalLight,
  type HemisphereLight,
  type RectAreaLight,
  type PointLight,
  type SpotLight,
} from "@fourjs/scene";

/** World-space guide dimensions. Distance defaults to a punctual light's finite range, or one scene unit. */
export interface LightGuideOptions {
  distance?: number;
  segments?: number;
  color?: DebugColor;
}

/** Draws a directional emitter and axis, point-light range, spotlight cone or rectangular emitter in a debug line buffer. */
export function collectLightGuide(
  buffer: DebugDrawBuffer,
  light:
    DirectionalLight | HemisphereLight | PointLight | SpotLight | RectAreaLight,
  options: LightGuideOptions = {},
): number {
  const distance = options.distance ?? (("range" in light && light.range) || 1);
  const segments = options.segments ?? 32;
  if (!Number.isFinite(distance) || distance < 0)
    throw new RangeError("Invalid light guide distance.");
  if (!Number.isSafeInteger(segments) || segments < 3 || segments > 4096)
    throw new RangeError("Light guide segments must be between 3 and 4096.");
  const color: DebugColor = options.color ?? [
    light.color[0],
    light.color[1],
    light.color[2],
    1,
  ];
  const world = resolveWorldTransform(light),
    origin = new Vector3().setFromMatrixPosition(world);
  const before = buffer.lineCount;
  function line(a: Vector3, b: Vector3) {
    buffer.addLine(a, b, color);
  }
  const right = new Vector3(1, 0, 0),
    up = new Vector3(0, 1, 0),
    forward = new Vector3(0, 0, -1);
  function ring(center: Vector3, a: Vector3, b: Vector3, radius: number) {
    const prev = new Vector3().copy(center).addScaledVector(a, radius),
      next = new Vector3();
    for (let i = 1; i <= segments; i++) {
      const theta = (i * 2 * Math.PI) / segments;
      next
        .copy(center)
        .addScaledVector(a, radius * Math.cos(theta))
        .addScaledVector(b, radius * Math.sin(theta));
      line(prev, next);
      prev.copy(next);
    }
  }
  if ("lightType" in light && light.lightType === "point") {
    ring(origin, right, up, distance);
    ring(origin, right, forward, distance);
    ring(origin, up, forward, distance);
  } else if ("width" in light && "height" in light) {
    const w = light.width / 2,
      h = light.height / 2;
    const corners = [
      [-w, -h],
      [w, -h],
      [w, h],
      [-w, h],
    ].map(([x, y]) => new Vector3(x, y, 0).applyMatrix4(world));
    for (let i = 0; i < 4; i++) line(corners[i], corners[(i + 1) % 4]);
  } else {
    if ("groundColor" in light) light.getWorldUp(forward);
    else light.getWorldDirection(forward);
    const reference = Math.abs(forward.y) < 0.9 ? up : right;
    const x = new Vector3().crossVectors(forward, reference).normalize(),
      y = new Vector3().crossVectors(x, forward).normalize();
    if ("groundColor" in light) {
      const ground: DebugColor = options.color ?? [
        light.groundColor[0],
        light.groundColor[1],
        light.groundColor[2],
        1,
      ];
      const skyPole = origin.clone().addScaledVector(forward, distance);
      const groundPole = origin.clone().addScaledVector(forward, -distance);
      const equator = [x, y, x.clone().negate(), y.clone().negate()].map(
        (axis) => origin.clone().addScaledVector(axis, distance),
      );
      for (let i = 0; i < 4; i++) {
        line(equator[i], equator[(i + 1) % 4]);
        line(equator[i], skyPole);
        buffer.addLine(equator[i], groundPole, ground);
      }
    } else if ("outerConeAngle" in light) {
      // The range is spherical. Staying on that sphere also handles floodlights at and beyond 90 degrees.
      const angle = light.outerConeAngle,
        end = origin
          .clone()
          .addScaledVector(forward, distance * Math.cos(angle)),
        radius = distance * Math.sin(angle);
      ring(end, x, y, radius);
      for (const axis of [x, y])
        for (const sign of [-1, 1])
          line(origin, end.clone().addScaledVector(axis, sign * radius));
    } else {
      const w = distance * 0.25;
      const corners = [
        [-w, -w],
        [w, -w],
        [w, w],
        [-w, w],
      ].map(([a, b]) =>
        origin.clone().addScaledVector(x, a).addScaledVector(y, b),
      );
      for (let i = 0; i < 4; i++) line(corners[i], corners[(i + 1) % 4]);
      line(origin, origin.clone().addScaledVector(forward, distance));
    }
  }
  return buffer.lineCount - before;
}
