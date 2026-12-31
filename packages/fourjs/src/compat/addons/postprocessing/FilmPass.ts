import { FilmPass as Film } from "@fourjs/render";
import {
  Pass,
  type PassRenderer,
  type PassTarget,
  destination,
  drawEffect,
} from "./Pass.js";

/** Animated grain with optional linear-luminance output. Time and delta are in seconds. */
export class FilmPass extends Pass {
  readonly #film = new Film();
  readonly uniforms = {
    tDiffuse: { value: null as PassTarget["texture"] | null },
    time: { value: 0 },
    intensity: { value: 0.5 },
    grayscale: { value: false },
  };
  constructor(intensity = 0.5, grayscale = false) {
    super();
    this.uniforms.intensity.value = intensity;
    this.uniforms.grayscale.value = grayscale;
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const { time, intensity, grayscale, tDiffuse } = this.uniforms;
    const nextTime = time.value + deltaTime;
    this.#film.intensity = intensity.value;
    this.#film.grayscale = grayscale.value;
    drawEffect(
      renderer,
      readBuffer,
      destination(this, writeBuffer),
      this.#film.effect(nextTime),
    );
    // A failed submission leaves the animated clock at the last visible frame.
    tDiffuse.value = readBuffer.texture;
    time.value = nextTime;
  }

  override dispose(): void {
    this.uniforms.tDiffuse.value = null;
    super.dispose();
  }
}
