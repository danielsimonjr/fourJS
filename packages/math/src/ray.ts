import type { Matrix4 } from "./matrix4.js";
import { rayBoxParameter } from "./ray-box.js";
import { Vector3 } from "./vector3.js";

type BoxBounds = { min: Vector3; max: Vector3 };
type SphereBounds = { center: Vector3; radius: number };
type PlaneEquation = { normal: Vector3; constant: number };

/**
 * A forward half-line with parameterization origin + t * direction. Directions
 * may retain their magnitude across affine transforms. For a unit direction,
 * t measures world-space distance. A zero direction supports closest-point
 * queries at the origin and has no forward surface crossing.
 */
export class Ray {
  constructor(
    public origin = new Vector3(),
    public direction = new Vector3(0, 0, -1),
  ) {}

  /** Copies coordinates into the existing origin and direction. */
  set(origin: Vector3, direction: Vector3): this {
    const { x, y, z } = direction;
    this.origin.copy(origin);
    this.direction.set(x, y, z);
    return this;
  }

  /** Copies another ray. */
  copy(ray: Ray): this {
    return this.set(ray.origin, ray.direction);
  }

  /** Returns a ray with independent origin and direction vectors. */
  clone(): Ray {
    return new Ray(this.origin.clone(), this.direction.clone());
  }

  /** Compares both defining vectors component by component. */
  equals(ray: Ray): boolean {
    return (
      this.origin.equals(ray.origin) && this.direction.equals(ray.direction)
    );
  }

  /** Writes the point at parameter t, allowing negative extrapolation. */
  at(t: number, target: Vector3): Vector3 {
    const { origin, direction } = this;
    return target.set(
      origin.x + t * direction.x,
      origin.y + t * direction.y,
      origin.z + t * direction.z,
    );
  }

  /** Aims the ray at a point and gives it unit direction when possible. */
  lookAt(point: Vector3): this {
    this.direction.subVectors(point, this.origin).normalize();
    return this;
  }

  /** Moves the origin to the point at parameter t. */
  recast(t: number): this {
    this.at(t, this.origin);
    return this;
  }

  /** Transforms the origin and direction by an affine matrix, preserving t. */
  applyMatrix4(matrix: Matrix4): this {
    this.origin.applyMatrix4(matrix);
    this.direction.transformDirection(matrix);
    return this;
  }

  private closestParameter(point: Vector3): number {
    const { origin, direction } = this;
    const lengthSq = direction.lengthSq();
    return lengthSq === 0
      ? 0
      : Math.max(
          0,
          ((point.x - origin.x) * direction.x +
            (point.y - origin.y) * direction.y +
            (point.z - origin.z) * direction.z) /
            lengthSq,
        );
  }

  /** Writes the closest point on the forward half-line. */
  closestPointToPoint(point: Vector3, target: Vector3): Vector3 {
    return this.at(this.closestParameter(point), target);
  }

  /** Returns the squared Euclidean distance to a point. */
  distanceSqToPoint(point: Vector3): number {
    const t = this.closestParameter(point);
    const { origin, direction } = this;
    const dx = origin.x - point.x + t * direction.x,
      dy = origin.y - point.y + t * direction.y,
      dz = origin.z - point.z + t * direction.z;
    return dx * dx + dy * dy + dz * dz;
  }

  /** Returns Euclidean distance to a point. */
  distanceToPoint(point: Vector3): number {
    return Math.sqrt(this.distanceSqToPoint(point));
  }

  /** Returns squared distance to a finite segment and optionally writes both closest points. */
  distanceSqToSegment(
    start: Vector3,
    end: Vector3,
    pointOnRay?: Vector3,
    pointOnSegment?: Vector3,
  ): number {
    const { origin, direction } = this;
    const sx = end.x - start.x,
      sy = end.y - start.y,
      sz = end.z - start.z;
    const ox = origin.x - start.x,
      oy = origin.y - start.y,
      oz = origin.z - start.z;
    const raySq = direction.lengthSq(),
      segSq = sx * sx + sy * sy + sz * sz;
    const alongRay = direction.x * ox + direction.y * oy + direction.z * oz;
    const alongSeg = sx * ox + sy * oy + sz * oz;
    const dot = direction.x * sx + direction.y * sy + direction.z * sz;
    const cx = direction.y * sz - direction.z * sy,
      cy = direction.z * sx - direction.x * sz,
      cz = direction.x * sy - direction.y * sx;
    const determinant = cx * cx + cy * cy + cz * cz;
    // Start at the line-line solution or the ray origin for parallel lines.
    // A segment endpoint changes the ray projection, so recompute it after clamping.
    let t =
      determinant > 0
        ? Math.max(0, (dot * alongSeg - segSq * alongRay) / determinant)
        : 0;
    const u =
      segSq > 0 ? Math.max(0, Math.min(1, (alongSeg + dot * t) / segSq)) : 0;
    t = raySq > 0 ? Math.max(0, (dot * u - alongRay) / raySq) : 0;
    const px = origin.x + t * direction.x,
      py = origin.y + t * direction.y,
      pz = origin.z + t * direction.z;
    const qx = start.x + u * sx,
      qy = start.y + u * sy,
      qz = start.z + u * sz;
    pointOnRay?.set(px, py, pz);
    pointOnSegment?.set(qx, qy, qz);
    return (px - qx) ** 2 + (py - qy) ** 2 + (pz - qz) ** 2;
  }

