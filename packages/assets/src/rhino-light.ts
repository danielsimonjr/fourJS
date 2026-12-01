import { FourError } from "@fourjs/core";
import type { Light, RhinoModule } from "rhino3dm";

/** Native world-light settings from OpenNURBS, expressed in the file's local coordinate system. */
export type RhinoLight = {
  readonly position: readonly [x: number, y: number, z: number];
  readonly color: readonly [red: number, green: number, blue: number];
  readonly intensity: number;
  readonly enabled: boolean;
  readonly castsShadows: boolean;
} & (
  | { readonly type: "point" }
  | {
      readonly type: "directional";
      readonly direction: readonly [x: number, y: number, z: number];
    }
  | {
      readonly type: "spot";
      readonly direction: readonly [x: number, y: number, z: number];
      readonly angle: number;
      readonly hotSpot: number;
    }
  | {
      readonly type: "rectangular";
      readonly direction: readonly [x: number, y: number, z: number];
      readonly width: readonly [x: number, y: number, z: number];
      readonly length: readonly [x: number, y: number, z: number];
    }
);

function vector(values: number[]): RhinoLight["position"] {
  if (values.length !== 3 || !values.every(Number.isFinite))
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Invalid 3DM light vector.",
    );
  return [values[0], values[1], values[2]];
}

/** Reads the four Rhino world emitter types with native scene equivalents. */
export function readRhinoLight(
  codec: RhinoModule,
  light: Light,
  castsShadows: boolean,
): RhinoLight | undefined {
  const kind = light.lightStyle,
    styles = codec.LightStyle;
  if (
    ![
      styles.WorldPoint,
      styles.WorldDirectional,
      styles.WorldSpot,
      styles.WorldRectangular,
    ].includes(kind)
  )
    return;
  const { r, g, b } = light.diffuse as { r: number; g: number; b: number };
  const color = vector([r / 255, g / 255, b / 255]);
  const intensity = light.intensity;
  if (!Number.isFinite(intensity) || intensity < 0)
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Invalid 3DM light intensity.",
    );
  const common = {
    position: vector(light.location),
    color,
    intensity,
    enabled: light.isEnabled,
    castsShadows,
  };
  if (kind === styles.WorldPoint) return { ...common, type: "point" };
  const direction = vector(light.direction);
  if (kind === styles.WorldDirectional)
    return { ...common, type: "directional", direction };
  if (kind === styles.WorldSpot) {
    const angle = light.spotAngleRadians;
    const hotSpot = light.hotSpot;
    if (!Number.isFinite(angle) || !Number.isFinite(hotSpot))
      throw new FourError("UNTRUSTED_INPUT_REJECTED", "Invalid 3DM spot cone.");
    return {
      ...common,
      type: "spot",
      direction,
      angle,
      hotSpot,
    };
  }
  return {
    ...common,
    type: "rectangular",
    direction,
    width: vector(light.width),
    length: vector(light.length),
  };
}
