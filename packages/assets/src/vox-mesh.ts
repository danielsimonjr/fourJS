import { linearMeshChannel } from "./mesh-loader-support.js";
import { modelError, type ModelBudget } from "./model-package.js";

/** A centered, right-handed Y-up mesh in voxel units, with linear RGBA face colors. */
export interface VoxModel {
  readonly size: readonly [number, number, number];
  readonly voxelCount: number;
  readonly mode: "triangles";
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colors: Float32Array;
  readonly indices: Uint32Array;
  readonly transparent: boolean;
}

/** Official default indexed RGB cube and four ten-step ramps. Slot zero represents air. */
export function defaultVoxPalette(): Uint8Array {
  const bytes = new Uint8Array(1024);
  let at = 4;
  function add(r: number, g: number, b: number) {
    bytes.set([r, g, b, 255], at);
    at += 4;
  }
  for (let r = 255; r >= 0; r -= 51)
    for (let g = 255; g >= 0; g -= 51)
      for (let b = 255; b >= 0; b -= 51) if (r || g || b) add(r, g, b);
  for (let ramp = 0; ramp < 4; ramp++)
    for (const v of [238, 221, 187, 170, 136, 119, 85, 68, 34, 17])
      add(
        ramp === 0 || ramp === 3 ? v : 0,
        ramp === 1 || ramp === 3 ? v : 0,
        ramp === 2 || ramp === 3 ? v : 0,
      );
  return bytes;
}

/** Expands validated XYZI records in file order, with one indexed or occupied byte per voxel. */
export function voxGrid(
  size: readonly [number, number, number],
  voxels: Uint8Array,
  budget: ModelBudget,
  occupancy: boolean,
): Uint8Array<ArrayBuffer> {
  const [sx, sy, sz] = size;
  const cells = sx * sy * sz;
  budget.take(cells);
  const volume = new Uint8Array(cells);
  for (let i = 0; i < voxels.length; i += 4) {
    const x = voxels[i],
      y = voxels[i + 1],
      z = voxels[i + 2],
      color = voxels[i + 3];
    const index = x + sx * (y + sy * z);
    if (x >= sx || y >= sy || z >= sz || !color || volume[index])
      modelError("vox", "Invalid or duplicate VOX voxel.");
    volume[index] = occupancy ? 255 : color;
  }
  return volume;
}

/** Merges rectangles of same-colored exposed voxel faces independently on each slice. */
export function meshVox(
  size: readonly [number, number, number],
  voxels: Uint8Array,
  palette: Uint8Array,
  budget: ModelBudget,
): VoxModel {
  const [sx, sy, sz] = size,
    strides = [1, sx, sx * sy];
  const volume = voxGrid(size, voxels, budget, false);
  budget.take(2 * Math.max(sx * sy, sx * sz, sy * sz));
  // Each quad stores axis, signed palette index, plane, lower corner and rectangle extent.
  const quads: number[] = [];
  const mask = new Int16Array(Math.max(sx * sy, sx * sz, sy * sz));
  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3,
      v = (d + 2) % 3,
      w = size[u],
      h = size[v];
    for (let plane = 0; plane <= size[d]; plane++) {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const index = plane * strides[d] + x * strides[u] + y * strides[v],
            behind = plane ? volume[index - strides[d]] : 0,
            front = plane < size[d] ? volume[index] : 0;
          mask[x + y * w] =
            behind && !front ? behind : front && !behind ? -front : 0;
        }
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w;) {
          const pos = x + y * w,
            c = mask[pos];
          if (!c) {
            x++;
            continue;
          }
          let width = 1,
            height = 1;
          while (x + width < w && mask[pos + width] === c) width++;
          rows: while (y + height < h) {
            for (let j = 0; j < width; j++)
              if (mask[pos + height * w + j] !== c) break rows;
            height++;
          }
          for (let j = 0; j < height; j++)
            mask.fill(0, pos + j * w, pos + j * w + width);
          budget.take(7 * 8 + 4 * 10 * 4 + 6 * 4);
          quads.push(d, c, plane, x, y, width, height);
          x += width;
        }
    }
  }
  const count = quads.length / 7,
    positions = new Float32Array(count * 12),
    normals = new Float32Array(count * 12),
    colors = new Float32Array(count * 16),
    indices = new Uint32Array(count * 6);
  let transparent = false;
  for (let f = 0; f < count; f++) {
    const i = f * 7,
      d = quads[i],
      c = quads[i + 1],
      u = (d + 1) % 3,
      v = (d + 2) % 3,
      p = [0, 0, 0],
      n = [0, 0, 0];
    p[d] = quads[i + 2];
    n[d] = Math.sign(c);
    const color = 4 * Math.abs(c);
    const rgba = [
      linearMeshChannel(palette[color] / 255),
      linearMeshChannel(palette[color + 1] / 255),
      linearMeshChannel(palette[color + 2] / 255),
      palette[color + 3] / 255,
    ];
    transparent ||= rgba[3] < 1;
    for (let corner = 0; corner < 4; corner++) {
      const k = c > 0 ? corner : (4 - corner) % 4;
      p[u] = quads[i + 3] + (k === 1 || k === 2 ? quads[i + 5] : 0);
      p[v] = quads[i + 4] + (k >= 2 ? quads[i + 6] : 0);
      const vertex = f * 4 + corner;
      positions.set([p[0] - sx / 2, p[2] - sz / 2, sy / 2 - p[1]], vertex * 3);
      normals.set([n[0], n[2], -n[1]], vertex * 3);
      colors.set(rgba, vertex * 4);
    }
    const b = 4 * f;
    indices.set([b, b + 1, b + 2, b, b + 2, b + 3], f * 6);
  }
  return {
    size,
    voxelCount: voxels.length / 4,
    mode: "triangles",
    positions,
    normals,
    colors,
    indices,
    transparent,
  };
}
