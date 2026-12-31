import { Vector3, Vector4 } from "../../math.js";
import { calcSurfacePoint } from "./NURBSUtils.js";
import {
  type Net,
  controlVector,
  knotParameter,
  axisCount,
  checkDimension,
} from "./nurbs-support.js";

/** Editable rectangular control net with normalized U and V parameters. */
export class NURBSSurface {
  knots1: number[];
  knots2: number[];
  controlPoints: Vector4[][];
  constructor(
    public degree1: number,
    public degree2: number,
    knots1: readonly number[],
    knots2: readonly number[],
    points: Net,
  ) {
    checkDimension(points, axisCount(degree1, knots1));
    const count = axisCount(degree2, knots2);
    this.knots1 = knots1.slice();
    this.knots2 = knots2.slice();
    this.controlPoints = points.map((row) => {
      checkDimension(row, count);
      return row.map(controlVector);
    });
  }
  /** Sample into the given vector, including both boundary curves. */
  getPoint(u: number, v: number, target = new Vector3()) {
    return calcSurfacePoint(
      this.degree1,
      this.degree2,
      this.knots1,
      this.knots2,
      this.controlPoints,
      knotParameter(this.knots1, u),
      knotParameter(this.knots2, v),
      target,
    );
  }
}
