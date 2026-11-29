import type { Capsule } from "./capsule.js";
import type { Triangle } from "./triangle.js";
import { Vector3 } from "./vector3.js";

/** A closest pair on the capsule axis and triangle, with their separating direction. */
export class CapsuleTriangleContact {
  /** Witness on the capsule's central segment. */
  readonly pointOnAxis = new Vector3();
  /** Witness on the triangle face, edge or vertex. */
  readonly pointOnTriangle = new Vector3();
  /** Unit vector from triangle to axis; coincident witnesses use the oriented face normal. */
  readonly normal = new Vector3();
  /** Capsule radius minus the distance from the central segment to the triangle. */
  depth = 0;

  /** Copies the contact into existing vector storage. */
  copy(contact: CapsuleTriangleContact): this {
    this.pointOnAxis.copy(contact.pointOnAxis);
    this.pointOnTriangle.copy(contact.pointOnTriangle);
    this.normal.copy(contact.normal);
    this.depth = contact.depth;
    return this;
  }
}

const axis = new Vector3(),
  edge = new Vector3(),
  offset = new Vector3(),
  cross = new Vector3(),
  temp = new Vector3();
const axisWitness = new Vector3(),
  triangleWitness = new Vector3(),
  bestAxis = new Vector3(),
  bestTriangle = new Vector3(),
  faceNormal = new Vector3();

/**
 * Finds two-sided contact with a filled triangle, including tangencies,
 * stationary spheres and collapsed edges. Writes the result only on contact.
 * If a coincident triangle has no face normal the contact normal is zero.
 */
export function capsuleTriangleContact(
  capsule: Capsule,
  triangle: Triangle,
  out: CapsuleTriangleContact,
): CapsuleTriangleContact | null {
  if (capsule.radius < 0) return null;
  const { start, end } = capsule.axis;
  let best = Infinity;
  const consider = (p: Vector3, q: Vector3) => {
    const d = p.distanceToSquared(q);
    if (d < best) {
      best = d;
      bestAxis.copy(p);
      bestTriangle.copy(q);
    }
  };
  axis.subVectors(end, start);
  triangle.getNormal(faceNormal);
  const startHeight = faceNormal.dot(offset.subVectors(start, triangle.a));
  const endHeight = faceNormal.dot(offset.subVectors(end, triangle.a));
  if (startHeight !== endHeight) {
    const t = startHeight / (startHeight - endHeight);
    if (t >= 0 && t <= 1) {
      capsule.axis.at(t, axisWitness);
      if (triangle.containsPoint(axisWitness))
        consider(axisWitness, axisWitness);
    }
  }
  if (best !== 0) {
    consider(start, triangle.closestPointToPoint(start, triangleWitness));
    consider(end, triangle.closestPointToPoint(end, triangleWitness));
    // For a disjoint segment, a closest pair involves an endpoint, a triangle
    // vertex, or the interiors of the segment and one triangle edge.
    for (let i = 0; i < 3; i++) {
      const a = i === 0 ? triangle.a : i === 1 ? triangle.b : triangle.c;
      const b = i === 0 ? triangle.b : i === 1 ? triangle.c : triangle.a;
      capsule.axis.closestPointToPoint(a, true, axisWitness);
      consider(axisWitness, a);
      edge.subVectors(b, a);
      cross.crossVectors(axis, edge);
      const denominator = cross.lengthSq();
      if (denominator === 0) continue;
      offset.subVectors(a, start);
      const s = temp.crossVectors(offset, edge).dot(cross) / denominator;
      const u = temp.crossVectors(offset, axis).dot(cross) / denominator;
      if (s >= 0 && s <= 1 && u >= 0 && u <= 1) {
        capsule.axis.at(s, axisWitness);
        triangleWitness.copy(a).addScaledVector(edge, u);
        consider(axisWitness, triangleWitness);
      }
    }
  }
  if (!(best <= capsule.radius * capsule.radius)) return null;
  const distance = Math.sqrt(best);
  out.pointOnAxis.copy(bestAxis);
  out.pointOnTriangle.copy(bestTriangle);
  if (distance > 0)
    out.normal.subVectors(bestAxis, bestTriangle).divideScalar(distance);
  else out.normal.copy(faceNormal).scale(startHeight + endHeight < 0 ? -1 : 1);
  out.depth = capsule.radius - distance;
  return out;
}
