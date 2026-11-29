import type { Matrix4 } from "./matrix4.js";
import { Vector3 } from "./vector3.js";

/** Clamps a line parameter to the closed segment. */
function clampParameter(t: number): number {
  return Math.max(0, Math.min(1, t));
}

/** Applies a homogeneous point transformation, including its perspective divide. */
function project(point: Vector3, matrix: Matrix4): void {
  const { x, y, z } = point;
  const m = matrix.elements;
  const inverseW = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15]);
  point.set(
    (m[0] * x + m[4] * y + m[8] * z + m[12]) * inverseW,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) * inverseW,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) * inverseW,
  );
}

/** A finite three-dimensional line segment. The constructor retains its endpoint vectors. */
export class Line3 {
  constructor(
    public start = new Vector3(),
    public end = new Vector3(),
  ) {}

  /** Copies new coordinates into the existing endpoint vectors. */
  set(start: Vector3, end: Vector3): this {
    const { x, y, z } = end;
    this.start.copy(start);
    this.end.set(x, y, z);
    return this;
  }

  /** Copies the endpoint coordinates of another segment. */
  copy(line: Line3): this {
    return this.set(line.start, line.end);
  }

  /** Creates an independent segment with individually cloned endpoints. */
  clone(): Line3 {
    return new Line3(this.start.clone(), this.end.clone());
  }

  /** Compares both endpoints, in order, component by component. */
  equals(line: Line3): boolean {
    const { start, end } = line;
    return (
      this.start.x === start.x &&
      this.start.y === start.y &&
      this.start.z === start.z &&
      this.end.x === end.x &&
      this.end.y === end.y &&
      this.end.z === end.z
    );
  }

  /** Writes the midpoint into the supplied vector. */
  getCenter(target: Vector3): Vector3 {
    const { start, end } = this;
    return target.set(
      (start.x + end.x) * 0.5,
      (start.y + end.y) * 0.5,
      (start.z + end.z) * 0.5,
    );
  }

  /** Writes the vector from start to end. */
  delta(target: Vector3): Vector3 {
    const { start, end } = this;
    return target.set(end.x - start.x, end.y - start.y, end.z - start.z);
  }

  /** Returns the squared length of the segment. */
  distanceSq(): number {
    return this.start.distanceToSq(this.end);
  }

  /** Returns the Euclidean length of the segment. */
  distance(): number {
    return this.start.distanceTo(this.end);
  }

  /** Interpolates between endpoints. Parameters outside [0,1] extrapolate. */
  at(t: number, target: Vector3): Vector3 {
    const { start, end } = this;
    return target.set(
      start.x + (end.x - start.x) * t,
      start.y + (end.y - start.y) * t,
      start.z + (end.z - start.z) * t,
    );
  }

  /** Finds the closest line parameter, optionally restricting it to the segment. */
  closestPointToPointParameter(point: Vector3, clampToLine: boolean): number {
    const { start, end } = this;
    const dx = end.x - start.x,
      dy = end.y - start.y,
      dz = end.z - start.z;
    const squaredLength = dx * dx + dy * dy + dz * dz;
    if (squaredLength === 0) return 0;
    const t =
      ((point.x - start.x) * dx +
        (point.y - start.y) * dy +
        (point.z - start.z) * dz) /
      squaredLength;
    return clampToLine ? clampParameter(t) : t;
  }

  /** Writes the closest projected point into caller-owned storage. */
  closestPointToPoint(
    point: Vector3,
    clampToLine: boolean,
    target: Vector3,
  ): Vector3 {
    return this.at(
      this.closestPointToPointParameter(point, clampToLine),
      target,
    );
  }

  /** Returns squared separation and optionally writes a closest point on each finite segment. */
  distanceSqToLine3(
    line: Line3,
    closestHere?: Vector3,
    closestThere?: Vector3,
  ): number {
    const p = this.start,
      q = line.start;
    const ux = this.end.x - p.x,
      uy = this.end.y - p.y,
      uz = this.end.z - p.z;
    const vx = line.end.x - q.x,
      vy = line.end.y - q.y,
      vz = line.end.z - q.z;
    const rx = p.x - q.x,
      ry = p.y - q.y,
      rz = p.z - q.z;
    const uu = ux * ux + uy * uy + uz * uz;
    const vv = vx * vx + vy * vy + vz * vz;
    const ur = ux * rx + uy * ry + uz * rz;
    const vr = vx * rx + vy * ry + vz * rz;
    const epsilonSq = 1e-8 * 1e-8;
    let s = 0,
      t = 0;
    if (uu <= epsilonSq) {
      if (vv > epsilonSq) t = clampParameter(vr / vv);
    } else if (vv <= epsilonSq) {
      s = clampParameter(-ur / uu);
    } else {
      // Minimize |p + s*u - q - t*v|². If the supporting lines are
      // parallel, begin at p. An out-of-range t fixes an endpoint on line.
      const uv = ux * vx + uy * vy + uz * vz;
      const determinant = uu * vv - uv * uv;
      if (determinant !== 0)
        s = clampParameter((uv * vr - vv * ur) / determinant);
      t = (uv * s + vr) / vv;
      if (t < 0 || t > 1) {
        t = clampParameter(t);
        s = clampParameter((uv * t - ur) / uu);
      }
    }
    const px = p.x + s * ux,
      py = p.y + s * uy,
      pz = p.z + s * uz;
    const qx = q.x + t * vx,
      qy = q.y + t * vy,
      qz = q.z + t * vz;
    closestHere?.set(px, py, pz);
    closestThere?.set(qx, qy, qz);
    const dx = px - qx,
      dy = py - qy,
      dz = pz - qz;
    return dx * dx + dy * dy + dz * dz;
  }

  /** Transforms both endpoints as homogeneous points. */
  applyMatrix4(matrix: Matrix4): this {
    project(this.start, matrix);
    if (this.end !== this.start) project(this.end, matrix);
    return this;
  }
}
