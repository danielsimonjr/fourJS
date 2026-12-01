import type { ThreeMfLattice } from "@fourjs/assets";
import {
  cylinderGeometry,
  mergeGeometries,
  spherePatchGeometry,
  transformGeometry,
  type BufferGeometry,
} from "@fourjs/geometry";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";

/** Tessellate tapered struts and shared joint balls as a single indexed 3MF mesh. */
export function latticeGeometry(lattice: ThreeMfLattice) {
  const pieces: BufferGeometry[] = [];
  const up = new Vector3(0, 1, 0),
    start = new Vector3(),
    end = new Vector3(),
    direction = new Vector3(),
    mid = new Vector3(),
    rotation = new Quaternion(),
    matrix = new Matrix4();
  function append(source: BufferGeometry) {
    try {
      pieces.push(transformGeometry(source, matrix));
    } finally {
      source.dispose();
    }
  }
  try {
    for (const beam of lattice.beams) {
      start.set(...beam.start);
      end.set(...beam.end);
      const length = direction.subVectors(end, start).length();
      rotation.setFromUnitVectors(up, direction.normalize());
      matrix
        .makeRotationFromQuaternion(rotation)
        .setPosition(mid.addVectors(start, end).multiplyScalar(0.5));
      append(
        cylinderGeometry({
          radiusTop: beam.endRadius,
          radiusBottom: beam.startRadius,
          height: length,
          radialSegments: 8,
          capped: lattice.capped,
        }),
      );
    }
    for (const ball of lattice.balls) {
      matrix.makeTranslation(...ball.center);
      append(
        spherePatchGeometry({
          radius: ball.radius,
          widthSegments: 8,
          heightSegments: 6,
        }),
      );
    }
    return pieces.length ? mergeGeometries(pieces) : undefined;
  } finally {
    for (const piece of pieces) piece.dispose();
  }
}
