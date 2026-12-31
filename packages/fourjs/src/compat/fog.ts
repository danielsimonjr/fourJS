import type { ColorRGB } from "@fourjs/math";
import { Fog as LinearFog, FogExp2 as ExponentialFog } from "@fourjs/render";
import { Color, type ColorRepresentation } from "./basic.js";
/** Keeps the native linear channels synchronized with color edits. */
export class LinkedColor extends Color {
  constructor(
    value: ColorRepresentation,
    private readonly write: (rgb: Readonly<ColorRGB>) => void,
  ) {
    super();
    this.set(value);
  }
  override setRGB(r: number, g: number, b: number, space?: string): this {
    super.setRGB(r, g, b, space);
    this.write(this.native);
    return this;
  }
}
/** Bind an editable color to its native storage. */
export function linked(value: ColorRepresentation, target: ColorRGB) {
  return new LinkedColor(value, (rgb) => {
    [target[0], target[1], target[2]] = rgb;
  });
}

abstract class Haze<T extends LinearFog | ExponentialFog> {
  readonly color: Color;
  constructor(
    readonly native: T,
    color: ColorRepresentation,
  ) {
    this.color = linked(color, native.color);
  }
  get name() {
    return this.native.name;
  }
  set name(value: string) {
    this.native.name = value;
  }
  toJSON() {
    return this.native.toJSON();
  }
}

/** Linear distance fog between near and far distances. */
export class Fog extends Haze<LinearFog> {
  readonly isFog = true;
  constructor(color: ColorRepresentation = 0xffffff, near = 1, far = 1000) {
    super(new LinearFog(undefined, near, far), color);
  }
  get near() {
    return this.native.near;
  }
  set near(value: number) {
    this.native.near = value;
  }
  get far() {
    return this.native.far;
  }
  set far(value: number) {
    this.native.far = value;
  }
  clone() {
    return new Fog(this.color, this.near, this.far);
  }
}
/** Exponential squared distance fog controlled by density. */
export class FogExp2 extends Haze<ExponentialFog> {
  readonly isFogExp2 = true;
  constructor(color: ColorRepresentation = 0xffffff, density = 0.00025) {
    super(new ExponentialFog(undefined, density), color);
  }
  get density() {
    return this.native.density;
  }
  set density(value: number) {
    this.native.density = value;
  }
  clone() {
    return new FogExp2(this.color, this.density);
  }
}
