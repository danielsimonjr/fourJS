import { createAnaglyphPass } from "@fourjs/render";
import type { PerspectiveCamera } from "../../cameras.js";
import { Matrix3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import {
  StereoEyeTargets,
  type StereoEffectRenderer,
} from "./stereo-eye-targets.js";

/** Dubois red/cyan anaglyph stereo effect backed by native {@link createAnaglyphPass}. */
export class AnaglyphEffect {
  readonly colorMatrixLeft = new Matrix3().fromArray([
    0.4561, -0.0400822, -0.0152161, 0.500484, -0.0378246, -0.0205971, 0.176381,
    -0.0157589, -0.00546856,
  ]);
  readonly colorMatrixRight = new Matrix3().fromArray([
    -0.0434706, 0.378476, -0.0721527, -0.0879388, 0.73364, -0.112961,
    -0.00155529, -0.0184503, 1.2264,
  ]);

  readonly #renderer: StereoEffectRenderer;
  readonly #eyes: StereoEyeTargets;

  constructor(renderer: StereoEffectRenderer, width = 512, height = 512) {
    this.#renderer = renderer;
    this.#eyes = new StereoEyeTargets(width, height);
  }

  setSize(width: number, height: number): void {
    this.#eyes.setSize(this.#renderer, width, height);
  }

  render(scene: Object3D, camera: PerspectiveCamera): void {
    const target = this.#eyes.capture(this.#renderer, scene, camera);
    this.#renderer.native.renderEffect(
      createAnaglyphPass({
        left: this.#eyes.left.native,
        right: this.#eyes.right.native,
        target,
        colorMatrixLeft: Array.from(this.colorMatrixLeft.elements),
        colorMatrixRight: Array.from(this.colorMatrixRight.elements),
      }),
    );
  }

  dispose(): void {
    this.#eyes.dispose();
  }
}
