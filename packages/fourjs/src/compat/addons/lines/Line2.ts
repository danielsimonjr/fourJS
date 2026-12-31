import { LineMaterial } from "./LineMaterial.js";
import { LineGeometry } from "./LineGeometry.js";
import { LineSegments2 } from "./LineSegments2.js";

/** A connected polyline with round caps. */
export class Line2 extends LineSegments2<LineGeometry> {
  readonly isLine2 = true;
  override type = "Line2";
  constructor(geometry = new LineGeometry(), material = new LineMaterial()) {
    super(geometry, material);
  }
}
