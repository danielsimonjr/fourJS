import { BufferGeometry } from "./buffer-geometry.js";

interface MeshEdge {
  a: number;
  b: number;
  normal: [number, number, number];
  boundary: boolean;
  crease: boolean;
}

/** Extracts distinct triangle edges in first-encounter order, honoring authored material groups on indexed input. */
export function wireframeGeometry(source: BufferGeometry): BufferGeometry {
  return extractEdges(source);
}

/** Extracts boundary and crease lines. The minimum angle between faces is in radians. */
export function edgesGeometry(
  source: BufferGeometry,
  thresholdAngle = Math.PI / 180,
): BufferGeometry {
  if (
    !Number.isFinite(thresholdAngle) ||
    thresholdAngle < 0 ||
    thresholdAngle > Math.PI
  ) {
    throw new RangeError("thresholdAngle must be between zero and π radians.");
  }
  return extractEdges(source, Math.cos(thresholdAngle));
}

/** Welds coincident positions across attribute seams when identifying shared edges. */
function extractEdges(
  source: BufferGeometry,
  threshold?: number,
): BufferGeometry {
  if (source.mode !== "triangles")
    throw new RangeError("Edge extraction requires triangle geometry.");
  const { positions, indices } = source;
  const count = indices?.length ?? source.vertexCount;
  const edges = new Map<string, MeshEdge>();
  const keys: string[] = [];
  for (let offset = 0; offset < positions.length; offset += 3) {
    keys.push(
      `${positions[offset]},${positions[offset + 1]},${positions[offset + 2]}`,
    );
  }

  const groups =
    threshold === undefined && indices && source.groups.length
      ? source.groups
      : [{ start: 0, count }];
  for (const group of groups) {
    const start = Math.max(0, group.start);
    const end = Math.min(count, group.start + group.count);
    for (let index = start; index + 2 < end; index += 3) {
      const a = indices?.[index] ?? index;
      const b = indices?.[index + 1] ?? index + 1;
      const c = indices?.[index + 2] ?? index + 2;
      const ux = positions[b * 3] - positions[a * 3];
      const uy = positions[b * 3 + 1] - positions[a * 3 + 1];
      const uz = positions[b * 3 + 2] - positions[a * 3 + 2];
      const vx = positions[c * 3] - positions[a * 3];
      const vy = positions[c * 3 + 1] - positions[a * 3 + 1];
      const vz = positions[c * 3 + 2] - positions[a * 3 + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const length = Math.hypot(nx, ny, nz);
      if (length === 0) continue;
      const normal: [number, number, number] = [
        nx / length,
        ny / length,
        nz / length,
      ];
      const corners = [a, b, c];
      for (let side = 0; side < 3; side++) {
        const first = corners[side];
        const second = corners[(side + 1) % 3];
        const ka = keys[first],
          kb = keys[second];
        const key = ka < kb ? ka + "|" + kb : kb + "|" + ka;
        const previous = edges.get(key);
        if (previous === undefined) {
          edges.set(key, {
            a: first,
            b: second,
            normal,
            boundary: true,
            crease: false,
          });
        } else {
          previous.boundary = false;
          if (threshold !== undefined) {
            const [x, y, z] = previous.normal;
            previous.crease ||=
              x * normal[0] + y * normal[1] + z * normal[2] <= threshold;
          }
        }
      }
    }
  }

  const lines: number[] = [];
  for (const edge of edges.values()) {
    if (threshold !== undefined && !edge.boundary && !edge.crease) continue;
    for (const i of [edge.a, edge.b])
      lines.push(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]);
  }
  return new BufferGeometry({
    positions: new Float32Array(lines),
    mode: "lines",
  });
}
