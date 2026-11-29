import { noteConstruction } from "./alloc-counter.js";
import type { Vector3 } from "./vector3.js";

/** Cylindrical coordinates about the Y axis with azimuth from +Z toward +X. */
export class Cylindrical {
  /** Distance to the Y axis. */
  radius: number;
  /** Azimuth in radians. */
  theta: number;
  /** Height above the XZ plane. */
  y: number;
  /** Called once after a mutator updates the coordinate. */
  onChanged?: () => void;

  constructor(radius = 1, theta = 0, y = 0) {
    this.radius = radius;
    this.theta = theta;
    this.y = y;
    noteConstruction();
  }

  /** Assigns the radius, azimuth and height. */
  set(radius: number, theta: number, y: number): this {
    this.radius = radius;
    this.theta = theta;
    this.y = y;
    this.onChanged?.();
    return this;
  }

  /** Copies the coordinate values. */
  copy(other: Cylindrical): this {
    return this.set(other.radius, other.theta, other.y);
  }

  /** Allocates an independent coordinate of the same type. */
  clone(): this {
    const Coordinate = this.constructor as new () => this;
    return new Coordinate().copy(this);
  }

  /** Converts a Cartesian position into cylindrical coordinates. */
  setFromVector3(position: Vector3): this {
    return this.setFromCartesianCoords(position.x, position.y, position.z);
  }

  /** Converts Cartesian components, retaining the Y component as height. */
  setFromCartesianCoords(x: number, y: number, z: number): this {
    return this.set(Math.sqrt(x * x + z * z), Math.atan2(x, z), y);
  }
}
