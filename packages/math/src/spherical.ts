import { noteConstruction } from "./alloc-counter.js";
import type { Vector3 } from "./vector3.js";

const POLE_MARGIN = 1e-6;

/** Spherical coordinates with polar angle from +Y and azimuth from +Z toward +X. */
export class Spherical {
  /** Distance from the origin. */
  radius: number;
  /** Polar angle in radians. */
  phi: number;
  /** Azimuth in radians. */
  theta: number;
  /** Called once after a mutator updates the coordinate. */
  onChanged?: () => void;

  constructor(radius = 1, phi = 0, theta = 0) {
    this.radius = radius;
    this.phi = phi;
    this.theta = theta;
    noteConstruction();
  }

  /** Assigns the radius, polar angle and azimuth. */
  set(radius: number, phi: number, theta: number): this {
    this.radius = radius;
    this.phi = phi;
    this.theta = theta;
    this.onChanged?.();
    return this;
  }

  /** Copies the coordinate values. */
  copy(other: Spherical): this {
    return this.set(other.radius, other.phi, other.theta);
  }

  /** Allocates an independent coordinate of the same type. */
  clone(): this {
    const Coordinate = this.constructor as new () => this;
    return new Coordinate().copy(this);
  }

  /** Clamps the polar angle to at least one microradian from either pole. */
  makeSafe(): this {
    this.phi = Math.max(POLE_MARGIN, Math.min(Math.PI - POLE_MARGIN, this.phi));
    this.onChanged?.();
    return this;
  }

  /** Converts a Cartesian position into spherical coordinates. */
  setFromVector3(position: Vector3): this {
    return this.setFromCartesianCoords(position.x, position.y, position.z);
  }

  /** Converts Cartesian components, assigning zero angles at the origin. */
  setFromCartesianCoords(x: number, y: number, z: number): this {
    const radius = Math.sqrt(x * x + y * y + z * z);
    if (radius === 0) return this.set(0, 0, 0);
    const phi = Math.acos(Math.max(-1, Math.min(1, y / radius)));
    return this.set(radius, phi, Math.atan2(x, z));
  }
}
