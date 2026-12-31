import { AfterimagePass as History } from "@fourjs/render";
import { checkRaster } from "../../image-utils.js";
import {
  Pass,
  checkBuffers,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Per-channel trails. History rotates only after a successful output draw. */
export class AfterimagePass extends Pass {
  readonly #history: History;
  readonly uniforms: { damp: { value: number } };

  constructor(damp = 0.96) {
    super();
    const history = new History(damp);
    this.#history = history;
    this.uniforms = {
      damp: {
        get value() {
          return history.damp;
        },
        set value(value) {
          history.damp = value;
        },
      },
    };
  }

  /** Fraction of the previous frame retained, between zero and one. */
  get damp() {
    return this.#history.damp;
  }
  set damp(value: number) {
    this.#history.damp = value;
  }

  override setSize(width: number, height: number) {
    this.assertLive();
    // Check both half-float surfaces before the composer commits a resize.
    // The native pass replaces them lazily on the first draw at the new size.
    checkRaster(width, height, 8);
  }

  /** Discard prior frames, for example after a camera cut. */
  reset(): void {
    this.assertLive();
    this.#history.reset();
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ) {
    this.assertLive(maskActive);
    const target = destination(this, writeBuffer);
    checkBuffers(renderer, readBuffer, target);
    if (!renderer.native.capabilities.floatRenderTargets)
      throw new Error("AfterimagePass requires half-float render targets.");
    this.setSize(readBuffer.width, readBuffer.height);
    this.#history.render(
      renderer.native,
      readBuffer.native,
      target?.native ?? null,
    );
  }

  override dispose() {
    this.#history.dispose();
    super.dispose();
  }
}
