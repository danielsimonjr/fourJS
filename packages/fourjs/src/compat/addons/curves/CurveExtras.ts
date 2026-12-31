import { Curve } from "../../curves.js";
import { Vector3 } from "../../math.js";

/** Parametric 3D granny knot curve. */
export class GrannyKnot extends Curve<Vector3> {
  override type = "GrannyKnot";
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const u = 2 * Math.PI * t;
    const x =
      -0.22 * Math.cos(u) -
      1.28 * Math.sin(u) -
      0.44 * Math.cos(3 * u) -
      0.78 * Math.sin(3 * u);
    const y =
      -0.1 * Math.cos(2 * u) -
      0.27 * Math.sin(2 * u) +
      0.38 * Math.cos(4 * u) +
      0.46 * Math.sin(4 * u);
    const z = 0.7 * Math.cos(3 * u) - 0.4 * Math.sin(3 * u);
    return optionalTarget.set(x, y, z).multiplyScalar(20);
  }
}

/** Planar parametric heart curve in the XY plane. */
export class HeartCurve extends Curve<Vector3> {
  override type = "HeartCurve";
  constructor(public scale = 5) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const u = t * 2 * Math.PI;
    const tx = 16 * Math.pow(Math.sin(u), 3);
    const ty =
      13 * Math.cos(u) -
      5 * Math.cos(2 * u) -
      2 * Math.cos(3 * u) -
      Math.cos(4 * u);
    return optionalTarget.set(tx, ty, 0).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Viviani's spherical figure-eight intersection curve. */
export class VivianiCurve extends Curve<Vector3> {
  override type = "VivianiCurve";
  constructor(public scale = 70) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const u = t * 4 * Math.PI;
    const a = this.scale / 2;
    const tx = a * (1 + Math.cos(u));
    const ty = a * Math.sin(u);
    const tz = 2 * a * Math.sin(u / 2);
    return optionalTarget.set(tx, ty, tz);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Classic trigonometric 3D knot curve. */
export class KnotCurve extends Curve<Vector3> {
  override type = "KnotCurve";
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const u = t * 2 * Math.PI;
    const tx =
      10 * (Math.cos(u) + Math.cos(3 * u)) + Math.cos(2 * u) + Math.cos(4 * u);
    const ty = 6 * Math.sin(u) + 10 * Math.sin(3 * u);
    const tz =
      4 * Math.sin(3 * u) * Math.sin((5 * u) / 2) +
      4 * Math.sin(4 * u) -
      2 * Math.sin(6 * u);
    return optionalTarget.set(tx, ty, tz).multiplyScalar(4.5);
  }
}

/** Two-turn cylindrical 3D helix. */
export class HelixCurve extends Curve<Vector3> {
  override type = "HelixCurve";
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const a = 30;
    const b = 150;
    const u = 2 * Math.PI * t * (b / 30);
    const tx = Math.cos(u) * a;
    const ty = (t - 0.5) * 20;
    const tz = Math.sin(u) * a;
    return optionalTarget.set(tx, ty, tz);
  }
}

