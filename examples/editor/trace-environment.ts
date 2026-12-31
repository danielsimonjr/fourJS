import { decodeFloat16, SHADOW_CUBE_FACES } from "fourJS/render";
import type { TraceMap, TraceWorld } from "./trace-types.js";
import type { Vec } from "./types.js";

function faceOf(x: number, y: number, z: number) {
  const ax = Math.abs(x),
    ay = Math.abs(y),
    az = Math.abs(z);
  if (ax >= ay && ax >= az) return x >= 0 ? 0 : 1;
  if (ay >= az) return y >= 0 ? 2 : 3;
  return z >= 0 ? 4 : 5;
}
function project(
  axis: readonly number[],
  x: number,
  y: number,
  z: number,
  major: number,
) {
  return 0.5 - (0.5 * (axis[0] * x + axis[1] * y + axis[2] * z)) / major;
}
function edge(i: number, size: number) {
  return Math.min(size - 1, Math.max(0, i));
}

// A filter tap beyond a cube face belongs to the adjoining face. Use the same
// orientation as the native prefilter, including the two polar faces.
function offset(face: number, x: number, y: number, w: number, h: number) {
  if (face < 0) return 4 * (edge(y, h) * w + edge(x, w));
  if (x < 0 || y < 0 || x >= w || y >= h) {
    const { forward, right, up } = SHADOW_CUBE_FACES[face];
    const s = 1 - (2 * (x + 0.5)) / w,
      t = 1 - (2 * (y + 0.5)) / h;
    const dx = forward[0] + right[0] * s + up[0] * t,
      dy = forward[1] + right[1] * s + up[1] * t,
      dz = forward[2] + right[2] * s + up[2] * t;
    face = faceOf(dx, dy, dz);
    const basis = SHADOW_CUBE_FACES[face];
    const major = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
    x = edge(Math.floor(w * project(basis.right, dx, dy, dz, major)), w);
    y = edge(Math.floor(h * project(basis.up, dx, dy, dz, major)), h);
  }
  return 4 * ((face * h + y) * w + x);
}

// One lazy 128 KiB lookup in the worker covers every finite, nonnegative
// binary16 channel emitted by the editor. Avoid expanding the entire panorama.
let channels: Float32Array | undefined;
function sampleLevel(
  out: Vec,
  data: Uint16Array,
  w: number,
  h: number,
  face: number,
  u: number,
  v: number,
  weight: number,
) {
  const lookup = (channels ??= Float32Array.from({ length: 0x7c00 }, (_, i) =>
    decodeFloat16(i),
  ));
  const x = u * w - 0.5,
    y = v * h - 0.5;
  const col = Math.floor(x),
    row = Math.floor(y),
    fx = x - col,
    fy = y - row;
  const a = offset(face, col, row, w, h),
    b = offset(face, col + 1, row, w, h),
    c = offset(face, col, row + 1, w, h),
    d = offset(face, col + 1, row + 1, w, h);
  const wa = weight * (1 - fx) * (1 - fy),
    wb = weight * fx * (1 - fy),
    wc = weight * (1 - fx) * fy,
    wd = weight * fx * fy;
  for (let k = 0; k < 3; k++) {
    out[k] +=
      (lookup[data[a + k]] ?? 0) * wa +
      (lookup[data[b + k]] ?? 0) * wb +
      (lookup[data[c + k]] ?? 0) * wc +
      (lookup[data[d + k]] ?? 0) * wd;
  }
}

/** Sample a screen background at normalized image coordinates, or a rotated
 * cube at a world direction. Neither lookup depends on camera translation. */
export function sampleTraceMap(
  map: TraceMap,
  direction: Vec,
  u = 0,
  v = 0,
): Vec {
  let face = -1;
  if (map.cube) {
    let x: number, y: number, z: number;
    const m = map.rotationMatrix;
    if (m) {
      x = m[0] * direction[0] + m[1] * direction[1] + m[2] * direction[2];
      y = m[3] * direction[0] + m[4] * direction[1] + m[5] * direction[2];
      z = m[6] * direction[0] + m[7] * direction[1] + m[8] * direction[2];
    } else {
      x = direction[0] * map.cos - direction[2] * map.sin;
      y = direction[1];
      z = direction[0] * map.sin + direction[2] * map.cos;
    }
    const major = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    if (!major) return [0, 0, 0];
    face = faceOf(x, y, z);
    const basis = SHADOW_CUBE_FACES[face];
    u = project(basis.right, x, y, z, major);
    v = project(basis.up, x, y, z, major);
  } else v = 1 - v;
  const value: Vec = [0, 0, 0];
  sampleLevel(
    value,
    map.data,
    map.width,
    map.height,
    face,
    u,
    v,
    (1 - map.blend) * map.intensity,
  );
  if (map.next)
    sampleLevel(
      value,
      map.next,
      map.width >> 1,
      map.height >> 1,
      face,
      u,
      v,
      map.blend * map.intensity,
    );
  return value;
}

/** Escaping secondary rays see incident radiance. Diffuse and glossy scattering
 * and visibility were sampled by the path, so no additional rays are needed. */
export function incidentLight(world: TraceWorld, direction: Vec): Vec {
  if (world.light) return sampleTraceMap(world.light, direction);
  const t = 0.5 + 0.5 * direction[1],
    s = 1 - t;
  return [
    world.sky[0] * t + world.ground[0] * s,
    world.sky[1] * t + world.ground[1] * s,
    world.sky[2] * t + world.ground[2] * s,
  ];
}

/** Match the visible-surface distance fog in the editor's display shader. */
export function fogOpacity(
  fog: NonNullable<TraceWorld["fog"]>,
  distance: number,
) {
  return fog.mode === "linear"
    ? Math.max(0, Math.min(1, (distance - fog.near) / fog.span))
    : -Math.expm1(-((distance * fog.density) ** 2));
}
