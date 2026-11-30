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
  const draw = () => {
    const value = random();
    if (!(value >= 0 && value < 1))
      throw new RangeError("Expected randomness in [0,1).");
    return value;
  };
  for (let i = 0; i < count; i++) {
    const x = 800 * draw() - 400,
      y = 50 + 50 * draw(),
      z = 800 * draw() - 400,
      r = 20 + 40 * draw();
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