/** Trigonometric trefoil knot curve. */
export class TrefoilKnot extends Curve<Vector3> {
  override type = "TrefoilKnot";
  constructor(public scale = 10) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const u = t * Math.PI * 2;
    const tx = (2 + Math.cos(3 * u)) * Math.cos(2 * u);
    const ty = (2 + Math.cos(3 * u)) * Math.sin(2 * u);
    const tz = Math.sin(3 * u);
    return optionalTarget.set(tx, ty, tz).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Parametric (3, 4) torus knot curve. */
export class TorusKnot extends Curve<Vector3> {
  override type = "TorusKnot";
  constructor(public scale = 10) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const p = 3;
    const q = 4;
    const u = t * Math.PI * 2;
    const tx = (2 + Math.cos(q * u)) * Math.cos(p * u);
    const ty = (2 + Math.cos(q * u)) * Math.sin(p * u);
    const tz = Math.sin(q * u);
    return optionalTarget.set(tx, ty, tz).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Parametric (2, 5) cinquefoil knot curve. */
export class CinquefoilKnot extends Curve<Vector3> {
  override type = "CinquefoilKnot";
  constructor(public scale = 10) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const p = 2;
    const q = 5;
    const u = t * Math.PI * 2;
    const tx = (2 + Math.cos(q * u)) * Math.cos(p * u);
    const ty = (2 + Math.cos(q * u)) * Math.sin(p * u);
    const tz = Math.sin(q * u);
    return optionalTarget.set(tx, ty, tz).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Polynomial trefoil knot curve over [-2, 2]. */
export class TrefoilPolynomialKnot extends Curve<Vector3> {
  override type = "TrefoilPolynomialKnot";
  constructor(public scale = 10) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const u = t * 4 - 2;
    const tx = Math.pow(u, 3) - 3 * u;
    const ty = Math.pow(u, 4) - 4 * u * u;
    const tz = (1 / 5) * Math.pow(u, 5) - 2 * u;
    return optionalTarget.set(tx, ty, tz).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Polynomial figure-eight knot curve over [-2, 2]. */
export class FigureEightPolynomialKnot extends Curve<Vector3> {
  override type = "FigureEightPolynomialKnot";
  constructor(public scale = 1) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const u = t * 4 - 2;
    const tx = (2 / 5) * u * (u * u - 7) * (u * u - 10);
    const ty = Math.pow(u, 4) - 13 * u * u;
    const tz = (1 / 10) * u * (u * u - 4) * (u * u - 9) * (u * u - 12);
    return optionalTarget.set(tx, ty, tz).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Decorated torus knot (variant 4a). */
export class DecoratedTorusKnot4a extends Curve<Vector3> {
  override type = "DecoratedTorusKnot4a";
  constructor(public scale = 40) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const fi = t * Math.PI * 2;
    const x =
      Math.cos(2 * fi) *
      (1 + 0.6 * (Math.cos(5 * fi) + 0.75 * Math.cos(10 * fi)));
    const y =
      Math.sin(2 * fi) *
      (1 + 0.6 * (Math.cos(5 * fi) + 0.75 * Math.cos(10 * fi)));
    const z = 0.35 * Math.sin(5 * fi);
    return optionalTarget.set(x, y, z).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Decorated torus knot (variant 4b). */
export class DecoratedTorusKnot4b extends Curve<Vector3> {
  override type = "DecoratedTorusKnot4b";
  constructor(public scale = 40) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const fi = t * Math.PI * 2;
    const x =
      Math.cos(2 * fi) * (1 + 0.45 * Math.cos(3 * fi) + 0.4 * Math.cos(9 * fi));
    const y =
      Math.sin(2 * fi) * (1 + 0.45 * Math.cos(3 * fi) + 0.4 * Math.cos(9 * fi));
    const z = 0.2 * Math.sin(9 * fi);
    return optionalTarget.set(x, y, z).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Decorated torus knot (variant 5a). */
export class DecoratedTorusKnot5a extends Curve<Vector3> {
  override type = "DecoratedTorusKnot5a";
  constructor(public scale = 40) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const fi = t * Math.PI * 2;
    const x =
      Math.cos(3 * fi) * (1 + 0.3 * Math.cos(5 * fi) + 0.5 * Math.cos(10 * fi));
    const y =
      Math.sin(3 * fi) * (1 + 0.3 * Math.cos(5 * fi) + 0.5 * Math.cos(10 * fi));
    const z = 0.2 * Math.sin(20 * fi);
    return optionalTarget.set(x, y, z).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}

/** Decorated torus knot (variant 5c). */
export class DecoratedTorusKnot5c extends Curve<Vector3> {
  override type = "DecoratedTorusKnot5c";
  constructor(public scale = 40) {
    super();
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const fi = t * Math.PI * 2;
    const x =
      Math.cos(4 * fi) *
      (1 + 0.5 * (Math.cos(5 * fi) + 0.4 * Math.cos(20 * fi)));
    const y =
      Math.sin(4 * fi) *
      (1 + 0.5 * (Math.cos(5 * fi) + 0.4 * Math.cos(20 * fi)));
    const z = 0.35 * Math.sin(15 * fi);
    return optionalTarget.set(x, y, z).multiplyScalar(this.scale);
  }
  override copy(source: this): this {
    super.copy(source);
    this.scale = source.scale;
    return this;
  }
}
