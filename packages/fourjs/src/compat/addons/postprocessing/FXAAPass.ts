import {
  Pass,
  drawEffect,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Single-frame antialiasing with r187 luma weights and edge search steps. */
export class FXAAPass extends Pass {
  // The native kernel derives reciprocal texel size from the actual input attachment.
  override setSize(width: number, height: number) {
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 0 ||
      height < 0
    )
      throw new RangeError("Invalid FXAA dimensions.");
  }
  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ) {
    this.assertLive(maskActive);
    drawEffect(renderer, readBuffer, destination(this, writeBuffer), {
      kind: "fxaa",
      variant: "r187",
    });
  }
}
