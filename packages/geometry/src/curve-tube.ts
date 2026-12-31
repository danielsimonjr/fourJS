import { computePathFrames, type PathFrames, Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import {
  createIndices,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";
import type { ExtrusionPath } from "./projected-extrusion.js";

/** Sweeps a circular tube using authored arc-length positions and tangents. U runs along the path and V around each ring, matching r187 TubeGeometry. */
export function curveTubeGeometry(
  path: ExtrusionPath,
  options: {
    readonly tubularSegments?: number;
    readonly radialSegments?: number;
    readonly radius?: number;
    readonly closed?: boolean;
    /** Receive the transported bases once after sampling the tube. Includes
     * both endpoints. The geometry does not retain these vectors. */
    readonly onFrames?: (frames: PathFrames) => void;
  } = {},
): BufferGeometry {
  const rows = requireSegments(
    "tubularSegments",
    options.tubularSegments ?? 64,
    1,
  );
  const cols = requireSegments(
    "radialSegments",
    options.radialSegments ?? 8,
    1,
  );
  const radius = options.radius ?? 1,
    closed = options.closed ?? false;
  if (!Number.isFinite(radius))
    throw new RangeError("Tube radius must be finite.");
  const count = requireVertexCount((rows + 1) * (cols + 1)),
    stride = cols + 1;
  const frames = computePathFrames(path, rows, closed);
  const positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    uvs = new Float32Array(count * 2),
    indices = createIndices(rows * cols * 6, count);
  const n = new Vector3();
  let cursor = 0;
  for (let row = 0; row <= rows; row++) {
    const index = closed && row === rows ? 0 : row,
      center = path.getPointAt(index / rows);
    if (![center.x, center.y, center.z].every(Number.isFinite))
      throw new RangeError("Tube path positions must be finite.");
    for (let col = 0; col <= cols; col++) {
      const v = col / cols,
        angle = v * 2 * Math.PI;
      n.copy(frames.normals[index])
        .scale(-Math.cos(angle))
        .addScaled(frames.binormals[index], Math.sin(angle))
        .normalize();
      const a = row * stride + col;
      positions[a * 3] = center.x + radius * n.x;
      positions[a * 3 + 1] = center.y + radius * n.y;
      positions[a * 3 + 2] = center.z + radius * n.z;
      n.toArray(normals, a * 3);
      uvs[a * 2] = row / rows;
      uvs[a * 2 + 1] = v;
      if (row < rows && col < cols) {
        const b = a + stride;
        indices[cursor++] = a;
        indices[cursor++] = b;
        indices[cursor++] = a + 1;
        indices[cursor++] = b;
        indices[cursor++] = b + 1;
        indices[cursor++] = a + 1;
      }
    }
  }
  options.onFrames?.(frames);
  return new BufferGeometry({ positions, normals, uvs, indices });
}
