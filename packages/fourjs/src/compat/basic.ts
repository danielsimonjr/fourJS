import { resourceTables, libraries } from "./json-resources.js";
import {
  isRenderTargetTexture,
  type RenderTargetTexture,
} from "@fourjs/render";
import { UVMapping, type Texture } from "./texture.js";
import { authoredColors } from "./color-management.js";
import { Material, type MaterialParameters } from "./material.js";
export { FrontSide, BackSide, DoubleSide } from "./material.js";
import {
  UnlitMaterial,
  type StandardMaterial,
  type SpriteMaterial,
} from "@fourjs/materials";
import {
  ColorManagement as NativeColorManagement,
  packRgbHex,
  parseColorRGB,
  formatRgbStyle,
  unpackRgbHex,
  type ColorRGB,
} from "@fourjs/math";

/** A live color, packed sRGB hex value, or supported CSS spelling. */
export type ColorRepresentation = Color | number | string;

// Explicit channel transfers do not depend on automatic color management.
let transfer: NativeColorManagement;
function convertRGB(rgb: Readonly<ColorRGB>, from: string, to: string) {
  return (transfer ??= new NativeColorManagement()).convert<ColorRGB>(
    [...rgb],
    from,
    to,
  );
}

/** Working RGB components with optional encoded input and output. */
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

  set(value: ColorRepresentation): this;
  set(r: number, g: number, b: number): this;
  set(value: ColorRepresentation, g?: number, b?: number): this {
    if (typeof value === "number")
      return g !== undefined && b !== undefined
        ? this.setRGB(value, g, b)
        : this.setHex(value);
    if (typeof value === "string") return this.setStyle(value);
    return this.copy(value);
  }

  setRGB(r: number, g: number, b: number, space?: string): this {
    if (space && space !== authoredColors.workingColorSpace) {
      [r, g, b] = authoredColors.colorSpaceToWorking<ColorRGB>(
        [r, g, b],
        space,
      );
    }
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b))
      throw new RangeError("Expected finite color components.");
    this.#rgb[0] = r;
    this.#rgb[1] = g;
    this.#rgb[2] = b;
    return this;
  }

  /** Return a copy in the requested encoding, preserving the source color. */
  getRGB<T extends { r: number; g: number; b: number }>(
    target: T,
    space = authoredColors.workingColorSpace,
  ): T {
    const rgb = authoredColors.workingToColorSpace<ColorRGB>(
      [...this.#rgb],
      space,
    );
    if (target instanceof Color) target.setRGB(...rgb);
    else [target.r, target.g, target.b] = rgb;
    return target;
  }
  /** Parse a supported CSS spelling in the specified input encoding. */
  setStyle(value: string, space = "srgb"): this {
    return this.setRGB(...parseColorRGB(value), space);
  }
  /** Format an RGB color as CSS without changing the stored components. */
  getStyle(space = "srgb"): string {
    return formatRgbStyle(this.#rgb, space, authoredColors);
  }
  setHex(value: number, space = "srgb"): this {
    if (!Number.isFinite(value))
      throw new RangeError("Expected a finite packed color.");
    return this.setRGB(
      ...unpackRgbHex(value, undefined, space, authoredColors),
    );
  }
  getHex(space = "srgb"): number {
    return packRgbHex(this.#rgb, space, authoredColors);
  }
  getHexString(space = "srgb"): string {
    return this.getHex(space).toString(16).padStart(6, "0");
  }
  /** Decode sRGB components, even when automatic conversion is disabled. */
  copySRGBToLinear(source: Color): this {
    return this.setRGB(...convertRGB(source.native, "srgb", "srgb-linear"));
  }
  /** Encode linear RGB components with the sRGB transfer function. */
  copyLinearToSRGB(source: Color): this {
    return this.setRGB(...convertRGB(source.native, "srgb-linear", "srgb"));
  }
  /** Apply the sRGB decoding transfer in place. */
  convertSRGBToLinear(): this {
    return this.copySRGBToLinear(this);
  }
  /** Apply the sRGB encoding transfer in place. */
  convertLinearToSRGB(): this {
    return this.copyLinearToSRGB(this);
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
/** Forwards changes, including individual channel assignments, to the material. */
export class MaterialColor extends Color {
  constructor(
    private readonly update: (r: number, g: number, b: number) => void,
  ) {
    super();
  }
  override setRGB(r: number, g: number, b: number, space?: string): this {
    super.setRGB(r, g, b, space);
    this.update(this.r, this.g, this.b);
    return this;
  }
}

/** Constructor and update options for the native unlit material adapter. */
export interface MeshBasicMaterialParameters extends MaterialParameters {
  color?: ColorRepresentation;
  map?: Texture | RenderTargetTexture | null;
  vertexColors?: boolean;
}

/** Shared render state of the built-in compatibility mesh materials. */
export abstract class MeshMaterialView<
  M extends UnlitMaterial | StandardMaterial | SpriteMaterial,
> extends Material {
  declare protected nativeMaterial: M;
  #map: Texture | RenderTargetTexture | null = null;
  readonly #color: MaterialColor;
  protected constructor(material: M) {
    super();
    this.nativeMaterial = material;
    this.#color = new MaterialColor((r, g, b) => {
      if ("setBaseColor" in material) material.setBaseColor(r, g, b);
      else if ("setTint" in material) material.setTint(r, g, b);
      else material.setColor(r, g, b);
    });
  }
  override get native(): M {
    return this.nativeMaterial;
  }
  get map(): Texture | RenderTargetTexture | null {
    return this.#map;
  }
  set map(value: Texture | RenderTargetTexture | null) {
    if (value && !isRenderTargetTexture(value) && value.mapping !== UVMapping)
      throw new RangeError("Material color maps require UV mapping.");
    const resolved = isRenderTargetTexture(value)
      ? value
      : (value?.native ?? null);
    if (resolved && !isRenderTargetTexture(resolved) && resolved.disposed)
      throw new Error("Cannot bind a disposed texture.");
    // A rejected transform must leave the old material and texture paired.
    this.syncMapTransform(value);
    if ("map" in this.nativeMaterial) this.nativeMaterial.map = resolved;
    this.#map = value;
  }
  /** Validate and upload a transform before committing a new map. */
  protected syncMapTransform(
    _map: Texture | RenderTargetTexture | null,
  ): void {}
  get color(): Color {
    return this.#color;
  }
  set color(color: Color) {
    this.#color.copy(color);
  }
  get vertexColors(): boolean {
    return (
      "vertexColors" in this.nativeMaterial && this.nativeMaterial.vertexColors
    );
  }
  set vertexColors(value: boolean) {
    if ("vertexColors" in this.nativeMaterial)
      this.nativeMaterial.vertexColors = value;
    else if (value) throw new TypeError("Sprites have no vertex color stream.");
  }
  override setValues(
    options: MeshBasicMaterialParameters,
    copyUserData = true,
  ): void {
    if (options.map !== undefined) this.map = options.map;
    if (options.color !== undefined) this.#color.set(options.color);
    super.setValues(options, copyUserData);
    if (options.vertexColors !== undefined)
      this.vertexColors = options.vertexColors;
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    const tables = resourceTables(meta);
    if (isRenderTargetTexture(this.#map))
      throw new TypeError(
        "Render target pixels cannot be embedded in scene JSON.",
      );
    const map = this.#map?.toJSON(tables);
    return {
      ...(meta === undefined || typeof meta === "string"
        ? libraries(tables)
        : {}),
      ...super.toJSON(meta),
      color: this.color.getHex(),
      ...(map && { map: map.uuid }),
      envMapRotation: [0, 0, 0, "XYZ"],
      wireframeLinewidth: 1,
      wireframeLinecap: "round",
      wireframeLinejoin: "round",
      fog: true,
      ...(this.type === "MeshBasicMaterial" && {
        reflectivity: 1,
        refractionRatio: 0.98,
      }),
      vertexColors: this.vertexColors,
      wireframe: this.wireframe,
    };
  }
}

/** Compatibility view over a single native unlit material. */
export class MeshBasicMaterial extends MeshMaterialView<UnlitMaterial> {
  readonly isMeshBasicMaterial = true;
  override readonly type = "MeshBasicMaterial";
  constructor(options: MeshBasicMaterialParameters = {}) {
    super(new UnlitMaterial({ blendMode: "source-over" }));
    try {
      super.setValues(options);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  override copy(source: MeshBasicMaterial): this {
    this.setValues(source);
    return this;
  }
  override clone(): MeshBasicMaterial {
    return new MeshBasicMaterial(this);
  }
}