  /** Writes the first forward box surface crossing, including exits from inside. */
  intersectBox(box: BoxBounds, target: Vector3): Vector3 | null {
    const t = rayBoxParameter(
      this.origin,
      this.direction,
      box.min,
      box.max,
      true,
    );
    return t < 0 ? null : this.at(t, target);
  }

  /** Tests contact with the closed box volume. */
  intersectsBox(box: BoxBounds): boolean {
    return rayBoxParameter(this.origin, this.direction, box.min, box.max) >= 0;
  }

  /** Writes the nearest forward crossing of the sphere surface. */
  intersectSphere(sphere: SphereBounds, target: Vector3): Vector3 | null {
    const { origin, direction } = this;
    const speed = Math.hypot(direction.x, direction.y, direction.z);
    if (speed === 0 || sphere.radius < 0) return null;
    const x = sphere.center.x - origin.x,
      y = sphere.center.y - origin.y,
      z = sphere.center.z - origin.z;
    const dx = direction.x / speed,
      dy = direction.y / speed,
      dz = direction.z / speed;
    const projection = x * dx + y * dy + z * dz;
    const perpendicularSq =
      (y * dz - z * dy) ** 2 + (z * dx - x * dz) ** 2 + (x * dy - y * dx) ** 2;
    const halfChord = Math.sqrt(
      sphere.radius * sphere.radius - perpendicularSq,
    );
    const near = projection - halfChord,
      far = projection + halfChord;
    return far >= 0 ? this.at((near >= 0 ? near : far) / speed, target) : null;
  }

  /** Tests contact with the closed sphere volume. A negative radius is empty. */
  intersectsSphere(sphere: SphereBounds): boolean {
    return (
      sphere.radius >= 0 &&
      this.distanceSqToPoint(sphere.center) <= sphere.radius * sphere.radius
    );
  }

  /** Returns the forward plane parameter, zero for a coplanar origin, or null. */
  distanceToPlane(plane: PlaneEquation): number | null {
    const offset = plane.normal.dot(this.origin) + plane.constant;
    if (offset === 0) return 0;
    const denominator = plane.normal.dot(this.direction);
    if (denominator === 0) return null;
    const t = -offset / denominator;
    return t >= 0 ? t : null;
  }

  /** Writes the nearest point on the ray and plane, including a coplanar origin. */
  intersectPlane(plane: PlaneEquation, target: Vector3): Vector3 | null {
    const t = this.distanceToPlane(plane);
    return t === null ? null : this.at(t, target);
  }

  /** Tests whether the forward half-line meets a plane. */
  intersectsPlane(plane: PlaneEquation): boolean {
    return this.distanceToPlane(plane) !== null;
  }

  /** Writes a watertight triangle hit, optionally culling back faces. */
  intersectTriangle(
    a: Vector3,
    b: Vector3,
    c: Vector3,
    backfaceCulling: boolean,
    target: Vector3,
  ): Vector3 | null {
    const { origin, direction } = this;
    // Project parallel to the dominant ray axis (Woop, Benthin & Wald, 2013).
    // Adjacent triangles evaluate their shared edge from the same two vertices.
    const dx = Math.abs(direction.x),
      dy = Math.abs(direction.y),
      dz = Math.abs(direction.z);
    const depth = dx >= dy && dx >= dz ? "x" : dy >= dz ? "y" : "z";
    const along = direction[depth];
    if (along === 0) return null;
    const next = depth === "x" ? "y" : depth === "y" ? "z" : "x";
    const last = depth === "x" ? "z" : depth === "y" ? "x" : "y";
    const x = along > 0 ? next : last,
      y = along > 0 ? last : next;
    const sx = direction[x] / along,
      sy = direction[y] / along;
    const az = a[depth] - origin[depth],
      bz = b[depth] - origin[depth],
      cz = c[depth] - origin[depth];
    const ax = a[x] - origin[x] - sx * az,
      ay = a[y] - origin[y] - sy * az;
    const bx = b[x] - origin[x] - sx * bz,
      by = b[y] - origin[y] - sy * bz;
    const cx = c[x] - origin[x] - sx * cz,
      cy = c[y] - origin[y] - sy * cz;
    const u = cx * by - cy * bx,
      v = ax * cy - ay * cx,
      w = bx * ay - by * ax;
    if (
      (u < 0 || v < 0 || w < 0) &&
      (backfaceCulling || u > 0 || v > 0 || w > 0)
    )
      return null;
    const det = u + v + w;
    if (det === 0) return null;
    const t = (u * az + v * bz + w * cz) / along / det;
    return t >= 0 ? this.at(t, target) : null;
  }
}
