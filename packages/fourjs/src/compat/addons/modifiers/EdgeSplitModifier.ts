import { splitMeshEdges } from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";

/**
 * Splits sharp shading seams above a cutoff dihedral angle using native
 * `@fourjs/geometry` `splitMeshEdges`.
 */
export class EdgeSplitModifier {
  modify(
    geometry: BufferGeometry,
    cutOffAngle: number,
    tryKeepNormals = true,
  ): BufferGeometry {
    const native = splitMeshEdges(geometry.native, cutOffAngle, tryKeepNormals);
    return new BufferGeometry(native);
  }
}
