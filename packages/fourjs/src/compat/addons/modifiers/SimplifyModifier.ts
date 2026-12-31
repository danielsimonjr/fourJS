import { simplifyGeometry } from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";

/**
 * Simplifies triangle geometry using native `@fourjs/geometry` plane-quadric
 * edge collapses while retaining surviving vertex attributes.
 */
export class SimplifyModifier {
  modify(geometry: BufferGeometry, count: number): BufferGeometry {
    if (!Number.isFinite(count) || count < 0)
      throw new RangeError(
        "SimplifyModifier count must be a finite nonnegative number.",
      );
    const native = geometry.native;
    const totalTriangles = Math.floor(native.drawCount / 3);
    const vertexCount = native.vertexCount;
    if (count === 0 || vertexCount === 0 || totalTriangles === 0) {
      return geometry.clone();
    }
    const targetVertices = Math.max(0, vertexCount - Math.floor(count));
    const ratio = targetVertices / vertexCount;
    const targetTriangles = Math.max(0, Math.round(totalTriangles * ratio));
    const reduced = simplifyGeometry(native, targetTriangles);
    return new BufferGeometry(reduced);
  }
}
