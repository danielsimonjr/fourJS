import { RenderTarget } from "@fourjs/render";
import { createFullscreenViewport } from "@fourjs/scene";
import {
  renderTargetToAscii,
  type AsciiEffectOptions,
} from "../../../ascii-effect.js";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import type { PassRenderer } from "../postprocessing/Pass.js";

/** Minimal DOM container interface for {@link AsciiEffect}. */
export interface AsciiDomElement {
  textContent: string | null;
  style: {
    width?: string;
    height?: string;
    fontFamily?: string;
    whiteSpace?: string;
    lineHeight?: string;
  };
}

/** Options accepted by {@link AsciiEffect}. */
export interface CompatAsciiEffectOptions extends AsciiEffectOptions {
  readonly bResolution?: number;
  readonly iScale?: number;
  readonly bColor?: boolean;
  readonly bAlpha?: boolean;
  readonly bBlock?: boolean;
  readonly bInvert?: boolean;
  readonly strResolution?: "low" | "medium" | "high";
  readonly domElement?: AsciiDomElement;
}

/** Renders scenes as ASCII character grids backed by native {@link renderTargetToAscii}. */
export class AsciiEffect {
  readonly domElement: AsciiDomElement;
  readonly #renderer: PassRenderer;
  readonly #options: AsciiEffectOptions;
  #width = 128;
  #height = 128;
  #target?: RenderTarget;
  #disposed = false;

  constructor(
    renderer: PassRenderer,
    charSet = " .:-=+*#%@",
    options: CompatAsciiEffectOptions = {},
  ) {
    this.#renderer = renderer;
    this.#options = {
      characters: charSet,
      resolution: options.resolution ?? options.bResolution ?? 0.15,
      scale: options.scale ?? options.iScale ?? 1,
      color: options.color ?? options.bColor ?? false,
      alpha: options.alpha ?? options.bAlpha ?? false,
      block: options.block ?? options.bBlock ?? false,
      invert: options.invert ?? options.bInvert ?? false,
      stringResolution:
        options.stringResolution ?? options.strResolution ?? "low",
      format: options.format ?? "text",
      sampling: options.sampling,
    };
    const host = options.domElement ??
      (
        globalThis as {
          document?: { createElement(tag: string): AsciiDomElement };
        }
      ).document?.createElement("pre") ?? { textContent: "", style: {} };
    host.style.fontFamily = "monospace";
    host.style.whiteSpace = "pre";
    this.domElement = host;
  }

  /** Update the ASCII capture dimensions in pixels. */
  setSize(width: number, height: number): void {
    this.#width = Math.max(1, Math.floor(width));
    this.#height = Math.max(1, Math.floor(height));
    this.domElement.style.width = `${this.#width}px`;
    this.domElement.style.height = `${this.#height}px`;
  }

  /** Render `(scene, camera)` into an offscreen target and return the ASCII string. */
  async renderAsync(scene: Object3D, camera: Camera): Promise<string> {
    if (this.#disposed) throw new Error("AsciiEffect is disposed.");
    if (
      !this.#target ||
      this.#target.disposed ||
      this.#target.width !== this.#width ||
      this.#target.height !== this.#height
    ) {
      this.#target?.dispose();
      this.#target = new RenderTarget({
        width: this.#width,
        height: this.#height,
        format: "rgba8",
        depth: true,
      });
    }
    this.#renderer.native.render(
      scene.native,
      [createFullscreenViewport(camera.native)],
      undefined,
      this.#target,
    );
    const output = await renderTargetToAscii(
      this.#renderer.native,
      this.#target,
      this.#options,
    );
    this.domElement.textContent = output;
    return output;
  }

  /** Trigger an asynchronous ASCII frame update onto `domElement`. */
  render(scene: Object3D, camera: Camera): void {
    void this.renderAsync(scene, camera);
  }

  /** Release the owned offscreen capture render target. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#target?.dispose();
    this.#target = undefined;
  }
}
