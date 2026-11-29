import type { Box3 } from "./box3.js";
import { Matrix3 } from "./matrix3.js";
import type { Matrix4 } from "./matrix4.js";
import { rayBoxParameter } from "./ray-box.js";
import type { Ray } from "./ray.js";
import { Vector3 } from "./vector3.js";

const offset = new Vector3(),
  local = new Vector3(),
  direction = new Vector3(),
  lower = new Vector3();
const columns = [new Vector3(), new Vector3(), new Vector3()];
const xAxis = new Vector3(),
  yAxis = new Vector3(),
  zAxis = new Vector3();

function localCoordinates(v: Vector3, m: Matrix3, out: Vector3): Vector3 {
  const e = m.elements;
  return out.set(
    v.x * e[0] + v.y * e[1] + v.z * e[2],
    v.x * e[3] + v.y * e[4] + v.z * e[5],
    v.x * e[6] + v.y * e[7] + v.z * e[8],
  );
}

function projectedRadius(box: OBB, x: number, y: number, z: number): number {
  const e = box.rotation.elements,
    h = box.halfSize;
  return (
    h.x * Math.abs(x * e[0] + y * e[1] + z * e[2]) +
    h.y * Math.abs(x * e[3] + y * e[4] + z * e[5]) +
    h.z * Math.abs(x * e[6] + y * e[7] + z * e[8])
  );
}

/** Oriented box with local half-extents and an orthonormal column basis. Negative extents denote an empty box. */
export class OBB {
  constructor(
    public center = new Vector3(),
    public halfSize = new Vector3(),
    public rotation = new Matrix3(),
  ) {}

  /** Copies center, half-extents and orientation into the current storage. */
  set(center: Vector3, halfSize: Vector3, rotation: Matrix3): this {
    const { x, y, z } = halfSize;
    this.center.copy(center);
    this.halfSize.set(x, y, z);
    this.rotation.copy(rotation);
    return this;
  }

  /** Copies another oriented box. */
  copy(box: OBB): this {
    return this.set(box.center, box.halfSize, box.rotation);
  }

  /** Creates independent center, half-size and rotation storage. */
  clone(): OBB {
    return new OBB(
      this.center.clone(),
      this.halfSize.clone(),
      this.rotation.clone(),
    );
  }

  /** Tests exact equality of all defining components. */
  equals(box: OBB): boolean {
    return (
      this.center.equals(box.center) &&
      this.halfSize.equals(box.halfSize) &&
      this.rotation.equals(box.rotation)
    );
  }

  /** Returns whether the box has a negative half-extent. */
  isEmpty(): boolean {
    return this.halfSize.x < 0 || this.halfSize.y < 0 || this.halfSize.z < 0;
  }

  /** Writes the three full edge lengths. */
  getSize(out: Vector3): Vector3 {
    return this.isEmpty() ? out.set(0, 0, 0) : out.copy(this.halfSize).scale(2);
  }

  /** Initializes an axis-aligned oriented box. */
  fromBox3(box: Box3): this {
    box.getCenter(this.center);
    if (box.isEmpty()) this.halfSize.set(-1, -1, -1);
    else box.getSize(this.halfSize).scale(0.5);
    this.rotation.identity();
    return this;
  }

  /** Writes the tight axis-aligned envelope, suitable for the picker's broad phase. */
  getBoundingBox(out: Box3): Box3 {
    if (this.isEmpty()) return out.makeEmpty();
    const x = projectedRadius(this, 1, 0, 0),
      y = projectedRadius(this, 0, 1, 0),
      z = projectedRadius(this, 0, 0, 1);
    const { center } = this;
    out.min.set(center.x - x, center.y - y, center.z - z);
    out.max.set(center.x + x, center.y + y, center.z + z);
    return out;
  }

  /** Tests inclusion in the closed box. */
  containsPoint(point: Vector3): boolean {
    localCoordinates(
      offset.subVectors(point, this.center),
      this.rotation,
      local,
    );
    return (
      Math.abs(local.x) <= this.halfSize.x &&
      Math.abs(local.y) <= this.halfSize.y &&
      Math.abs(local.z) <= this.halfSize.z
    );
  }

  /** Writes the closest point on a nonempty box. Empty boxes have no closest point. */
  clampPoint(point: Vector3, target: Vector3): Vector3 {
    if (this.isEmpty()) return target.set(NaN, NaN, NaN);
    localCoordinates(
      offset.subVectors(point, this.center),
      this.rotation,
      local,
    );
    local
      .clamp(lower.copy(this.halfSize).scale(-1), this.halfSize)
      .applyMatrix3(this.rotation);
    return target.addVectors(this.center, local);
  }

  /** Tests a sphere against the nearest point on the box. */
  intersectsSphere(sphere: { center: Vector3; radius: number }): boolean {
    return (
      sphere.radius >= 0 &&
      this.clampPoint(sphere.center, offset).distanceToSq(sphere.center) <=
        sphere.radius ** 2
    );
  }

  /** Tests plane contact using the native n·p + constant = 0 convention. */
  intersectsPlane(plane: { normal: Vector3; constant: number }): boolean {
    const n = plane.normal;
    return (
      !this.isEmpty() &&
      Math.abs(n.dot(this.center) + plane.constant) <=
        projectedRadius(this, n.x, n.y, n.z)
    );
  }

