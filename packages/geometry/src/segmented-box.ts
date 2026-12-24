import { BufferGeometry } from "./buffer-geometry.js";
import {
  createIndices,
  requirePositive,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";
import { boxGeometry, type BoxGeometryOptions } from "./primitives.js";

/** Extents and independent face-grid subdivision counts. */
export interface SegmentedBoxGeometryOptions extends BoxGeometryOptions {
  /** Number of cells along X. Defaults to one. */
  widthSegments?: number;
  /** Number of cells along Y. Defaults to one. */
  heightSegments?: number;
  /** Number of cells along Z. Defaults to one. */
  depthSegments?: number;
}

/** Construct a hard-edged box with independently subdivided faces and six material groups. */
export function segmentedBoxGeometry(
  options: SegmentedBoxGeometryOptions = {},
): BufferGeometry {
  const axes = ["width", "height", "depth"] as const;
  const extents = axes.map((name) => requirePositive(name, options[name] ?? 1));
  const steps = axes.map((axis) => {
    const name = `${axis}Segments` as const;
    return requireSegments(name, options[name] ?? 1, 1);
  });
  const [x, y, z] = steps;
  if (x === 1 && y === 1 && z === 1) return boxGeometry(options);
  const cells = 2 * (x * y + y * z + z * x);
  const vertices = requireVertexCount(cells + 4 * (x + y + z) + 6);
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const uvs = new Float32Array(vertices * 2);
  const indices = createIndices(cells * 6, vertices);
  let vertex = 0;
  let index = 0;
  const starts: number[] = [];
  // Preserve the native face storage order (+Z, -Z, +X, -X, +Y, -Y).
  for (let face = 0; face < 6; face++) {
    const axis = (Math.floor(face / 2) + 2) % 3;
    const side = face % 2 === 0 ? 1 : -1;
    const uAxis = axis === 0 ? 2 : 0;
    const vAxis = 3 - axis - uAxis;
    const cols = steps[uAxis],
      rows = steps[vAxis];
    const uExtent =
      extents[uAxis] * (axis === 0 ? -side : axis === 2 ? side : 1);
    const vExtent = extents[vAxis] * (axis === 1 ? -side : 1);
    starts.push(index);
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++, vertex++) {
        const u = col / cols;
        const v = row / rows;
        positions[vertex * 3 + axis] = (side * extents[axis]) / 2;
        positions[vertex * 3 + uAxis] = (u - 0.5) * uExtent;
        positions[vertex * 3 + vAxis] = (v - 0.5) * vExtent;
        normals[vertex * 3 + axis] = side;
        uvs[vertex * 2] = u;
        uvs[vertex * 2 + 1] = v;
        if (row < rows && col < cols) {
          const topLeft = vertex + cols + 1;
          const topRight = topLeft + 1;
          indices[index++] = vertex;
          indices[index++] = vertex + 1;
          indices[index++] = topRight;
          indices[index++] = vertex;
          indices[index++] = topRight;
          indices[index++] = topLeft;
        }
      }
    }
  }
  const geometry = new BufferGeometry({ positions, normals, uvs, indices });
  starts.push(index);
  for (let material = 0; material < 6; material++) {
    const face = (material + 2) % 6;
    geometry.addGroup(starts[face], starts[face + 1] - starts[face], material);
  }
  return geometry;
}
