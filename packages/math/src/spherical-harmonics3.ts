import { Vector3 } from "./vector3.js";

/** Three bands of real spherical harmonics storing linear RGB radiance, ordered by increasing degree and order. */
export class SphericalHarmonics3 {
  /** Nine mutable RGB coefficients, from L00 to L22. */
  readonly coefficients: readonly Vector3[] = Array.from(
    { length: 9 },
    () => new Vector3(),
  );
  readonly #basis = new Float64Array(9);

  /** Evaluates the nine real basis functions for a unit direction. */
  static getBasisAt(
    { x, y, z }: Vector3,
    out: number[] | Float32Array | Float64Array,
  ): void {
    out[0] = 0.282095;
    out[1] = 0.488603 * y;
    out[2] = 0.488603 * z;
    out[3] = 0.488603 * x;
    out[4] = 1.092548 * x * y;
    out[5] = 1.092548 * y * z;
    out[6] = 0.315392 * (3 * z * z - 1);
    out[7] = 1.092548 * x * z;
    out[8] = 0.546274 * (x * x - y * y);
  }

  /** Evaluates incident radiance along a unit direction. */
  getAt(direction: Vector3, out: Vector3): Vector3 {
    SphericalHarmonics3.getBasisAt(direction, this.#basis);
    return this.#evaluate(out);
  }
  /** Evaluates incident diffuse irradiance over the hemisphere of a unit normal. */
  getIrradianceAt(normal: Vector3, out: Vector3): Vector3 {
    SphericalHarmonics3.getBasisAt(normal, this.#basis);
    this.#basis[0] *= Math.PI;
    for (let i = 1; i < 9; i++)
      this.#basis[i] *= i < 4 ? (2 * Math.PI) / 3 : Math.PI / 4;
    return this.#evaluate(out);
  }
  /** Accumulates independently so the destination may alias a coefficient. */
  #evaluate(out: Vector3): Vector3 {
    let r = 0,
      g = 0,
      b = 0;
    for (let i = 0; i < 9; i++) {
      const { x, y, z } = this.coefficients[i];
      const weight = this.#basis[i];
      r += x * weight;
      g += y * weight;
      b += z * weight;
    }
    return out.set(r, g, b);
  }
  /** Copies nine coefficient vectors without retaining references. */
  set(coefficients: readonly Vector3[]): this {
    if (coefficients.length !== 9)
      throw new RangeError("Three SH bands require nine coefficients.");
    this.coefficients.forEach((v, i) => v.copy(coefficients[i]));
    return this;
  }
  /** Resets all radiance to zero. */
  zero(): this {
    for (const v of this.coefficients) v.set(0, 0, 0);
    return this;
  }
  /** Adds another radiance field with unit weight. */
  add(other: SphericalHarmonics3): this {
    return this.addScaledSH(other, 1);
  }
  /** Adds a weighted radiance field, including signed weights. */
  addScaledSH(other: SphericalHarmonics3, weight: number): this {
    this.coefficients.forEach((v, i) =>
      v.addScaledVector(other.coefficients[i], weight),
    );
    return this;
  }
  /** Scales all radiance coefficients. */
  scale(factor: number): this {
    for (const v of this.coefficients) v.scale(factor);
    return this;
  }
  /** Blends coefficients in linear light. */
  lerp(other: SphericalHarmonics3, t: number): this {
    this.coefficients.forEach((v, i) => v.lerp(other.coefficients[i], t));
    return this;
  }
  /** Copies the other field into this one. */
  copy(other: SphericalHarmonics3): this {
    return this.set(other.coefficients);
  }
  /** Creates an independent coefficient field. */
  clone(): SphericalHarmonics3 {
    return new SphericalHarmonics3().copy(this);
  }
  /** Tests exact coefficient equality. */
  equals(other: SphericalHarmonics3): boolean {
    return this.coefficients.every((v, i) => v.equals(other.coefficients[i]));
  }
  /** Reads 27 consecutive RGB components. */
  fromArray(values: ArrayLike<number>, offset = 0): this {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      values.length - offset < 27
    )
      throw new RangeError("Expected 27 SH components.");
    this.coefficients.forEach((v, i) => v.fromArray(values, offset + 3 * i));
    return this;
  }
  /** Writes 27 consecutive RGB components into caller-owned storage. */
  toArray<T extends number[] | Float32Array | Float64Array>(
    out: T,
    offset = 0,
  ): T {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      (!Array.isArray(out) && out.length - offset < 27)
    )
      throw new RangeError("Expected space for 27 SH components.");
    this.coefficients.forEach((v, i) => {
      const n = offset + 3 * i;
      out[n] = v.x;
      out[n + 1] = v.y;
      out[n + 2] = v.z;
    });
    return out;
  }
}