  /** Tests overlap with another box along the fifteen separating axes. Touching boxes overlap. */
  intersectsOBB(box: OBB, epsilon = Number.EPSILON): boolean {
    if (this.isEmpty() || box.isEmpty()) return false;
    const a = this.rotation.elements,
      b = box.rotation.elements;
    const dx = box.center.x - this.center.x,
      dy = box.center.y - this.center.y,
      dz = box.center.z - this.center.z;
    const separated = (x: number, y: number, z: number) => {
      const distance = Math.abs(dx * x + dy * y + dz * z);
      const reach =
        projectedRadius(this, x, y, z) + projectedRadius(box, x, y, z);
      return distance > reach + epsilon * Math.max(distance, reach);
    };
    for (let i = 0; i < 9; i += 3) {
      if (
        separated(a[i], a[i + 1], a[i + 2]) ||
        separated(b[i], b[i + 1], b[i + 2])
      )
        return false;
      for (let j = 0; j < 9; j += 3) {
        if (
          separated(
            a[i + 1] * b[j + 2] - a[i + 2] * b[j + 1],
            a[i + 2] * b[j] - a[i] * b[j + 2],
            a[i] * b[j + 1] - a[i + 1] * b[j],
          )
        )
          return false;
      }
    }
    return true;
  }

  /** Tests an axis-aligned box against this oriented box. */
  intersectsBox3(box: Box3): boolean {
    return this.intersectsOBB((aligned ??= new OBB()).fromBox3(box));
  }

  /** Returns the forward ray parameter or -1. By default, an occupied origin hits at zero. */
  rayParameter(
    origin: Vector3,
    rayDirection: Vector3,
    surface = false,
  ): number {
    localCoordinates(
      offset.subVectors(origin, this.center),
      this.rotation,
      local,
    );
    localCoordinates(rayDirection, this.rotation, direction);
    return rayBoxParameter(
      local,
      direction,
      lower.copy(this.halfSize).scale(-1),
      this.halfSize,
      surface,
    );
  }

  /** Writes the first surface hit, including the exit from an occupied origin. */
  intersectRay(ray: Ray, target: Vector3): Vector3 | null {
    const t = this.rayParameter(ray.origin, ray.direction, true);
    return t < 0 ? null : ray.at(t, target);
  }

  /** Tests a ray against the closed volume. */
  intersectsRay(ray: Ray): boolean {
    return this.rayParameter(ray.origin, ray.direction) >= 0;
  }

  /**
   * Transforms the center and refits the eight transformed corners in an
   * orthonormal frame. Rotation, translation and aligned scale are exact.
   * Shear and nonuniform scale of a rotated box produce an enclosing OBB.
   */
  applyMatrix4(matrix: Matrix4): this {
    this.center.applyMatrix4(matrix);
    if (this.isEmpty()) return this;
    for (let i = 0; i < 3; i++)
      columns[i]
        .setFromMatrix3Column(this.rotation, i)
        .transformDirection(matrix);
    // Normalize before cross products and Gram–Schmidt so tiny or large
    // affine scales cannot underflow or overflow the frame computation.
    unit(columns[0], xAxis);
    unit(columns[1], local);
    unit(columns[2], direction);
    if (xAxis.lengthSq() === 0) {
      xAxis.crossVectors(local, direction);
      if (xAxis.lengthSq() <= Number.EPSILON ** 2) {
        perpendicular(local.lengthSq() > 0 ? local : direction, xAxis);
      }
      xAxis.normalize();
    }
    yAxis.copy(local).addScaledVector(xAxis, -xAxis.dot(local));
    if (yAxis.lengthSq() <= Number.EPSILON ** 2) {
      yAxis.crossVectors(direction, xAxis);
      if (yAxis.lengthSq() <= Number.EPSILON ** 2) perpendicular(xAxis, yAxis);
    }
    yAxis.normalize();
    zAxis.crossVectors(xAxis, yAxis).normalize();
    yAxis.crossVectors(zAxis, xAxis);
    const { x, y, z } = this.halfSize;
    const radius = (a: Vector3) =>
      x * Math.abs(a.dot(columns[0])) +
      y * Math.abs(a.dot(columns[1])) +
      z * Math.abs(a.dot(columns[2]));
    this.halfSize.set(radius(xAxis), radius(yAxis), radius(zAxis));
    this.rotation.set(
      xAxis.x,
      yAxis.x,
      zAxis.x,
      xAxis.y,
      yAxis.y,
      zAxis.y,
      xAxis.z,
      yAxis.z,
      zAxis.z,
    );
    return this;
  }
}

function unit(v: Vector3, out: Vector3): void {
  const max = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));
  if (max === 0) out.set(0, 0, 0);
  else out.set(v.x / max, v.y / max, v.z / max).normalize();
}

function perpendicular(v: Vector3, target: Vector3): void {
  if (v.lengthSq() === 0) target.set(1, 0, 0);
  else if (Math.abs(v.x) <= Math.abs(v.y) && Math.abs(v.x) <= Math.abs(v.z))
    target.set(0, v.z, -v.y);
  else if (Math.abs(v.y) <= Math.abs(v.z)) target.set(-v.z, 0, v.x);
  else target.set(v.y, -v.x, 0);
}

let aligned: OBB | undefined;
