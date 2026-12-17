import { SeededRandom } from "fourJS/core";
import { BufferGeometry } from "fourJS/geometry";
import { Vector3 } from "fourJS/math";

const tau = 2 * Math.PI;
const treeHeight = 76 * 0.3048,
  radius = 25 * 0.3048;
const ground = 5;
export const crown = ground + treeHeight + 0.81;

/** Make drooping boughs from crossed sprays. Each light belongs to a real shoot. */
export function generateSpruce() {
  const rng = new SeededRandom(1931);
  const rand = (a: number, b: number) => rng.nextRange(a, b);
  const positions: number[] = [],
    colors: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const tips: number[] = [];
  function shoot(
    x: number,
    y: number,
    z: number,
    angle: number,
    run: number,
    rise: number,
    width: number,
    bank: number,
    brightness: number,
  ) {
    const i = positions.length / 3;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const side = width * Math.cos(bank),
      lift = width * Math.sin(bank);
    const u = Math.floor(rand(0, 4)) * 0.25;
    for (let k = 0; k < 4; k++) {
      const end = k >> 1,
        dir = k % 2 ? 1 : -1;
      positions.push(
        x + c * end * run - s * side * dir,
        y + rise * end + lift * dir,
        z + s * end * run + c * side * dir,
      );
      uvs.push(u + (k % 2) * 0.25, end);
      const v = brightness * (end ? 1 : 0.48);
      colors.push(v * 0.88, v, v * 0.96, 1);
    }
    indices.push(i, i + 1, i + 3, i, i + 3, i + 2);
  }
  // Uneven whorls and small gaps break the outline, especially in silhouette against the facade.
  for (let level = 0; level < 55; level++) {
    const count = Math.floor(42 - (34 * level) / 55);
    for (let j = 0; j < count; j++) {
      const t = (level + rand(0, 1)) / 55;
      const a = ((j + rand(-0.27, 0.27)) * tau) / count + level * 2.4;
      const reach =
        radius *
        (1 - 0.97 * Math.pow(t, 1.42)) *
        rand(0.78, 1.0) *
        Math.min(1, 0.79 + 4 * t);
      const y = ground + 2.55 + (treeHeight - 2.8) * t;
      const c = Math.cos(a),
        s = Math.sin(a);
      const curl = rand(-0.25, 0.3);
      const drop = reach * rand(0.09, 0.26);
      const pitch = rand(0.06, 0.42) + t * t * 0.5;
      const hue = rand(0.59, 1.16);
      const n = Math.ceil(4 + reach * 2.15);
      for (let k = 0; k < n; k++) {
        const u = 0.24 + (0.76 * (k + rand(0, 0.6))) / n;
        const d = u * reach;
        const h = y - drop * Math.sin(u * 1.75) + 0.25 * u ** 5;
        const x = d * c - s * curl * u * u,
          z = d * s + c * curl * u * u;
        const r = Math.min(1, reach * 0.31 + 0.24);
        const size = rand(0.68, 1.16) * r;
        for (const sign of [-1, 1]) {
          const bearing = a + sign * rand(0.26, 1.14) * (1.32 - 0.72 * u);
          const l = size * (1.32 - 0.44 * u);
          const rise = rand(-0.7, 0.1) * size + pitch * u ** 4;
          const brightness = hue * (0.48 + 0.66 * u);
          shoot(
            x,
            h,
            z,
            bearing,
            l,
            rise,
            0.32 * size,
            sign * rand(0.09, 1.2),
            brightness,
          );
          // The inner row hangs below the supporting branch like a Norway spruce curtain.
          shoot(
            x,
            h,
            z,
            bearing,
            l * 0.58,
            rise - 0.48 * size,
            0.29 * size,
            rand(-0.42, 0.42),
            brightness * 0.77,
          );
          if (u > 0.68) {
            const w = rand(0.53, 0.94) * l;
            tips.push(
              x + w * Math.cos(bearing),
              h + rise * 0.74,
              z + w * Math.sin(bearing),
            );
          }
        }
        if (k === n - 1)
          shoot(x, h, z, a, 0.69 * r, 0.52 * r, 0.24 * r, 1.15, 1);
      }
    }
  }
  const bulbs = new Float32Array(50400 * 3);
  for (let i = 0; i < bulbs.length; i += 3) {
    const k = 3 * Math.floor(rand(0, tips.length / 3));
    bulbs[i] = tips[k] + rand(-0.24, 0.24);
    bulbs[i + 1] = tips[k + 1] + rand(-0.28, 0.28);
    bulbs[i + 2] = tips[k + 2] + rand(-0.24, 0.24);
  }
  const branches = new BufferGeometry({
    positions: Float32Array.from(positions),
    colors: Float32Array.from(colors),
    uvs: Float32Array.from(uvs),
    indices: Uint32Array.from(indices),
  });
  return { branches, bulbs };
}

/** Build a three-dimensional crystal burst with six differently cut facets per ray. */
export function crystalStar() {
  const positions: number[] = [],
    colors: number[] = [];
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < 70; i++) {
    const y = (i + 0.5) / 35 - 1,
      r = Math.sqrt(1 - y * y);
    const axis = new Vector3(r * Math.sin(i * 2.4), y, r * Math.cos(i * 2.4));
    const side = axis.clone().cross(up).normalize();
    const vertical = side.clone().cross(axis);
    const tip = axis
      .clone()
      .scale(i % 4 === 0 ? 1.45 : 1.18 + 0.22 * Math.sin(i * 5));
    const base = (a: number) =>
      axis
        .clone()
        .scale(0.21)
        .addScaledVector(side, 0.135 * Math.cos(a))
        .addScaledVector(vertical, 0.135 * Math.sin(a));
    for (let k = 0; k < 6; k++) {
      const p = base((k * tau) / 6),
        q = base(((k + 1) * tau) / 6);
      positions.push(p.x, p.y, p.z, q.x, q.y, q.z, tip.x, tip.y, tip.z);
      const shade = (i + k) % 3 === 0 ? 0.28 : 0.84;
      colors.push(
        0.8,
        0.9,
        1,
        1,
        shade * 0.86,
        shade,
        shade + 0.16,
        1,
        shade * 0.74,
        shade * 0.84,
        shade + 0.16,
        1,
      );
    }
  }
  return new BufferGeometry({
    positions: Float32Array.from(positions),
    colors: Float32Array.from(colors),
  });
}
