import { PointMaterial, UnlitMaterial } from "@fourjs/materials";
import { MeshMaterialView, type MeshBasicMaterialParameters } from "./basic.js";

/** Single-pixel native lines. Width and join settings are retained for JSON interchange. */
export interface LineBasicMaterialParameters extends MeshBasicMaterialParameters {
  linewidth?: number;
  linecap?: "round" | "butt" | "square";
  linejoin?: "round" | "bevel" | "miter";
}

/** Appearance of unlit lines with optional vertex tinting. */
export class LineBasicMaterial extends MeshMaterialView<UnlitMaterial> {
  readonly isLineBasicMaterial = true;
  override readonly type: string = "LineBasicMaterial";
  linewidth = 1;
  linecap: "round" | "butt" | "square" = "round";
  linejoin: "round" | "bevel" | "miter" = "round";

  constructor(options: LineBasicMaterialParameters = {}) {
    super(new UnlitMaterial({ blendMode: "source-over" }));
    try {
      this.#apply(options);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  #apply(options: LineBasicMaterialParameters) {
    super.setValues(options);
    if (options.linewidth !== undefined) this.linewidth = options.linewidth;
    if (options.linecap !== undefined) this.linecap = options.linecap;
    if (options.linejoin !== undefined) this.linejoin = options.linejoin;
  }
  override setValues(options: LineBasicMaterialParameters) {
    this.#apply(options);
  }
  override copy(source: LineBasicMaterial): this {
    this.setValues(source);
    return this;
  }
  override clone(): LineBasicMaterial {
    return new LineBasicMaterial(this);
  }
  override toJSON(meta?: unknown) {
    return {
      ...super.toJSON(meta),
      linewidth: this.linewidth,
      linecap: this.linecap,
      linejoin: this.linejoin,
    };
  }
}

/** The pattern repeats over scaled lineDistance values. */
export interface LineDashedMaterialParameters extends LineBasicMaterialParameters {
  dashSize?: number;
  gapSize?: number;
  scale?: number;
}

function dashValue(value: number) {
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError(
      "Dash lengths and scale must be finite and nonnegative.",
    );
  return value;
}

/** Alternating line spans. Compute line distances on the authored geometry first. */
export class LineDashedMaterial extends LineBasicMaterial {
  readonly isLineDashedMaterial = true;
  override readonly type = "LineDashedMaterial";
  #dash = 3;
  #gap = 1;
  #scale = 1;
  constructor(options: LineDashedMaterialParameters = {}) {
    super(options);
    try {
      this.#pattern(options);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  get dashSize() {
    return this.#dash;
  }
  set dashSize(value: number) {
    this.#dash = dashValue(value);
  }
  get gapSize() {
    return this.#gap;
  }
  set gapSize(value: number) {
    this.#gap = dashValue(value);
  }
  get scale() {
    return this.#scale;
  }
  set scale(value: number) {
    this.#scale = dashValue(value);
  }
  #pattern(options: LineDashedMaterialParameters) {
    if (options.dashSize !== undefined) this.dashSize = options.dashSize;
    if (options.gapSize !== undefined) this.gapSize = options.gapSize;
    if (options.scale !== undefined) this.scale = options.scale;
  }
  override setValues(options: LineDashedMaterialParameters) {
    super.setValues(options);
    this.#pattern(options);
  }
  override copy(source: LineDashedMaterial): this {
    this.setValues(source);
    return this;
  }
  override clone(): LineDashedMaterial {
    return new LineDashedMaterial(this);
  }
  override toJSON(meta?: unknown) {
    return {
      ...super.toJSON(meta),
      dashSize: this.dashSize,
      gapSize: this.gapSize,
      scale: this.scale,
    };
  }
}

/** Native square point sprites, optionally textured and attenuated with perspective depth. */
export interface PointsMaterialParameters extends MeshBasicMaterialParameters {
  size?: number;
  sizeAttenuation?: boolean;
  alphaTest?: number;
}

/** Unlit points rendered by the native point-cloud pipeline. */
export class PointsMaterial extends MeshMaterialView<PointMaterial> {
  readonly isPointsMaterial = true;
  override readonly type = "PointsMaterial";
  constructor(options: PointsMaterialParameters = {}) {
    super(new PointMaterial({ blendMode: "source-over" }));
    try {
      this.setValues(options);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  get size() {
    return this.native.size;
  }
  set size(value: number) {
    this.native.size = value;
  }
  get sizeAttenuation() {
    return this.native.sizeAttenuation;
  }
  set sizeAttenuation(value: boolean) {
    this.native.sizeAttenuation = value;
  }
  get alphaTest() {
    return this.native.alphaCutoff ?? 0;
  }
  set alphaTest(value: number) {
    this.native.alphaCutoff = value === 0 ? null : value;
  }
  override setValues(options: PointsMaterialParameters) {
    super.setValues(options);
    if (options.size !== undefined) this.size = options.size;
    if (options.sizeAttenuation !== undefined)
      this.sizeAttenuation = options.sizeAttenuation;
    if (options.alphaTest !== undefined) this.alphaTest = options.alphaTest;
  }
  override copy(source: PointsMaterial): this {
    this.setValues(source);
    return this;
  }
  override clone(): PointsMaterial {
    return new PointsMaterial(this);
  }
  override toJSON(meta?: unknown) {
    return {
      ...super.toJSON(meta),
      size: this.size,
      sizeAttenuation: this.sizeAttenuation,
      alphaTest: this.alphaTest,
    };
  }
}
