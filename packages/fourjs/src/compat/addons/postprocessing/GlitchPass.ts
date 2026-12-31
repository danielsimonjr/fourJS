import { GlitchPass as NativeGlitchPass } from "@fourjs/render";
import {
  Pass,
  checkBuffers,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Frame-scheduled digital glitch postprocessing pass backed by native `@fourjs/render` `GlitchPass`. */
export class GlitchPass extends Pass {
  readonly #native: NativeGlitchPass;
  readonly uniforms = {
    tDiffuse: { value: null as PassTarget["texture"] | null },
    byp: { value: 0 },
  };

  constructor(dt_size = 64) {
    super();
    this.#native = new NativeGlitchPass(dt_size);
  }

  /** Trigger strong distortion on every frame when true. */
  get goWild(): boolean {
    return this.#native.goWild;
  }
  set goWild(value: boolean) {
    this.#native.goWild = value;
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
    this.#native.render(
      renderer.native,
      readBuffer.native,
      target?.native ?? null,
    );
    this.uniforms.tDiffuse.value = readBuffer.texture;
  }

  override dispose(): void {
    if (this.disposed) return;
    this.uniforms.tDiffuse.value = null;
    this.#native.dispose();
    super.dispose();
  }
}
