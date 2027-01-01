/**
 * Interactive texture inspector & channel isolation widget for `@fourjs/ui`.
 * Supports RGBA/R/G/B/A/Luminance channel isolation, zoom/pan viewport state,
 * mip-level inspection, EV exposure bias, checkerboard toggle, and pixel
 * coordinate/value sampling.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { Vector2 } from "@fourjs/math";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Channel visualization mode for {@link TexturePreviewWidget}. */
export type TextureChannelMode =
  "rgba" | "rgb" | "r" | "g" | "b" | "a" | "luminance";

/** Immutable metadata describing the currently inspected texture. */
export interface TexturePreviewMetadata {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly mipLevels?: number;
  readonly format?: string;
  readonly colorSpace?: "srgb" | "linear";
}

/** Normalized pixel sample returned by {@link TexturePreviewWidget.samplePixel}. */
export interface TexturePixelSample {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
  readonly luminance: number;
  /** Exposure-adjusted RGBA display color for the active channel mode. */
  readonly displayValue: readonly [number, number, number, number];
}

/** Change reason emitted by {@link TexturePreviewWidget}. */
export type TexturePreviewChangeReason =
  | "texture"
  | "channel"
  | "zoom"
  | "pan"
  | "mip"
  | "exposure"
  | "checkerboard"
  | "sample"
  | "reset";

/** Event payload emitted when {@link TexturePreviewWidget} state changes. */
export interface TexturePreviewChangeEvent {
  readonly reason: TexturePreviewChangeReason;
}

/** Configuration options for {@link TexturePreviewWidget}. */
export interface TexturePreviewOptions extends UIWidgetOptions {
  readonly texture?: TexturePreviewMetadata | null;
  readonly channelMode?: TextureChannelMode;
  readonly zoom?: number;
  readonly exposureEv?: number;
  readonly showCheckerboard?: boolean;
  readonly onChange?: (event: TexturePreviewChangeEvent) => void;
}

const MIN_ZOOM = 0.125;
const MAX_ZOOM = 32;
const MIN_EV = -12;
const MAX_EV = 12;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function snapshotTexture(
  texture: TexturePreviewMetadata | null,
): TexturePreviewMetadata | null {
  if (texture === null) return null;
  const snapshot = { ...texture };
  const { width, height, mipLevels = 1, name, format, colorSpace } = snapshot;
  if (
    ![width, height, mipLevels].every(
      (value) => Number.isSafeInteger(value) && value > 0,
    )
  ) {
    throw new RangeError(
      "Texture dimensions and mip count must be positive safe integers.",
    );
  }
  if (
    typeof name !== "string" ||
    (format !== undefined && typeof format !== "string") ||
    (colorSpace !== undefined &&
      colorSpace !== "srgb" &&
      colorSpace !== "linear")
  ) {
    throw new TypeError("Invalid texture name, format, or color space.");
  }
  return Object.freeze(snapshot);
}

function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(v: number): number {
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
}

function identity(v: number): number {
  return v;
}

/** Retained-mode texture inspector widget with channel isolation and pixel sampling. */
export class TexturePreviewWidget extends UIWidget {
  readonly #listeners = new Set<(event: TexturePreviewChangeEvent) => void>();
  #texture: TexturePreviewMetadata | null;
  #channelMode: TextureChannelMode;
  #zoom: number;
  #panX = 0;
  #panY = 0;
  #mipLevel = 0;
  #exposureEv: number;
  #showCheckerboard: boolean;
  #lastSample: TexturePixelSample | null = null;

