import { BufferGeometry } from "./buffer-geometry.js";
import {
  createIndices,
  requirePositive,
  requireSegments,
  requireNonNegative,
  requireVertexCount,
} from "./primitive-support.js";
import { boxGeometry, type BoxGeometryOptions } from "./primitives.js";

/** Overall dimensions, corner radius and subdivisions per rounded half-edge of a box. */
export interface RoundedBoxGeometryOptions extends BoxGeometryOptions {
  readonly radius?: number;
  readonly segments?: number;
  /** Planar UVs retain the native chart. Rounded UVs measure the flat span and quarter-circle edges as in r187. */
  readonly uvMode?: "planar" | "rounded";
}

// UV distance from the start of an axis-aligned face, through the arc and flat span.
function arcCoordinate(
  normalComponent: number,
  faceComponent: number,
  positive: boolean,
  radius: number,
  extent: number,
) {
  const arc = (Math.PI * radius) / 2,
    flat = 2 * (extent - radius),
    ratio = arc / (arc + flat) / 2;
  const angle = Math.atan2(Math.abs(normalComponent), Math.abs(faceComponent));
  const fromEnd = ratio * (1 - angle / (Math.PI / 4));
  return positive ? 1 - fromEnd : fromEnd;
}

/** Creates an indexed rounded box with analytic normals and a planar UV chart per face.
 * The radius is capped at half the shortest dimension. Zero radius produces a flat-sided box.
 */
export function roundedBoxGeometry(
  options: RoundedBoxGeometryOptions = {},
): BufferGeometry {
  const half = [
    requirePositive("width", options.width ?? 1) / 2,
    requirePositive("height", options.height ?? 1) / 2,
    requirePositive("depth", options.depth ?? 1) / 2,
  ];
  const radius = Math.min(
    requireNonNegative("radius", options.radius ?? 0.1),
    ...half,
  );
  const segments = requireSegments("segments", options.segments ?? 2, 1);
  if (radius === 0) return boxGeometry(options);
  const halfCell = 0.5 / (2 * segments + 1);
  const reversedCenter = Math.fround(halfCell) < halfCell;
  const core = half.map((extent) => extent - radius);
  // A flat span needs two distinct points with a zero tangential normal component.
  const counts = core.map((extent) => 2 * segments + (extent > 0 ? 2 : 1));
  const faceSizes = counts.map(
    (_, axis) => counts[(axis + 1) % 3] * counts[(axis + 2) % 3],
  );
  const vertices = requireVertexCount(2 * faceSizes.reduce((a, b) => a + b, 0));
  const quads = counts.reduce(
    (sum, _, axis) =>
      sum + 2 * (counts[(axis + 1) % 3] - 1) * (counts[(axis + 2) % 3] - 1),
    0,
  );
  const positions = new Float32Array(3 * vertices),
    normals = new Float32Array(3 * vertices),
    uvs = new Float32Array(2 * vertices),
    indices = createIndices(6 * quads, vertices);
  const groups: { start: number; count: number }[] = [];
  let vertex = 0,
    index = 0;
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3;
    for (const side of [-1, 1]) {
      const start = index;
      for (let row = 0; row < counts[v]; row++) {
        const vPositive = row > segments;
        const ny =
          (row - segments - (vPositive && core[v] > 0 ? 1 : 0)) / segments;
        for (let col = 0; col < counts[u]; col++, vertex++) {
          const uPositive = col > segments;
          const nx =
            (col - segments - (uPositive && core[u] > 0 ? 1 : 0)) / segments;
          const unit = 1 / Math.hypot(1, nx, ny),
            i = vertex * 3;
          normals[i + axis] = side * unit;
          normals[i + u] = side * nx * unit;
          normals[i + v] = ny * unit;
          positions[i + axis] = side * (core[axis] + radius * unit);
          positions[i + u] =
            side * ((uPositive ? 1 : -1) * core[u] + radius * nx * unit);
          positions[i + v] =
            (vPositive ? 1 : -1) * core[v] + radius * ny * unit;
          uvs[2 * vertex] = 0.5 + (side * positions[i + u]) / (2 * half[u]);
          uvs[2 * vertex + 1] = 0.5 + positions[i + v] / (2 * half[v]);
          if (options.uvMode === "rounded") {
            const faceU = axis === 0 ? 2 : 0,
              faceV = axis === 1 ? 2 : 1;
            // Two vertices along a flat span share a normal but occupy opposite ends of its UV interval.
            const positive = (k: number) => {
              const upper = k === u ? (side === 1) === uPositive : vPositive;
              // r187 projects a Float32 unit box, then subtracts the unrounded half-cell.
              return normals[i + k] === 0 && reversedCenter ? !upper : upper;
            };
            const along = (k: number) =>
              arcCoordinate(
                normals[i + k],
                normals[i + axis],
                positive(k),
                radius,
                half[k],
              );
            const a = along(faceU),
              b = along(faceV);
            uvs[2 * vertex] =
              (axis === 0 && side === 1) || (axis === 2 && side === -1)
                ? 1 - a
                : a;
            uvs[2 * vertex + 1] = axis === 1 && side === 1 ? 1 - b : b;
          }
          if (row + 1 < counts[v] && col + 1 < counts[u]) {
            const next = vertex + counts[u];
            indices[index++] = vertex;
            indices[index++] = vertex + 1;
            indices[index++] = next;
            indices[index++] = vertex + 1;
            indices[index++] = next + 1;
            indices[index++] = next;
          }
        }
      }
      groups[axis * 2 + Number(side < 0)] = { start, count: index - start };
    }
  }
  const geometry = new BufferGeometry({ positions, normals, uvs, indices });
  for (const [slot, group] of groups.entries())
    geometry.addGroup(group.start, group.count, slot);
  return geometry;
}
