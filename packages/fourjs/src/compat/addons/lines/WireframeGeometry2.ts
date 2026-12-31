import type { BufferGeometry } from "../../geometry.js";
import { LineSegmentsGeometry } from "./LineSegmentsGeometry.js";

/** Unique mesh edges, stored as wide-line endpoint pairs. */
export class WireframeGeometry2 extends LineSegmentsGeometry {
  readonly isWireframeGeometry2 = true;
  override type = "WireframeGeometry2";
  constructor(source?: BufferGeometry) {
    super();
    if (!source) return;
    try {
      this.meshEdges(source);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
}
