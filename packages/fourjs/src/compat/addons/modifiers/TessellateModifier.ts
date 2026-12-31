import { tessellateMesh } from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";

/**
 * Subdivides long triangle edges by bisection using native `@fourjs/geometry`
 * `tessellateMesh`, interpolating all aligned vertex streams.
 */
export class TessellateModifier {
  maxEdgeLength: number;
  maxIterations: number;

  constructor(maxEdgeLength = 0.1, maxIterations = 6) {
    this.maxEdgeLength = maxEdgeLength;
    this.maxIterations = maxIterations;
  }

  modify(geometry: BufferGeometry): BufferGeometry {
    const native = tessellateMesh(
      geometry.native,
      this.maxEdgeLength,
      this.maxIterations,
    );
    return new BufferGeometry(native);
  }
}
