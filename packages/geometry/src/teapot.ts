import { BufferGeometry } from "./buffer-geometry.js";
import {
  createIndices,
  requirePositive,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";
import { controlPoints, patches } from "./teapot-data.js";

/** Subdivision and component selection for the Utah teapot. Size is half its height. */
export interface TeapotGeometryOptions {
  readonly size?: number;
  readonly segments?: number;
  readonly body?: boolean;
  readonly lid?: boolean;
  readonly bottom?: boolean;
  readonly fitLid?: boolean;
  readonly blinn?: boolean;
}

// The first row of each cap patch collapses to a single pole.
function hasPole(patch: number) {
  return patch >= 28 || (patch >= 20 && patch < 24);
}

function basis(t: number) {
  const u = 1 - t;
  return {
    weights: [u * u * u, 3 * t * u * u, 3 * t * t * u, t * t * t],
    derivative: [
      -3 * u * u,
      3 * u * u - 6 * t * u,
      6 * t * u - 3 * t * t,
      3 * t * t,
    ],
  };
}

/** Tessellate Newell's bicubic teapot patches with analytic normals and per-patch UVs. */
export function teapotGeometry(
  options: TeapotGeometryOptions = {},
): BufferGeometry {
  const size = requirePositive("size", options.size ?? 50),
    n = requireSegments("segments", options.segments ?? 10, 2);
  const row = n + 1;
  const active = Array.from({ length: 32 }, (_, i) => i).filter((i) =>
    i < 20
      ? options.body !== false
      : i < 28
        ? options.lid !== false
        : options.bottom !== false,
  );
  const count = requireVertexCount(active.length * row * row);
  if (!Number.isSafeInteger(count) || count > 0xffffffff / 3)
    throw new RangeError("Teapot vertex count exceeds array limits.");
  const positions = new Float32Array(3 * count),
    normals = new Float32Array(3 * count),
    uvs = new Float32Array(2 * count);
  const faces = active.length * 2 * n * n - active.filter(hasPole).length * n;
  const indices = createIndices(faces * 3, count);
  if (!active.length)
    return new BufferGeometry({ positions, normals, uvs, indices });
  const samples = Array.from({ length: row }, (_, i) => basis(i / n));
  const vertical = options.blinn === false ? 1.3 : 1,
    halfHeight = (3.15 * vertical) / 2,
    scale = size / halfHeight;
  let vertex = 0,
    index = 0;
  for (const patch of active) {
    const offset = vertex;
    const lidScale =
      options.fitLid !== false && patch >= 20 && patch < 28 ? 1.077 : 1;
    for (let s = 0; s <= n; s++)
      for (let t = 0; t <= n; t++) {
        const value = [0, 0, 0],
          ds = [0, 0, 0],
          dt = [0, 0, 0];
        for (let r = 0; r < 4; r++)
          for (let c = 0; c < 4; c++) {
            const p = patches[16 * patch + 4 * r + c] * 3;
            const w = samples[s].weights[r] * samples[t].weights[c];
            const ws = samples[s].derivative[r] * samples[t].weights[c];
            const wt = samples[s].weights[r] * samples[t].derivative[c];
            for (let axis = 0; axis < 3; axis++) {
              const v =
                controlPoints[p + axis] * (axis === 2 ? vertical : lidScale);
              value[axis] += v * w;
              ds[axis] += v * ws;
              dt[axis] += v * wt;
            }
          }
        const [x, y, z] = value;
        positions.set(
          [x * scale, (z - halfHeight) * scale, -y * scale],
          vertex * 3,
        );
        if (x === 0 && y === 0)
          normals[3 * vertex + 1] = z > halfHeight ? 1 : -1;
        else {
          const nx = dt[1] * ds[2] - dt[2] * ds[1],
            ny = dt[2] * ds[0] - dt[0] * ds[2],
            nz = dt[0] * ds[1] - dt[1] * ds[0];
          const length = Math.hypot(nx, ny, nz);
          if (length)
            normals.set([nx / length, nz / length, -ny / length], vertex * 3);
        }
        uvs.set([1 - t / n, 1 - s / n], vertex * 2);
        vertex++;
      }
    for (let s = 0; s < n; s++)
      for (let t = 0; t < n; t++) {
        const a = offset + s * row + t,
          b = a + 1,
          d = a + row,
          c = d + 1;
        if (s !== 0 || !hasPole(patch)) {
          indices.set([a, b, c], index);
          index += 3;
        }
        indices.set([a, c, d], index);
        index += 3;
      }
  }
  return new BufferGeometry({ positions, normals, uvs, indices });
}
