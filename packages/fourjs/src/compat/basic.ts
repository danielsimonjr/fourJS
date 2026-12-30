import { resourceTables, libraries } from "./json-resources.js";
import {
  isRenderTargetTexture,
  type RenderTargetTexture,
} from "@fourjs/render";
import { UVMapping, type Texture } from "./texture.js";
import { authoredColors } from "./color-management.js";
import { materialResourceUuid } from "./material-id.js";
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

/** Numeric face selections accepted by the compatibility material. */
export const FrontSide = 0;
export const BackSide = 1;
export const DoubleSide = 2;
const sides = ["front", "back", "double"] as const;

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
export interface MeshBasicMaterialParameters {
  color?: ColorRepresentation;
  map?: Texture | RenderTargetTexture | null;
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
  userData?: Record<string, unknown>;
}

/** Shared render state of the built-in compatibility mesh materials. */
export abstract class MeshMaterialView<
  M extends UnlitMaterial | StandardMaterial | SpriteMaterial,
> {
  readonly isMaterial = true;
  abstract readonly type: string;
  uuid = materialResourceUuid();
  userData: Record<string, unknown> = {};
  readonly #material: M;
  #map: Texture | RenderTargetTexture | null = null;
  readonly #color: MaterialColor;
  /** The compatibility mesh supplies wireframe geometry for this mode. */
  wireframe = false;
  name = "";
  protected constructor(material: M) {
    this.#material = material;
    this.#color = new MaterialColor((r, g, b) => {
      if ("setBaseColor" in material) material.setBaseColor(r, g, b);
      else if ("setTint" in material) material.setTint(r, g, b);
      else material.setColor(r, g, b);
    });
  }
  get native(): M {
    return this.#material;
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
    if ("map" in this.#material) this.#material.map = resolved;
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
    return "vertexColors" in this.#material && this.#material.vertexColors;
  }
  set vertexColors(value: boolean) {
    if ("vertexColors" in this.#material) this.#material.vertexColors = value;
    else if (value) throw new TypeError("Sprites have no vertex color stream.");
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
  setValues(options: MeshBasicMaterialParameters, copyUserData = true): void {
    if (options.map !== undefined) this.map = options.map;
    if (options.color !== undefined) this.#color.set(options.color);
    if (options.opacity !== undefined) this.opacity = options.opacity;
    if (options.side !== undefined) this.side = options.side;
    if (options.name !== undefined) this.name = options.name;
    if (copyUserData && options.userData !== undefined)
      this.userData = structuredClone(options.userData);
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
  toJSON(meta?: unknown): Record<string, unknown> {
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
      metadata: {
        version: 4.7,
        type: "Material",
        generator: "Material.toJSON",
      },
      uuid: this.uuid,
      type: this.type,
      name: this.name,
      color: this.color.getHex(),
      ...(map && { map: map.uuid }),
      // Emit r187's fixed state for options without a mutable facade setting.
      blending: 1,
      shadowSide: null,
      blendSrc: 204,
      blendDst: 205,
      blendEquation: 100,
      blendSrcAlpha: null,
      blendDstAlpha: null,
      blendEquationAlpha: null,
      blendColor: 0,
      blendAlpha: 0,
      depthFunc: 3,
      clipIntersection: false,
      clipShadows: false,
      stencilWriteMask: 255,
      stencilFunc: 519,
      stencilRef: 0,
      stencilFuncMask: 255,
      stencilFail: 7680,
      stencilZFail: 7680,
      stencilZPass: 7680,
      stencilWrite: false,
      polygonOffset: false,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: 0,
      dithering: false,
      alphaTest: 0,
      alphaHash: false,
      alphaToCoverage: false,
      premultipliedAlpha: false,
      forceSinglePass: false,
      allowOverride: true,
      toneMapped: true,
      envMapRotation: [0, 0, 0, "XYZ"],
      wireframeLinewidth: 1,
      wireframeLinecap: "round",
      wireframeLinejoin: "round",
      fog: true,
      ...(this.type === "MeshBasicMaterial" && {
        reflectivity: 1,
        refractionRatio: 0.98,
      }),
      opacity: this.opacity,
      side: this.side,
      transparent: this.transparent,
      depthWrite: this.depthWrite,
      depthTest: this.depthTest,
      colorWrite: this.colorWrite,
      visible: this.visible,
      vertexColors: this.vertexColors,
      wireframe: this.wireframe,
      ...(Object.keys(this.userData).length && { userData: this.userData }),
    };
  }
  dispose(): void {
    this.#material.dispose();
  }
}

/** Compatibility view over a single native unlit material. */
export class MeshBasicMaterial extends MeshMaterialView<UnlitMaterial> {
  readonly isMeshBasicMaterial = true;
  readonly type = "MeshBasicMaterial";
  constructor(options: MeshBasicMaterialParameters = {}) {
    super(new UnlitMaterial({ blendMode: "source-over" }));
    try {
      super.setValues(options);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  copy(source: MeshBasicMaterial): this {
    this.setValues(source);
    return this;
  }
  clone(): MeshBasicMaterial {
    return new MeshBasicMaterial(this);
  }
}
