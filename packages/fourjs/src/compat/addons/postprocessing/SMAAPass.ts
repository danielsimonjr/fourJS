import { SmaaPass as NativeSmaaPass, type RenderTarget } from "@fourjs/render";
import { checkRaster } from "../../image-utils.js";
import {
  Pass,
  checkBuffers,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";
import { ensureLinearTarget, submitPasses } from "./depth-helpers.js";

/** Subpixel Morphological Antialiasing (SMAA 1x) backed by native `@fourjs/render` `SmaaPass`. */
export class SMAAPass extends Pass {
  /** RGB edge detection threshold in `(0, 1]`. */
  threshold = 0.1;
  readonly #smaa = new NativeSmaaPass();
  #edges?: RenderTarget;
  #weights?: RenderTarget;

  constructor(width = 0, height = 0) {
    super();
    if (width > 0 && height > 0) this.setSize(width, height);
  }

  override setSize(width: number, height: number): void {
    this.assertLive();
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 0 ||
      height < 0
    ) {
      throw new RangeError("Invalid SMAA dimensions.");
    }
    if (width > 0 && height > 0) checkRaster(width, height, 8);
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const target = destination(this, writeBuffer);
    checkBuffers(renderer, readBuffer, target);
    const width = readBuffer.width;
    const height = readBuffer.height;
    this.#edges = ensureLinearTarget(this.#edges, width, height);
    this.#weights = ensureLinearTarget(this.#weights, width, height);
    submitPasses(
      renderer,
      this.#smaa.createPasses({
        source: readBuffer.native,
        edges: this.#edges,
        weights: this.#weights,
        target: target?.native ?? null,
        threshold: this.threshold,
      }),
    );
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#edges?.dispose();
    this.#weights?.dispose();
    this.#edges = undefined;
    this.#weights = undefined;
    this.#smaa.dispose();
    super.dispose();
  }
}
