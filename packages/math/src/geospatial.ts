import { noteConstruction } from "./alloc-counter.js";
import { MathUtils } from "./math-utils.js";

/** Geodetic latitude and east-positive longitude, both in radians. */
export interface LatLon {
  lat: number;
  lon: number;
}

/** Height above the reference ellipsoid in the same units as its semi-major axis. */
export interface LatLonAlt extends LatLon {
  alt: number;
}

/** Parameters needed to place geodetic coordinates on a rotational ellipsoid. */
export interface ReferenceEllipsoid {
  semiMajorAxis: number;
  firstEccentricitySquared: number;
}

const flattening = 1 / 298.257223563;
const semiMajorAxis = 6378137;
const eccentricity2 = flattening * (2 - flattening);

/** WGS 84 reference ellipsoid with axes in meters. */
export const Wgs84Ellipsoid = Object.freeze({
  semiMajorAxis,
  semiMinorAxis: semiMajorAxis * (1 - flattening),
  flattening,
  firstEccentricitySquared: eccentricity2,
  secondEccentricitySquared: eccentricity2 / (1 - eccentricity2),
});

/** Writes radians without wrapping longitude, clamping latitude or changing altitude. */
export function latLonFromDegrees<T extends LatLon>(
  latitude: number,
  longitude: number,
  out: T,
): T {
  out.lat = MathUtils.degToRad(latitude);
  out.lon = MathUtils.degToRad(longitude);
  return out;
}

interface Cartesian {
  x: number;
  y: number;
  z: number;
}

/** Writes the geodetic up vector in Earth-centered, Earth-fixed axes (+Z north). Latitude saturates at the poles. */
export function latLonToNormal<T extends Cartesian>(
  { lat, lon }: Readonly<LatLon>,
  out: T,
): T {
  const angle = MathUtils.clamp(lat, -Math.PI / 2, Math.PI / 2);
  const radius = Math.cos(angle);
  out.x = radius * Math.cos(lon);
  out.y = radius * Math.sin(lon);
  out.z = Math.sin(angle);
  return out;
}

/**
 * Writes an Earth-centered, Earth-fixed position with +X at the equator on the prime
 * meridian, +Y at 90° east and +Z north. Latitude saturates at the poles. Supply a
 * positive semi-major axis and squared eccentricity in [0, 1).
 */
export function ecefFromLatLonAlt<T extends Cartesian>(
  { lat, lon, alt }: Readonly<LatLonAlt>,
  {
    semiMajorAxis: a,
    firstEccentricitySquared: e2,
  }: Readonly<ReferenceEllipsoid>,
  out: T,
): T {
  const angle = MathUtils.clamp(lat, -Math.PI / 2, Math.PI / 2);
  const s = Math.sin(angle);
  // Prime vertical radius of curvature. Altitude is measured along the normal.
  const n = a / Math.sqrt(1 - e2 * s * s);
  const radius = (n + alt) * Math.cos(angle);
  out.x = radius * Math.cos(lon);
  out.y = radius * Math.sin(lon);
  out.z = (n * (1 - e2) + alt) * s;
  return out;
}

function validateEllipsoid({
  semiMajorAxis: a,
  firstEccentricitySquared: e2,
}: Readonly<ReferenceEllipsoid>): void {
  if (!Number.isFinite(a) || a <= 0 || !(e2 >= 0 && e2 < 1))
    throw new RangeError(
      "Expected a positive finite axis and squared eccentricity in [0, 1).",
    );
}

/**
 * Converts an Earth-fixed point to radians and ellipsoidal height. Longitude is in
 * [-π, π] and zero directly on the polar axis. Rejects the deep interior inside
 * the bounding sphere of the ellipsoid's evolute, where normals can intersect,
 * and throws if the latitude iteration fails. Errors leave the result untouched.
 */
