import { Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import {
  createIndices,
  gridIndices,
  requirePositive,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";

/** Options for {@link torusKnotGeometry}. Coprime winding counts trace one knot. */
export interface TorusKnotGeometryOptions {
  /** Radius of the underlying torus. Defaults to 1. */
  radius?: number;
  /** Tube radius. Defaults to 0.4. */
  tube?: number;
  /** Number of segments along the curve. Defaults to 64. */
  tubularSegments?: number;
  /** Number of segments around the tube. Defaults to 8. */
  radialSegments?: number;
  /** Number of turns about the Z axis. Defaults to 2; must be a nonzero integer. */
  p?: number;
  /** Number of turns about the inner circle of the torus. Defaults to 3. */
  q?: number;
}

/** Samples the centreline of a unit torus knot at the angular parameter. */
function sampleKnot(
  angle: number,
  windingRatio: number,
  target: Vector3,
): void {
  const minorAngle = windingRatio * angle;
  const distance = 1 + 0.5 * Math.cos(minorAngle);
  target.set(
    distance * Math.cos(angle),
    distance * Math.sin(angle),
    0.5 * Math.sin(minorAngle),
  );
}

/** Sweeps a circular tube around a closed torus-knot curve with independent UV seams. */
export function torusKnotGeometry(
  options: TorusKnotGeometryOptions = {},
): BufferGeometry {
  const radius = requirePositive("radius", options.radius ?? 1);
  const tube = requirePositive("tube", options.tube ?? 0.4);
  const rows = requireSegments(
    "tubularSegments",
    options.tubularSegments ?? 64,
    3,
  );
  const columns = requireSegments(
    "radialSegments",
    options.radialSegments ?? 8,
    3,
  );
  const p = options.p ?? 2;
  const q = options.q ?? 3;
  if (!Number.isSafeInteger(p) || p === 0 || !Number.isSafeInteger(q))
    throw new RangeError(
      "Knot windings must be integers and p must be nonzero.",
    );

  const count = requireVertexCount((rows + 1) * (columns + 1));
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices = createIndices(rows * columns * 6, count);
  const centre = new Vector3();
  const ahead = new Vector3();
  const tangent = new Vector3();
  const binormal = new Vector3();
  const normal = new Vector3();
  const outward = new Vector3();
  let vertex = 0;

  for (let row = 0; row <= rows; row++) {
    const u = row / rows;
    const angle = u * p * 2 * Math.PI;
    sampleKnot(angle, q / p, centre);
    // The forward sample fixes the cross-section orientation used by r187.
    sampleKnot(angle + 0.01, q / p, ahead);
    tangent.copy(ahead).sub(centre);
    normal.copy(ahead).add(centre);
    binormal.copy(tangent).cross(normal).normalize();
    normal.copy(binormal).cross(tangent).normalize();
    for (let column = 0; column <= columns; column++) {
      const v = column / columns;
      const rotation = 2 * Math.PI * v;
      outward
        .copy(normal)
        .scale(-Math.cos(rotation))
        .addScaled(binormal, Math.sin(rotation));
      normals[vertex * 3] = outward.x;
      normals[vertex * 3 + 1] = outward.y;
      normals[vertex * 3 + 2] = outward.z;
      positions[vertex * 3] = centre.x * radius + outward.x * tube;
      positions[vertex * 3 + 1] = centre.y * radius + outward.y * tube;
      positions[vertex * 3 + 2] = centre.z * radius + outward.z * tube;
      uvs[vertex * 2] = u;
      uvs[vertex * 2 + 1] = v;
      vertex++;
    }
  }
  gridIndices(rows, columns, indices);
  return new BufferGeometry({ positions, normals, uvs, indices });
}
