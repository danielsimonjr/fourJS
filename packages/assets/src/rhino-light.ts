/**
 * World lights of 3DM archives.
 *
 * Follows openNURBS `ON_Light::Read` and its spot light accessors. See
 * rhino-archive.ts for its notice.
 */
import type { RhinoArchiveReader, RhinoPoint3 } from "./rhino-archive.js";
import { rhinoError } from "./rhino-error.js";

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

/** A light with the identification that its own record carries. */
export interface RhinoLightRecord {
  readonly id: string;
  readonly name: string;
  /** Missing for a light without a native equivalent. */
  readonly light?: RhinoLight;
}

/** ON::light_style values with native scene equivalents. */
const WORLD_DIRECTIONAL = 7,
  WORLD_POINT = 8,
  WORLD_SPOT = 9,
  WORLD_RECTANGULAR = 12;

function vector(value: RhinoPoint3): RhinoPoint3 {
  if (!value.every(Number.isFinite)) rhinoError("Invalid 3DM light vector.");
  return value;
}

/**
 * ON_Light::HotSpot(): the inner fraction of a spot cone. Lights that use a
 * spot exponent mark the stored fraction as out of range.
 */
function hotSpotFraction(
  hotSpot: number,
  exponent: number,
  degrees: number,
  angle: number,
): number {
  if (!(hotSpot < 0 || hotSpot > 1)) return hotSpot;
  if (exponent >= 65536) return 0;
  if (exponent <= 0 || degrees <= 0 || degrees > 90) return 1;
  // The fraction where cos(fraction * angle) ^ exponent falls to 1 / sqrt(2).
  const x = Math.log(Math.SQRT1_2) / exponent;
  if (x < -690) return 1;
  return Math.min(1, Math.max(0, Math.acos(Math.exp(x)) / angle));
}

/**
 * ON_Light::Read(). Charges the numeric components of the four world emitters
 * that have native scene equivalents.
 */
export function readRhinoLight(
  reader: RhinoArchiveReader,
  castsShadows: boolean,
): RhinoLightRecord {
  const { major, minor } = reader.packedVersion();
  if (major !== 1) rhinoError("Unsupported 3DM light.");
  const enabled = reader.i32() !== 0,
    style = reader.i32(),
    intensity = reader.f64();
  // Watts and ambient color.
  reader.skip(8 + 4);
  const [red, green, blue] = reader.color();
  // Specular color.
  reader.skip(4);
  const direction = reader.vector(),
    location = reader.point();
  const degrees = reader.f64(),
    exponent = reader.f64();
  // Attenuation, shadow intensity and index.
  reader.skip(24 + 8 + 4);
  const id = reader.uuid(),
    name = reader.string();
  let length: RhinoPoint3 = [0, 0, 0],
    width: RhinoPoint3 = [0, 0, 0],
    hotSpot = Math.min(1, Math.max(0, 1 - exponent / 128));
  if (minor >= 1) {
    length = reader.vector();
    width = reader.vector();
    if (minor >= 2) hotSpot = reader.f64();
  }
  if (
    style !== WORLD_POINT &&
    style !== WORLD_DIRECTIONAL &&
    style !== WORLD_SPOT &&
    style !== WORLD_RECTANGULAR
  )
    return { id, name };
  if (!Number.isFinite(intensity) || intensity < 0)
    rhinoError("Invalid 3DM light intensity.");
  const common = {
    position: vector(location),
    color: [red / 255, green / 255, blue / 255] as const,
    intensity,
    enabled,
    castsShadows,
  };
  const charge = (components: number) =>
    reader.reserve(components * Float64Array.BYTES_PER_ELEMENT);
  if (style === WORLD_POINT) {
    charge(7);
    return { id, name, light: { ...common, type: "point" } };
  }
  vector(direction);
  if (style === WORLD_DIRECTIONAL) {
    charge(10);
    return { id, name, light: { ...common, type: "directional", direction } };
  }
  if (style === WORLD_SPOT) {
    const angle = (degrees * Math.PI) / 180;
    hotSpot = hotSpotFraction(
      hotSpot,
      minor < 2 ? 0 : exponent,
      degrees,
      angle,
    );
    if (!Number.isFinite(angle) || !Number.isFinite(hotSpot))
      rhinoError("Invalid 3DM spot cone.");
    charge(12);
    return {
      id,
      name,
      light: { ...common, type: "spot", direction, angle, hotSpot },
    };
  }
  charge(16);
  return {
    id,
    name,
    light: {
      ...common,
      type: "rectangular",
      direction,
      width: vector(width),
      length: vector(length),
    },
  };
}