  constructor(options: TexturePreviewOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: "Texture Preview",
      },
    });
    this.#texture = snapshotTexture(options.texture ?? null);
    this.#channelMode = options.channelMode ?? "rgba";
    this.#zoom = clamp(options.zoom ?? 1, MIN_ZOOM, MAX_ZOOM);
    this.#exposureEv = clamp(options.exposureEv ?? 0, MIN_EV, MAX_EV);
    this.#showCheckerboard = options.showCheckerboard ?? true;
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }
    this.addSubscription(() => {
      this.#listeners.clear();
    });
  }

  /** Currently inspected texture metadata, or `null` when detached. */
  get texture(): TexturePreviewMetadata | null {
    return this.#texture;
  }

  /** Active channel isolation mode. */
  get channelMode(): TextureChannelMode {
    return this.#channelMode;
  }

  /** Current viewport zoom factor in `[0.125, 32]`. */
  get zoom(): number {
    return this.#zoom;
  }

  /** Current viewport pan offset in logical pixels. */
  get pan(): { readonly x: number; readonly y: number } {
    return { x: this.#panX, y: this.#panY };
  }

  /** Active mip level (`0` = base level). */
  get mipLevel(): number {
    return this.#mipLevel;
  }

  /** Dimensions of the active mip level, or `{ width: 0, height: 0 }` when detached. */
  get mipDimensions(): { readonly width: number; readonly height: number } {
    if (!this.#texture) return { width: 0, height: 0 };
    const divisor = 2 ** this.#mipLevel;
    return {
      width: Math.max(1, Math.floor(this.#texture.width / divisor)),
      height: Math.max(1, Math.floor(this.#texture.height / divisor)),
    };
  }

  /** Exposure bias in photographic stops (EV), clamped to `[-12, 12]`. */
  get exposureEv(): number {
    return this.#exposureEv;
  }

  /** Linear exposure multiplier `2 ** exposureEv`. */
  get exposureGain(): number {
    return Math.pow(2, this.#exposureEv);
  }

  /** Whether transparent pixels are composited over a checkerboard backdrop. */
  get showCheckerboard(): boolean {
    return this.#showCheckerboard;
  }

  /** Most recent pixel readout produced by {@link samplePixel}. */
  get lastSample(): TexturePixelSample | null {
    return this.#lastSample;
  }

  /** Subscribes to texture preview state updates. */
  onChange(listener: (event: TexturePreviewChangeEvent) => void): Unsubscribe {
    if (this.disposed) return () => {};
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Replaces the inspected texture metadata, resetting mip level and pixel sample. */
  setTexture(texture: TexturePreviewMetadata | null): void {
    this.#texture = snapshotTexture(texture);
    this.#mipLevel = 0;
    this.#lastSample = null;
    this.#emit("texture");
  }

  /** Sets the active channel isolation mode. */
  setChannelMode(mode: TextureChannelMode): void {
    if (this.#channelMode === mode) return;
    this.#channelMode = mode;
    this.#refreshSample();
    this.#emit("channel");
  }

  /** Sets the zoom factor, clamped to `[0.125, 32]`. */
  setZoom(zoom: number): void {
    const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    if (next === this.#zoom) return;
    this.#zoom = next;
    this.#emit("zoom");
  }

  /** Multiplies the current zoom factor by `factor`. */
  zoomBy(factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.setZoom(Math.min(MAX_ZOOM, this.#zoom * factor));
  }

  /** Sets the pan offset in logical pixels. */
  setPan(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.#panX = x;
    this.#panY = y;
    this.#emit("pan");
  }

  /** Offsets the current pan by `(dx, dy)`. */
  panBy(dx: number, dy: number): void {
    this.setPan(this.#panX + dx, this.#panY + dy);
  }

  /** Fits the current mip dimensions inside `(viewportWidth, viewportHeight)` and centers pan. */
  fitToViewport(viewportWidth: number, viewportHeight: number): void {
    const { width, height } = this.mipDimensions;
    if (
      width <= 0 ||
      height <= 0 ||
      viewportWidth <= 0 ||
      viewportHeight <= 0
    ) {
      return;
    }
    const fit = Math.min(viewportWidth / width, viewportHeight / height);
    this.#zoom = clamp(fit, MIN_ZOOM, MAX_ZOOM);
    this.#panX = 0;
    this.#panY = 0;
    this.#emit("zoom");
  }

  /** Selects the mip level, clamped to `[0, mipLevels - 1]`. */
  setMipLevel(level: number): void {
    const maxLevel = Math.max(0, (this.#texture?.mipLevels ?? 1) - 1);
    const next = clamp(Math.floor(level), 0, maxLevel);
    if (next === this.#mipLevel) return;
    this.#mipLevel = next;
    this.#lastSample = null;
    this.#emit("mip");
  }

  /** Sets the exposure bias in EV stops, clamped to `[-12, 12]`. */
  setExposureEv(ev: number): void {
    const next = clamp(ev, MIN_EV, MAX_EV);
    if (next === this.#exposureEv) return;
    this.#exposureEv = next;
    this.#refreshSample();
    this.#emit("exposure");
  }

  /** Toggles the alpha checkerboard backdrop. */
  setShowCheckerboard(show: boolean): void {
    if (this.#showCheckerboard === show) return;
    this.#showCheckerboard = show;
    this.#emit("checkerboard");
  }

  /**
   * Samples pixel `(x, y)` from an RGBA `Uint8Array` (normalized `[0, 1]`) or
   * `Float32Array` buffer matching the active mip dimensions.
   *
   * `r`, `g`, `b` and `a` are the stored values. For an `"srgb"` texture,
   * exposure and `luminance` use linear light, and `displayValue` is encoded
   * to sRGB again.
   */
  samplePixel(
    x: number,
    y: number,
    pixels: Uint8Array | Float32Array,
  ): TexturePixelSample | null {
    const { width, height } = this.mipDimensions;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    // Written so that a NaN coordinate is rejected too.
    if (!(ix >= 0 && iy >= 0 && ix < width && iy < height)) return null;
    const offset = (iy * width + ix) * 4;
    if (offset + 3 >= pixels.length) return null;

    const scale = pixels instanceof Uint8Array ? 1 / 255 : 1;
    const r = pixels[offset] * scale;
    const g = pixels[offset + 1] * scale;
    const b = pixels[offset + 2] * scale;
    const a = pixels[offset + 3] * scale;
    const sample = this.#displaySample({ x: ix, y: iy, r, g, b, a });
    this.#lastSample = sample;
    this.#emit("sample");
    return sample;
  }

  #refreshSample(): void {
    if (this.#lastSample)
      this.#lastSample = this.#displaySample(this.#lastSample);
  }

  #displaySample(
    pixel: Pick<TexturePixelSample, "x" | "y" | "r" | "g" | "b" | "a">,
  ): TexturePixelSample {
    const { r, g, b, a } = pixel;
    const gain = this.exposureGain;
    const srgb = this.#texture?.colorSpace === "srgb";
    const decode = srgb ? srgbToLinear : identity;
    const encode = srgb ? linearToSrgb : identity;
    const lr = decode(r) * gain;
    const lg = decode(g) * gain;
    const lb = decode(b) * gain;
    const luminance = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    const er = encode(lr);
    const eg = encode(lg);
    const eb = encode(lb);
    const gray = encode(luminance);

    let displayValue: readonly [number, number, number, number];
    switch (this.#channelMode) {
      case "rgb":
        displayValue = [er, eg, eb, 1];
        break;
      case "r":
        displayValue = [er, er, er, 1];
        break;
      case "g":
        displayValue = [eg, eg, eg, 1];
        break;
      case "b":
        displayValue = [eb, eb, eb, 1];
        break;
      case "a":
        displayValue = [a, a, a, 1];
        break;
      case "luminance":
        displayValue = [gray, gray, gray, 1];
        break;
      default:
        displayValue = [er, eg, eb, a];
        break;
    }

    return { ...pixel, luminance, displayValue };
  }

  /** Resets channel mode, zoom, pan, mip level, and exposure to defaults. */
  resetView(): void {
    this.#channelMode = "rgba";
    this.#zoom = 1;
    this.#panX = 0;
    this.#panY = 0;
    this.#mipLevel = 0;
    this.#exposureEv = 0;
    this.#lastSample = null;
    this.#emit("reset");
  }

  public override measureIntrinsic(out: Vector2): void {
    out.set(280, 280);
  }

  #emit(reason: TexturePreviewChangeReason): void {
    if (this.disposed) return;
    this.notifyContentChange();
    const event: TexturePreviewChangeEvent = { reason };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
