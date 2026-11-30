import { srgbToLinear } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import { requirePositive, requireSegments } from "./primitive-support.js";
import type { Point3D } from "./primitives-3d.js";

/** Projects an arc-length sampled track onto the ground as a continuous shadow ribbon. */
export function rollerCoasterShadowGeometry(
  curve: { getPointAt(fraction: number): Point3D },
  divisions: number,
  width = 0.6,
): BufferGeometry {
  requireSegments("divisions", divisions, 1);
  requirePositive("width", width);
  const positions = new Float32Array(divisions * 18);
  const start = curve.getPointAt(0);
  let px = start.x,
    pz = start.z;
  let offsetX = 0,
    offsetZ = -width / 2;
  for (let i = 1; i <= divisions; i++) {
    const { x, z } = curve.getPointAt(i / divisions);
    const heading = Math.atan2(x - px, z - pz);
    const ox = (width / 2) * Math.cos(heading),
      oz = (-width / 2) * Math.sin(heading);
    const left = [x - ox, 0, z - oz],
      right = [x + ox, 0, z + oz];
    const previousLeft = [px - offsetX, 0, pz - offsetZ];
    positions.set(
      [
        ...left,
        ...right,
        ...previousLeft,
        ...right,
        px + offsetX,
        0,
        pz + offsetZ,
        ...previousLeft,
      ],
      (i - 1) * 18,
    );
    px = x;
    pz = z;
    offsetX = ox;
    offsetZ = oz;
  }
  return new BufferGeometry({ positions });
}

/** Creates the coaster sky's horizontal cloud quads using a caller-owned random source. */
export function rollerCoasterSkyGeometry(
  random: () => number,
  count = 100,
): BufferGeometry {
  if (!Number.isSafeInteger(count) || count < 0)
    throw new RangeError("Expected a nonnegative integer cloud count.");
  const positions = new Float32Array(count * 18);
  for (let i = 0; i < count; i++) {
    const x = 800 * draw(random) - 400,
      y = 50 + 50 * draw(random),
      z = 800 * draw(random) - 400,
      r = 20 + 40 * draw(random);
    positions.set(
      [
        x - r,
        y,
        z - r,
        x + r,
        y,
        z - r,
        x - r,
        y,
        z + r,
        x + r,
        y,
        z - r,
        x + r,
        y,
        z + r,
        x - r,
        y,
        z + r,
      ],
      i * 18,
    );
  }
  return new BufferGeometry({ positions });
}

/** Reads a uniform variate from the application's seeded source. */
function draw(random: () => number): number {
  const value = random();
  if (!(value >= 0 && value < 1))
    throw new RangeError("Expected randomness in [0,1).");
  return value;
}

/** Scatters crossed triangular trees on terrain sampled by a downward ray from y=50.
 * Return the nearest ground height or null for a miss. Only hits consume appearance samples.
 */
export function rollerCoasterTreesGeometry(
  groundHeight: (x: number, z: number) => number | null,
  random: () => number,
  attempts = 2000,
): BufferGeometry {
  if (!Number.isSafeInteger(attempts) || attempts < 0)
    throw new RangeError("Expected a nonnegative integer attempt count.");
  const positions: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < attempts; i++) {
    const x = 500 * draw(random) - 250,
      z = 500 * draw(random) - 250,
      y = groundHeight(x, z);
    if (y === null || y > 50) continue;
    if (!Number.isFinite(y))
      throw new RangeError("Expected a finite ground height.");
    const height = 5 * draw(random) + 0.5,
      angle = 2 * Math.PI * draw(random),
      shade = 0.1 * draw(random);
    const red = srgbToLinear(0.2 + shade),
      green = srgbToLinear(0.4 + shade);
    for (let plane = 0; plane < 2; plane++) {
      const a = angle + (plane * Math.PI) / 2;
      positions.push(
        x + Math.sin(a),
        y,
        z + Math.cos(a),
        x,
        y + height,
        z,
        x + Math.sin(a + Math.PI),
        y,
        z + Math.cos(a + Math.PI),
      );
      for (let j = 0; j < 3; j++) colors.push(red, green, 0, 1);
    }
  }
  return new BufferGeometry({
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
  });
}
