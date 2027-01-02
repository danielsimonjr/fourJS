import { createParallaxBarrierPass } from "@fourjs/render";
import type { PerspectiveCamera } from "../../cameras.js";
import { Vector2 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import {
  StereoEyeTargets,
  type StereoEffectRenderer,
} from "./stereo-eye-targets.js";

/** Row-interleaved parallax barrier stereo effect backed by native {@link createParallaxBarrierPass}. */
export class ParallaxBarrierEffect {
  readonly #renderer: StereoEffectRenderer;
  readonly #eyes: StereoEyeTargets;
  readonly #size = new Vector2();

  constructor(renderer: StereoEffectRenderer, width = 512, height = 512) {
    this.#renderer = renderer;
    this.#eyes = new StereoEyeTargets(width, height);
  }

  setSize(width: number, height: number): void {
    this.#eyes.setSize(this.#renderer, width, height);
  }

  render(scene: Object3D, camera: PerspectiveCamera): void {
    const target = this.#eyes.capture(this.#renderer, scene, camera);
    const destination = target
      ? { target }
      : {
          drawingBuffer: {
            height: this.#renderer.getDrawingBufferSize(this.#size).y,
          },
        };
    this.#renderer.native.renderEffect(
      createParallaxBarrierPass({
        left: this.#eyes.left.native,
        right: this.#eyes.right.native,
        ...destination,
      }),
    );
  }

  dispose(): void {
    this.#eyes.dispose();
  }
}
