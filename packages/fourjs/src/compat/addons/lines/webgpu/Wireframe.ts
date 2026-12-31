import { Line2NodeMaterial as LineMaterial } from "../../../wide-line-material.js";
import { WireframeGeometry2 } from "../WireframeGeometry2.js";
import type { LineSegmentsGeometry } from "../LineSegmentsGeometry.js";
import { LineSegments2 } from "./LineSegments2.js";

/** A mesh edge overlay with the same line and dash controls as independent strokes. */
class NodeWireframe extends LineSegments2 {
  readonly isWireframe = true;
  override type = "Wireframe";
  constructor(
    geometry: LineSegmentsGeometry = new WireframeGeometry2(),
    material = new LineMaterial(),
  ) {
    super(geometry, material);
  }
}

export { NodeWireframe as Wireframe };
