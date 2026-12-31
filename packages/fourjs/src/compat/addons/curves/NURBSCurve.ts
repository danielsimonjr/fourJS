import { Curve } from "../../curves.js";
import { Vector3, Vector4 } from "../../math.js";
import { calcBSplinePoint, calcNURBSDerivatives } from "./NURBSUtils.js";
import {
  type Row,
  controlVector,
  knotParameter,
  axisCount,
  checkDimension,
  basis,
} from "./nurbs-support.js";

/** Mutable rational spline with an optional interval selected by knot indices. */
export class NURBSCurve extends Curve<Vector3> {
  override type = "NURBSCurve";
  readonly isNURBSCurve = true;
  knots: number[];
  controlPoints: Vector4[];
  constructor(
    public degree = 1,
    knots: readonly number[] = [0, 0, 1, 1],
    controlPoints: Row = [new Vector4(0, 0, 0, 1), new Vector4(1, 0, 0, 1)],
    public startKnot = 0,
    public endKnot = knots.length - 1,
  ) {
    super();
    checkDimension(controlPoints, axisCount(degree, knots));
    basis(degree, knots, knotParameter(knots, 0, startKnot, endKnot));
    this.knots = knots.slice();
    this.controlPoints = controlPoints.map(controlVector);
  }
  override getPoint(t: number, target = new Vector3()) {
    const u = knotParameter(this.knots, t, this.startKnot, this.endKnot);
    const p = calcBSplinePoint(this.degree, this.knots, this.controlPoints, u);
    if (!p.w) throw new RangeError("Cannot project a zero NURBS weight.");
    return target.set(p.x / p.w, p.y / p.w, p.z / p.w);
  }
  override getTangent(t: number, target = new Vector3()) {
    const u = knotParameter(this.knots, t, this.startKnot, this.endKnot);
    const velocity = calcNURBSDerivatives(
      this.degree,
      this.knots,
      this.controlPoints,
      u,
      1,
    )[1];
    return target.copy(velocity).normalize();
  }
  override copy(source: this): this {
    super.copy(source);
    this.degree = source.degree;
    this.knots = source.knots.slice();
    this.controlPoints = source.controlPoints.map(controlVector);
    this.startKnot = source.startKnot;
    this.endKnot = source.endKnot;
    return this;
  }
  override toJSON() {
    return {
      ...super.toJSON(),
      degree: this.degree,
      knots: this.knots.slice(),
      startKnot: this.startKnot,
      endKnot: this.endKnot,
      controlPoints: this.controlPoints.map((p) => [p.x, p.y, p.z, p.w]),
    };
  }
  override fromJSON(data: Record<string, unknown>): this {
    const { degree, knots, startKnot = 0, controlPoints } = data;
    if (
      typeof degree !== "number" ||
      !Array.isArray(knots) ||
      !Array.isArray(controlPoints) ||
      typeof startKnot !== "number"
    )
      throw new TypeError("Expected a NURBS curve record.");
    const endKnot = data.endKnot ?? knots.length - 1;
    if (typeof endKnot !== "number")
      throw new TypeError("Invalid final knot index.");
    const points = controlPoints.map((values: unknown) => {
      if (
        !Array.isArray(values) ||
        values.length !== 4 ||
        !values.every(
          (v): v is number => typeof v === "number" && Number.isFinite(v),
        )
      )
        throw new TypeError("Expected four finite coordinates per control.");
      return new Vector4(values[0], values[1], values[2], values[3]);
    });
    const parsed = new NURBSCurve(degree, knots, points, startKnot, endKnot);
    super.fromJSON(data);
    this.degree = degree;
    this.knots = parsed.knots;
    this.controlPoints = parsed.controlPoints;
    this.startKnot = startKnot;
    this.endKnot = endKnot;
    return this;
  }
}
