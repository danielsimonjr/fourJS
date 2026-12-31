import { Vector3, Vector4 } from "../../math.js";
import { calcVolumePoint } from "./NURBSUtils.js";
import {
  type Grid,
  controlVector,
  knotParameter,
  axisCount,
  checkDimension,
} from "./nurbs-support.js";

/** Editable three-dimensional rational lattice with normalized parameters. */
export class NURBSVolume {
  knots1: number[];
  knots2: number[];
  knots3: number[];
  controlPoints: Vector4[][][];
  constructor(
    public degree1: number,
    public degree2: number,
    public degree3: number,
    knots1: readonly number[],
    knots2: readonly number[],
    knots3: readonly number[],
    points: Grid,
  ) {
    checkDimension(points, axisCount(degree1, knots1));
    const rows = axisCount(degree2, knots2),
      count = axisCount(degree3, knots3);
    this.knots1 = knots1.slice();
    this.knots2 = knots2.slice();
    this.knots3 = knots3.slice();
    this.controlPoints = points.map((net) => {
      checkDimension(net, rows);
      return net.map((row) => {
        checkDimension(row, count);
        return row.map(controlVector);
      });
    });
  }
  /** Sample a position inside the lattice or on its boundary. */
  getPoint(u: number, v: number, w: number, target = new Vector3()) {
    return calcVolumePoint(
      this.degree1,
      this.degree2,
      this.degree3,
      this.knots1,
      this.knots2,
      this.knots3,
      this.controlPoints,
      knotParameter(this.knots1, u),
      knotParameter(this.knots2, v),
      knotParameter(this.knots3, w),
      target,
    );
  }
}
