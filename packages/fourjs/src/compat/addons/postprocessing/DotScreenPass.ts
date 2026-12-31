import { DotScreenPass as Dots } from "@fourjs/render";
import { Vector2 } from "../../math.js";
import {
  Pass,
  type PassRenderer,
  type PassTarget,
  destination,
  drawEffect,
} from "./Pass.js";

/** Monochrome halftone with the pattern centered in source pixels. */
export class DotScreenPass extends Pass {
  readonly #dots = new Dots();
  readonly uniforms = {
    tDiffuse: { value: null as PassTarget["texture"] | null },
    tSize: { value: new Vector2(256, 256) },
    center: { value: new Vector2(0.5, 0.5) },
    angle: { value: 1.57 },
    scale: { value: 1 },
  };
  constructor(center?: Vector2, angle = 1.57, scale = 1) {
    super();
    if (center) this.uniforms.center.value.copy(center);
    this.uniforms.angle.value = angle;
    this.uniforms.scale.value = scale;
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const { center, angle, scale, tDiffuse, tSize } = this.uniforms;
    this.#dots.center.copy(center.value);
    this.#dots.angle = angle.value;
    this.#dots.scale = scale.value;
    const { width, height } = readBuffer;
    drawEffect(
      renderer,
      readBuffer,
      destination(this, writeBuffer),
      this.#dots.effect(width, height),
    );
    tDiffuse.value = readBuffer.texture;
    tSize.value.set(width, height);
  }

  override dispose(): void {
    this.uniforms.tDiffuse.value = null;
    super.dispose();
  }
}
