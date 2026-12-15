import {
  validateEffectRenderPass,
  type GraphEffect,
  type ScreenEffectRenderer,
} from "./effect-pass.js";
import {
  isRenderTargetTexture,
  RenderTarget,
  type RenderTargetFormat,
  type RenderTargetTexture,
} from "./render-target.js";
import { Texture } from "./texture.js";

/** Fixed output size or a scale relative to the source surface when size is omitted. */
export interface ShaderRenderTextureOptions {
  readonly size?: readonly [width: number, height: number];
  readonly resolutionScale?: number;
  readonly autoUpdate?: boolean;
  readonly format?: RenderTargetFormat;
}

function validateScale(scale: number): void {
  if (!(scale > 0 && Number.isFinite(scale)))
    throw new RangeError(
      "Shader texture resolution scale must be finite and positive.",
    );
}

/** Renders a screen shader into a persistent, sampleable color attachment. */
export class ShaderRenderTexture {
  readonly target: RenderTarget;
  readonly #size?: readonly [number, number];
  #resolutionScale = 1;
  #dirty = true;
  autoUpdate: boolean;

  constructor(
    readonly effect: GraphEffect,
    options: ShaderRenderTextureOptions = {},
  ) {
    if (
      options.size &&
      !options.size.every((value) => Number.isSafeInteger(value) && value > 0)
    )
      throw new RangeError(
        "The fixed shader texture size must contain positive integers.",
      );
    this.#size = options.size && [...options.size];
    this.#resolutionScale = options.resolutionScale ?? 1;
    validateScale(this.#resolutionScale);
    this.autoUpdate = options.autoUpdate ?? true;
    const [width, height] = this.#size ?? [1, 1];
    // r187 `RTTNode` constructs `new RenderTarget(width ?? 1, height ?? 1)` and
    // applies `resolutionScale` only in `setSize` (auto-resize or explicit
    // `setResolutionScale`), not at construction time for a fixed size.
    this.target = new RenderTarget({
      width,
      height,
      depth: false,
      format: options.format ?? "rgba16float",
    });
  }

  get resolutionScale(): number {
    return this.#resolutionScale;
  }
  set resolutionScale(scale: number) {
    this.setResolutionScale(scale);
  }

  /** The scale used on explicit resizes and automatic source-size updates. */
  getResolutionScale(): number {
    return this.#resolutionScale;
  }

  /** Apply a multiplier to the original fixed size, even when reapplying the initial option. */
  setResolutionScale(scale: number): this {
    validateScale(scale);
    this.#resolutionScale = scale;
    if (this.#size) this.setSize(...this.#size);
    else this.invalidate();
    return this;
  }

  /** Resize the attachment using the active scale and schedule a redraw. */
  setSize(width: number, height: number): void {
    if (
      !Number.isSafeInteger(width) ||
      width < 1 ||
      !Number.isSafeInteger(height) ||
      height < 1
    )
      throw new RangeError(
        "Shader texture size must contain positive integers.",
      );
    const w = this.#extent(width);
    const h = this.#extent(height);
    if (this.target.width !== w || this.target.height !== h)
      this.target.resize(w, h);
    this.invalidate();
  }

  #extent(value: number): number {
    return Math.max(1, Math.floor(value * this.#resolutionScale));
  }

  /** Request a refresh on the next update when automatic updates are disabled. */
  invalidate(): void {
    this.#dirty = true;
  }

  /** Render on demand and return the same attachment object across updates and resizes. */
  update(
    renderer: ScreenEffectRenderer,
    source: RenderTargetTexture,
  ): RenderTargetTexture {
    if (this.target.disposed || source.disposed)
      throw new Error("Cannot update a disposed shader texture or source.");
    if (this.#dirty || this.autoUpdate) {
      const pass = {
        kind: "effect" as const,
        effect: this.effect,
        source,
        target: this.target,
      };
      validateEffectRenderPass(pass);
      if (
        source.renderTarget === this.target ||
        Object.values(this.effect.textures ?? {}).some(
          (t) => isRenderTargetTexture(t) && t.renderTarget === this.target,
        )
      )
        throw new Error(
          "Shader texture feedback requires a separate source target.",
        );
      this.#dirty = true;
      // r187 `RTTNode.updateBefore` resizes only when `autoResize` is true
      // (`width === null`). An explicit size stays at the constructed pixels
      // until `setResolutionScale` / the `resolutionScale` setter. Do not
      // restore `size` here — that would undo a scaled setter result.
      if (!this.#size) {
        const width = this.#extent(source.width);
        const height = this.#extent(source.height);
        if (this.target.width !== width || this.target.height !== height)
          this.target.resize(width, height);
      }
      renderer.renderEffect(pass);
      this.#dirty = false;
    }
    return this.target.colorTexture;
  }

  dispose(): void {
    this.target.dispose();
  }
}

/** Pass through a texture, obtain a pass output, or render a graph once. The caller owns a newly rendered target. */
export function convertToShaderTexture<T extends Texture | RenderTargetTexture>(
  input: T,
  renderer: ScreenEffectRenderer,
  source: RenderTargetTexture,
  options?: ShaderRenderTextureOptions,
): T;
export function convertToShaderTexture(
  input: RenderTarget | GraphEffect,
  renderer: ScreenEffectRenderer,
  source: RenderTargetTexture,
  options?: ShaderRenderTextureOptions,
): RenderTargetTexture;
export function convertToShaderTexture(
  input: Texture | RenderTargetTexture | RenderTarget | GraphEffect,
  renderer: ScreenEffectRenderer,
  source: RenderTargetTexture,
  options?: ShaderRenderTextureOptions,
): Texture | RenderTargetTexture;
export function convertToShaderTexture(
  input: Texture | RenderTargetTexture | RenderTarget | GraphEffect,
  renderer: ScreenEffectRenderer,
  source: RenderTargetTexture,
  options?: ShaderRenderTextureOptions,
): Texture | RenderTargetTexture {
  if (input instanceof Texture || isRenderTargetTexture(input)) return input;
  if (input instanceof RenderTarget) return input.colorTexture;
  const result = new ShaderRenderTexture(input, options);
  try {
    return result.update(renderer, source);
  } catch (error) {
    result.dispose();
    throw error;
  }
}