export function latLonAltFromEcef<T extends LatLonAlt>(
  { x, y, z }: Readonly<Cartesian>,
  ellipsoid: Readonly<ReferenceEllipsoid>,
  out: T,
): T {
  validateEllipsoid(ellipsoid);
  const { semiMajorAxis: a, firstEccentricitySquared: e2 } = ellipsoid;
  const p = Math.hypot(x, y);
  const radius = Math.hypot(p, z);
  if (!Number.isFinite(radius) || radius <= (a * e2) / Math.sqrt(1 - e2))
    throw new RangeError(
      "Expected a finite ECEF position outside the central exclusion sphere.",
    );
  let lat = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < 64; i++) {
    const s = Math.sin(lat);
    const n = a / Math.sqrt(1 - e2 * s * s);
    // Eliminate altitude between the horizontal and vertical position equations.
    const next = Math.atan2(z + e2 * n * s, p);
    if (Math.abs(next - lat) <= 4 * Number.EPSILON) {
      // Project onto the normal to avoid dividing by cos(latitude) at a pole.
      const sin = Math.sin(next);
      out.alt =
        p * Math.cos(next) + z * sin - a * Math.sqrt(1 - e2 * sin * sin);
      out.lat = next;
      out.lon = p === 0 ? 0 : Math.atan2(y, x);
      return out;
    }
    lat = next;
  }
  throw new RangeError("Geodetic latitude did not converge.");
}

/**
 * A fixed local tangent frame. X points east and Y up. North is −Z in a
 * right-handed scene and +Z in a left-handed scene. Both transforms allow
 * input and output to alias. At the poles the origin longitude selects east.
 */
export class LocalTangentFrame {
  readonly #origin = { x: 0, y: 0, z: 0 };
  readonly #sinLat: number;
  readonly #cosLat: number;
  readonly #sinLon: number;
  readonly #cosLon: number;
  readonly #northSign: number;
  readonly #scale: number;

  /** Captures the geodetic origin. Scale is scene units per ellipsoid unit. */
  constructor(
    origin: Readonly<LatLonAlt>,
    ellipsoid: Readonly<ReferenceEllipsoid> = Wgs84Ellipsoid,
    handedness: "right" | "left" = "right",
    scale = 1,
  ) {
    validateEllipsoid(ellipsoid);
    if (!Number.isFinite(scale) || scale <= 0)
      throw new RangeError("Expected a positive finite scene scale.");
    if (
      !Number.isFinite(origin.lat) ||
      !Number.isFinite(origin.lon) ||
      !Number.isFinite(origin.alt)
    )
      throw new RangeError("Expected a finite geodetic origin.");
    const lat = MathUtils.clamp(origin.lat, -Math.PI / 2, Math.PI / 2);
    this.#sinLat = Math.sin(lat);
    this.#cosLat = Math.cos(lat);
    this.#sinLon = Math.sin(origin.lon);
    this.#cosLon = Math.cos(origin.lon);
    this.#northSign = handedness === "right" ? -1 : 1;
    this.#scale = scale;
    ecefFromLatLonAlt(origin, ellipsoid, this.#origin);
    noteConstruction();
  }

  /** Subtracts the Earth-fixed origin before rotating and scaling into scene units. */
  toLocal<T extends Cartesian>(point: Readonly<Cartesian>, out: T): T {
    const x = point.x - this.#origin.x;
    const y = point.y - this.#origin.y;
    const z = point.z - this.#origin.z;
    const radial = x * this.#cosLon + y * this.#sinLon;
    out.x = (y * this.#cosLon - x * this.#sinLon) * this.#scale;
    out.y = (radial * this.#cosLat + z * this.#sinLat) * this.#scale;
    out.z =
      (z * this.#cosLat - radial * this.#sinLat) *
      this.#northSign *
      this.#scale;
    return out;
  }

  /** Restores the Earth-fixed position in ellipsoid units. */
  toEcef<T extends Cartesian>(point: Readonly<Cartesian>, out: T): T {
    const east = point.x / this.#scale;
    const up = point.y / this.#scale;
    const north = (point.z * this.#northSign) / this.#scale;
    const radial = up * this.#cosLat - north * this.#sinLat;
    out.x = this.#origin.x + radial * this.#cosLon - east * this.#sinLon;
    out.y = this.#origin.y + radial * this.#sinLon + east * this.#cosLon;
    out.z = this.#origin.z + up * this.#sinLat + north * this.#cosLat;
    return out;
  }
}
