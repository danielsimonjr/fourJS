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
