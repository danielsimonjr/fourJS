import { Line2NodeMaterial as LineMaterial } from "../../../wide-line-material.js";
import { LineGeometry } from "../LineGeometry.js";
import { LineSegments2 } from "./LineSegments2.js";

/** A connected polyline with round caps. */
class NodeLine2 extends LineSegments2<LineGeometry> {
  readonly isLine2 = true;
  override type = "Line2";
  constructor(geometry = new LineGeometry(), material = new LineMaterial()) {
    super(geometry, material);
  }
}

export { NodeLine2 as Line2 };
