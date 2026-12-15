import { Matrix4 } from "./matrix4.js";
import { Quaternion, type EulerOrder } from "./quaternion.js";
import type { Vector3 } from "./vector3.js";

const axes = {
  XYZ: [0, 1, 2, 1],
  YZX: [1, 2, 0, 1],
  ZXY: [2, 0, 1, 1],
  XZY: [0, 2, 1, -1],
  ZYX: [2, 1, 0, -1],
  YXZ: [1, 0, 2, -1],
} as const;
const fields = ["x", "y", "z"] as const;
let rotationMatrix: Matrix4 | undefined;
let rotationQuaternion: Quaternion | undefined;

/** Three intrinsic Euler angles in radians. Changing order with reorder preserves orientation. */
export class Euler {
  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
    public order: EulerOrder = "XYZ",
  ) {}

  /** Sets all angles and optionally their intrinsic axis order. */
  set(x: number, y: number, z: number, order = this.order): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.order = order;
    return this;
  }

  /** Copies angles and axis order. */
  copy(other: Euler): this {
    return this.set(other.x, other.y, other.z, other.order);
  }
  /** Creates an independent copy using the same constructor. */
  clone(): this {
    const Rotation = this.constructor as new (
      ...args: ConstructorParameters<typeof Euler>
    ) => this;
    return new Rotation(this.x, this.y, this.z, this.order);
  }
  /** Compares angle values and order exactly. */
  equals(other: Euler): boolean {
    return (
      this.x === other.x &&
      this.y === other.y &&
      this.z === other.z &&
      this.order === other.order
    );
  }

  /** Reads the pure rotation in the upper-left three-by-three matrix. At gimbal lock the last axis is set to zero. */
  setFromRotationMatrix(matrix: Matrix4, order = this.order): this {
    const [i, j, k, sign] = axes[order];
    const e = matrix.elements;
    const sine = sign * e[4 * k + i];
    this[fields[j]] = Math.asin(Math.max(-1, Math.min(1, sine)));
    if (Math.abs(sine) < 0.9999999) {
      this[fields[i]] = Math.atan2(-sign * e[4 * k + j], e[4 * k + k]);
      this[fields[k]] = Math.atan2(-sign * e[4 * j + i], e[4 * i + i]);
    } else {
      this[fields[i]] = Math.atan2(sign * e[4 * j + k], e[4 * j + j]);
      this[fields[k]] = 0;
    }
    this.order = order;
    return this;
  }

  /** Extracts Euler angles from a normalized quaternion. */
  setFromQuaternion(q: Quaternion, order = this.order): this {
    rotationMatrix ??= new Matrix4();
    return this.setFromRotationMatrix(
      rotationMatrix.makeRotationFromQuaternion(q),
      order,
    );
  }

  /** Changes the axis order while preserving orientation. Whole revolutions are discarded. */
  reorder(order: EulerOrder): this {
    rotationQuaternion ??= new Quaternion();
    return this.setFromQuaternion(rotationQuaternion.setFromEuler(this), order);
  }

  /** Reads angle components from a vector. */
  setFromVector3(v: Vector3, order = this.order): this {
    return this.set(v.x, v.y, v.z, order);
  }
  /** Reads three angles and an optional axis order. */
  fromArray(input: readonly [number, number, number, EulerOrder?]): this {
    return this.set(input[0], input[1], input[2], input[3]);
  }
  /** Writes angles and order at the requested offset. */
  toArray(): [number, number, number, EulerOrder];
  toArray<T extends (number | EulerOrder)[]>(out: T, offset?: number): T;
  toArray(
    out: (number | EulerOrder)[] = [],
    offset = 0,
  ): (number | EulerOrder)[] {
    out[offset] = this.x;
    out[offset + 1] = this.y;
    out[offset + 2] = this.z;
    out[offset + 3] = this.order;
    return out;
  }
  /** Iterates the three angles followed by their intrinsic axis order. */
  *[Symbol.iterator](): IterableIterator<number | EulerOrder> {
    yield this.x;
    yield this.y;
    yield this.z;
    yield this.order;
  }
}
