import { Quaternion } from "./quaternion.js";
import { Vector3 } from "./vector3.js";

/** Orthonormal bases at equal distances along a path, including both endpoints. */
export interface PathFrames {
  readonly tangents: readonly Vector3[];
  readonly normals: readonly Vector3[];
  readonly binormals: readonly Vector3[];
}

/** Transports a perpendicular frame along a path. Closed paths distribute residual twist across the loop. */
export function computePathFrames(
  path: {
    getTangentAt(
      fraction: number,
    ): Readonly<{ x: number; y: number; z: number }>;
  },
  segments: number,
  closed = false,
): PathFrames {
  if (!Number.isSafeInteger(segments) || segments < 1)
    throw new RangeError("Path frames need a positive integer segment count.");
  const tangents: Vector3[] = [],
    normals: Vector3[] = [],
    binormals: Vector3[] = [];
  const axis = new Vector3(),
    rotation = new Quaternion();
  for (let i = 0; i <= segments; i++) {
    const { x, y, z } = path.getTangentAt(i / segments);
    const tangent = new Vector3(x, y, z);
    const length = Math.hypot(tangent.x, tangent.y, tangent.z);
    if (!Number.isFinite(length) || length === 0)
      throw new RangeError(
        "A path frame needs a finite nonzero tangent at each sample.",
      );
    tangent.set(tangent.x / length, tangent.y / length, tangent.z / length);
    tangents.push(tangent);
    let normal: Vector3;
    if (i === 0) {
      const x = Math.abs(tangent.x),
        y = Math.abs(tangent.y),
        z = Math.abs(tangent.z);
      if (z <= x && z <= y) axis.set(0, 0, 1);
      else if (y <= x) axis.set(0, 1, 0);
      else axis.set(1, 0, 0);
      axis.crossVectors(tangent, axis).normalize();
      normal = new Vector3().crossVectors(tangent, axis);
    } else {
      const previous = tangents[i - 1];
      normal = normals[i - 1].clone();
      axis.crossVectors(previous, tangent);
      const sin = axis.length();
      if (sin > Number.EPSILON)
        normal.applyQuaternion(
          rotation.setFromAxisAngle(
            axis,
            Math.atan2(sin, previous.dot(tangent)),
          ),
        );
    }
    normals.push(normal);
    binormals.push(new Vector3().crossVectors(tangent, normal));
  }
  if (closed) {
    const last = normals[segments],
      first = normals[0];
    const sign = tangents[0].dot(axis.crossVectors(first, last)) > 0 ? -1 : 1;
    const twist = sign * first.angleTo(last);
    for (let i = 1; i <= segments; i++) {
      normals[i].applyQuaternion(
        rotation.setFromAxisAngle(tangents[i], (twist * i) / segments),
      );
      binormals[i].crossVectors(tangents[i], normals[i]);
    }
  }
  return { tangents, normals, binormals };
}
