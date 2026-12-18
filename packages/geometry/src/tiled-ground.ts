import { BufferGeometry } from "./buffer-geometry.js";
import {
  createIndices,
  gridIndices,
  requireSegments,
} from "./primitive-support.js";

/** Tile counts and per-tile mesh density on the XZ plane. */
export interface TiledGroundGeometryOptions {
  /** Left edge in local X coordinates. Defaults to -1. */
  readonly xmin?: number;
  /** Right edge in local X coordinates. Defaults to 1. */
  readonly xmax?: number;
  /** Lower edge in local Z coordinates. Defaults to -1. */
  readonly zmin?: number;
  /** Upper edge in local Z coordinates. Defaults to 1. */
  readonly zmax?: number;
  /** Number of tiles along X (w) and Z (h). Defaults to one on each axis. */
  readonly subdivisions?: { readonly w: number; readonly h: number };
  /** Quads per tile along X (w) and Z (h). Defaults to one on each axis. */
  readonly precision?: { readonly w: number; readonly h: number };
}

// Sample a shared lattice so independently textured tiles agree exactly at seams.
function axis(min: number, max: number, steps: number): Float32Array {
  if (
    !Number.isFinite(Math.fround(min)) ||
    !Number.isFinite(Math.fround(max)) ||
    min >= max
  )
    throw new RangeError(
      "Ground bounds must be finite and strictly increasing.",
    );
  const values = new Float32Array(steps + 1);
  values[0] = min;
  for (let i = 1; i <= steps; i++) {
    values[i] = i === steps ? max : min + (max - min) * (i / steps);
    if (values[i] <= values[i - 1])
      throw new RangeError(
        "Ground cells must have positive size at Float32 precision.",
      );
  }
  return values;
}

/**
 * Build a +Y-facing ground at y = 0. Each tile owns a complete unit UV square
 * and a contiguous index range, ordered by increasing X then increasing Z.
 * Counts must be positive integers. Adjacent samples must remain distinct in Float32.
 */
export function tiledGroundGeometry(
  options: TiledGroundGeometryOptions = {},
): BufferGeometry {
  const {
    xmin = -1,
    xmax = 1,
    zmin = -1,
    zmax = 1,
    subdivisions = { w: 1, h: 1 },
    precision = { w: 1, h: 1 },
  } = options;
  const columns = requireSegments("subdivisions.w", subdivisions.w, 1);
  const rows = requireSegments("subdivisions.h", subdivisions.h, 1);
  const width = requireSegments("precision.w", precision.w, 1);
  const height = requireSegments("precision.h", precision.h, 1);
  const vertices = columns * rows * (width + 1) * (height + 1);
  const indexCount = 6 * columns * rows * width * height;
  if (vertices * 3 > 0xffffffff || indexCount > 0xffffffff)
    throw new RangeError("Ground streams exceed 32-bit element counts.");
  const x = axis(xmin, xmax, columns * width);
  const z = axis(zmin, zmax, rows * height);
  const positions = new Float32Array(3 * vertices);
  const normals = new Float32Array(3 * vertices);
  const uvs = new Float32Array(2 * vertices);
  const indices = createIndices(indexCount, vertices);
  let vertex = 0,
    index = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      index = gridIndices(height, width, indices, index, vertex);
      for (let j = 0; j <= height; j++) {
        for (let i = 0; i <= width; i++, vertex++) {
          positions[3 * vertex] = x[col * width + i];
          positions[3 * vertex + 2] = z[row * height + j];
          normals[3 * vertex + 1] = 1;
          uvs[2 * vertex] = i / width;
          uvs[2 * vertex + 1] = j / height;
        }
      }
    }
  }
  return new BufferGeometry({ positions, normals, uvs, indices });
}
