import { UnlitMaterial } from "@fourjs/materials";
import {
  packRgbHex,
  parseColorRGB,
  srgbToLinearRGB,
  unpackRgbHex,
  type ColorRGB,
} from "@fourjs/math";

/** Numeric face selections accepted by the compatibility material. */
export const FrontSide = 0;
export const BackSide = 1;
export const DoubleSide = 2;
const sides = ["front", "back", "double"] as const;

/** A live color, packed sRGB hex value, or supported CSS spelling. */
export type ColorRepresentation = Color | number | string;

/** Linear RGB components with sRGB hex and CSS input. */
export class Color {
  readonly isColor = true;
  readonly #rgb: ColorRGB = [1, 1, 1];

  constructor(value?: ColorRepresentation);
  constructor(r: number, g: number, b: number);
  constructor(r?: ColorRepresentation, g?: number, b?: number) {
    if (typeof r === "number" && g !== undefined && b !== undefined)
      this.setRGB(r, g, b);
    else if (r !== undefined) this.set(r);
  }

  get native(): Readonly<ColorRGB> {
    return this.#rgb;
  }
  get r(): number {
    return this.#rgb[0];
  }
  set r(r: number) {
    this.setRGB(r, this.g, this.b);
  }
  get g(): number {
    return this.#rgb[1];
  }
  set g(g: number) {
    this.setRGB(this.r, g, this.b);
  }
  get b(): number {
    return this.#rgb[2];
  }
  set b(b: number) {
    this.setRGB(this.r, this.g, b);
  }

  set(value: ColorRepresentation): this {
    if (typeof value === "number") return this.setHex(value);
    if (typeof value === "string") {
      const rgb = parseColorRGB(value);
      return this.setRGB(...srgbToLinearRGB(rgb, rgb));
    }
    return this.copy(value);
  }

  setRGB(r: number, g: number, b: number): this {
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b))
      throw new RangeError("Expected finite color components.");
    this.#rgb[0] = r;
    this.#rgb[1] = g;
    this.#rgb[2] = b;
    return this;
  }

  setHex(value: number): this {
    if (!Number.isFinite(value))
      throw new RangeError("Expected a finite packed color.");
    return this.setRGB(...unpackRgbHex(value));
  }
  getHex(): number {
    return packRgbHex(this.#rgb);
  }
  getHexString(): string {
    return this.getHex().toString(16).padStart(6, "0");
  }
  copy(source: Color): this {
    return this.setRGB(source.r, source.g, source.b);
  }
  clone(): Color {
    return new Color(this);
  }
  equals(other: Color): boolean {
    return this.r === other.r && this.g === other.g && this.b === other.b;
  }
  toArray(target: number[] = [], offset = 0): number[] {
    target[offset] = this.r;
    target[offset + 1] = this.g;
    target[offset + 2] = this.b;
    return target;
  }
  toJSON(): number {
    return this.getHex();
  }
}

// A mesh can retain the native material for its entire lifetime. Forward even
// channel assignments immediately so cached uniforms cannot lag behind edits.
class MaterialColor extends Color {
  constructor(private readonly material: UnlitMaterial) {
    super();
  }
  override setRGB(r: number, g: number, b: number): this {
    this.material.setColor(r, g, b);
    return super.setRGB(r, g, b);
  }
}

/** Constructor and update options for the native unlit material adapter. */
export interface MeshBasicMaterialParameters {
  color?: ColorRepresentation;
  opacity?: number;
  transparent?: boolean;
  depthTest?: boolean;
  depthWrite?: boolean;
  colorWrite?: boolean;
  side?: typeof FrontSide | typeof BackSide | typeof DoubleSide;
  vertexColors?: boolean;
  visible?: boolean;
  wireframe?: boolean;
  name?: string;
}

/** Compatibility view over a single native unlit material. */
export class MeshBasicMaterial {
  readonly isMaterial = true;
  readonly isMeshBasicMaterial = true;
  readonly type = "MeshBasicMaterial";
  readonly #material = new UnlitMaterial({ blendMode: "source-over" });
  readonly #color = new MaterialColor(this.#material);
  /** The compatibility mesh supplies wireframe geometry for this mode. */
  wireframe = false;
  name = "";
  constructor(options: MeshBasicMaterialParameters = {}) {
    try {
      this.setValues(options);
    } catch (error) {
      this.#material.dispose();
      throw error;
    }
  }
  get native(): UnlitMaterial {
    return this.#material;
  }
  get color(): Color {
    return this.#color;
  }
  set color(color: Color) {
    this.#color.copy(color);
  }
  get opacity(): number {
    return this.#material.opacity;
  }
  set opacity(value: number) {
    this.#material.opacity = value;
  }
  get transparent(): boolean {
    return this.#material.transparent;
  }
  set transparent(value: boolean) {
    this.#material.transparent = value;
  }
  get depthTest(): boolean {
    return this.#material.depthTest;
  }
  set depthTest(value: boolean) {
    this.#material.depthTest = value;
  }
  get depthWrite(): boolean {
    return this.#material.depthWrite;
  }
  set depthWrite(value: boolean) {
    this.#material.depthWrite = value;
  }
  get colorWrite(): boolean {
    return this.#material.colorWrite;
  }
  set colorWrite(value: boolean) {
    this.#material.colorWrite = value;
  }
  get visible(): boolean {
    return this.#material.visible;
  }
  set visible(value: boolean) {
    this.#material.visible = value;
  }
  get vertexColors(): boolean {
    return this.#material.vertexColors;
  }
  set vertexColors(value: boolean) {
    this.#material.vertexColors = value;
  }
  get side(): 0 | 1 | 2 {
    return this.#material.side === "front"
      ? 0
      : this.#material.side === "back"
        ? 1
        : 2;
  }
  set side(value: 0 | 1 | 2) {
    if (!Number.isInteger(value) || !sides[value])
      throw new RangeError("Invalid material side.");
    this.#material.side = sides[value];
  }
  setValues(options: MeshBasicMaterialParameters): void {
    if (options.color !== undefined) this.#color.set(options.color);
    if (options.opacity !== undefined) this.opacity = options.opacity;
    if (options.side !== undefined) this.side = options.side;
    if (options.name !== undefined) this.name = options.name;
    for (const field of [
      "transparent",
      "depthTest",
      "depthWrite",
      "colorWrite",
      "vertexColors",
      "visible",
      "wireframe",
    ] as const) {
      if (options[field] !== undefined) this[field] = options[field];
    }
  }
  copy(source: MeshBasicMaterial): this {
    this.setValues(source);
    return this;
  }
  clone(): MeshBasicMaterial {
    return new MeshBasicMaterial(this);
  }
  dispose(): void {
    this.#material.dispose();
  }
}
