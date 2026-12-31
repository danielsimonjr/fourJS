import { Line2NodeMaterial } from "../../../wide-line-material.js";
import { LineSegments2 as Strokes } from "../LineSegments2.js";
import { LineSegmentsGeometry } from "../LineSegmentsGeometry.js";

/** Independent strokes with a typed node material by default. */
class NodeLineSegments2<
  G extends LineSegmentsGeometry = LineSegmentsGeometry,
> extends Strokes<G, Line2NodeMaterial> {
  constructor(
    geometry = new LineSegmentsGeometry() as G,
    material = new Line2NodeMaterial(),
  ) {
    super(geometry, material);
  }
}

export { NodeLineSegments2 as LineSegments2 };
