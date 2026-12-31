import type { ColorRepresentation } from "../../basic.js";
import { OrthographicCamera } from "../../cameras.js";
import { Scene } from "../../object3d.js";
import { Pass, type PassRenderer, type PassTarget } from "./Pass.js";
import { RenderPass } from "./RenderPass.js";

/** Fill the current color buffer and clear depth with an empty scene view. */
export class ClearPass extends Pass {
  override needsSwap = false;
  readonly #view = new RenderPass(new Scene(), new OrthographicCamera());

  constructor(
    public clearColor: ColorRepresentation | null = 0,
    public clearAlpha = 0,
  ) {
    super();
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    deltaTime = 0,
    maskActive = false,
  ) {
    this.assertLive(maskActive);
    if (
      !Number.isFinite(this.clearAlpha) ||
      this.clearAlpha < 0 ||
      this.clearAlpha > 1
    )
      throw new RangeError("Clear alpha must be between zero and one.");
    this.#view.clearColor = this.clearColor;
    this.#view.clearAlpha = this.clearAlpha;
    this.#view.renderToScreen = this.renderToScreen;
    this.#view.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }

  override dispose() {
    if (this.disposed) return;
    this.#view.scene.dispose();
    this.#view.camera.dispose();
    this.#view.dispose();
    super.dispose();
  }
}
