import {
  FIELD_OF_VIEW,
  SIZE,
  sceneTexel,
} from "./addon-scene-inputs-expected.mjs";

// Nearest, repeating. At the sphere gate v=14.5/32. The first green tap
// adds 21/510 so time * .03 takes the second tap across v=.5.
export const DUDV = [
  128, 128, 0, 255, 128, 21, 0, 255, 128, 128, 0, 255, 128, 128, 0, 255,
];
export const TINT = [0.25, 0.6, 0.8];
export const LUT = [0, 0, 0, 255, 240, 160, 80, 255];
export const rows = [
  { kind: "water", time: 0 },
  { kind: "water", time: 0.25 },
  { kind: "water", time: 0, color: [0.75, 0.25, 0.4] },
  { kind: "mip", density: 153 },
  { kind: "mip", density: 204 },
  { kind: "mip", density: 204, high: 1 },
  { kind: "isosurface", threshold: 0.1 },
  { kind: "isosurface", threshold: 0.85 },
];
const byte = (x) => Math.round(255 * x);
function water(row, u, v) {
  const phase = row.time * 0.03;
  function tap(x, y) {
    const index = 4 * ((Math.floor(2 * x) % 2) + 2 * (Math.floor(2 * y) % 2));
    return DUDV.slice(index, index + 2).map((x) => x / 255);
  }
  const [dx, dy] = tap(u + phase, v);
  const [r, g] = tap(u + dx / 2, v + dy / 2 + phase);
  // The plane is one unit down the camera axis, so projected W is 1.
  // All four linear-filter taps here belong to the same flat region.
  const i = (u + r - 0.5) * SIZE - 0.5,
    j = (v + g - 0.5) * SIZE - 0.5;
  const colors = [];
  for (const x of [Math.floor(i), Math.ceil(i)])
    for (const y of [Math.floor(j), Math.ceil(j)])
      colors.push(
        sceneTexel(
          Math.max(0, Math.min(31, x)),
          Math.max(0, Math.min(31, y)),
        ).color.map(byte),
      );
  if (colors.some((c) => String(c) !== String(colors[0])))
    throw Error("water footprint crosses a silhouette");
  return [
    ...(row.color ?? TINT).map((blend, k) => {
      const b = colors[0][k] / 255;
      return byte(b < 0.5 ? 2 * b * blend : 1 - 2 * (1 - b) * (1 - blend));
    }),
    255,
  ];
}
// A constant MIP field and a four-layer iso field. A constant iso field
// would make the stock shader normalize a zero vector.
export function field(row) {
  return Uint8Array.from(
    { length: 64 },
    (_, i) => row.density ?? [255, 170, 85, 0][i >> 4],
  );
}
export function expected(row, bx, by) {
  const u = (bx + 0.5) / SIZE,
    v = (by + 0.5) / SIZE;
  if (row.kind === "water") return water(row, u, v);
  const scene = sceneTexel(bx, by);
  if (scene.kind !== "background") return scene.color.map(byte);
  // Box spans camera depths 7..11 and +/-6 in XY. Both z faces
  // contain every gate ray. Its transverse voxel pitch is three.
  const s = Math.tan(FIELD_OF_VIEW / 2) / 3;
  const length = Math.hypot((2 * u - 1) * s, (2 * v - 1) * s, 1);
  const n = Math.round(4 * length);
  const sample = (z) =>
    row.density !== undefined
      ? row.density / 255
      : 1 - Math.max(0, Math.min(3, z - 0.5)) / 3;
  let best = -1,
    diffuse = 1;
  for (let i = 0; i < n; i++) {
    const z = 3.5 - (i * 4) / n;
    if (row.kind === "mip") best = Math.max(best, sample(z));
    else if (sample(z) > row.threshold - 0.014) {
      for (let j = 0; j < 4; j++) {
        const hit = z + ((0.5 - j / 4) * 4) / n;
        if (sample(hit) > row.threshold) {
          best = sample(hit - 1.5);
          diffuse = 1 / length;
          break;
        }
      }
      if (best >= 0) break;
    }
  }
  if (best < 0) return scene.color.map(byte);
  const mapped = Math.min(1, (best - 0.1) / ((row.high ?? 0.8) - 0.1));
  return [...LUT.slice(4, 7).map((c) => Math.round(c * mapped * diffuse)), 255];
}
