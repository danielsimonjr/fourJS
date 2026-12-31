import { SRGBColorSpace } from "../../texture.js";
import { outputEffect } from "../../output-effect.js";
import {
  Pass,
  drawEffect,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Apply current renderer exposure and tone mapping, transferring to sRGB only on screen. */
export class OutputPass extends Pass {
  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ) {
    this.assertLive(maskActive);
    drawEffect(
      renderer,
      readBuffer,
      destination(this, writeBuffer),
      outputEffect(
        renderer.toneMapping,
        renderer.toneMappingExposure,
        this.renderToScreen && renderer.outputColorSpace === SRGBColorSpace,
      ),
    );
  }
}
