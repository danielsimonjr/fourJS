import {
  RenderTarget as NativeRenderTarget,
  createAnaglyphPass,
  type Renderer as NativeRenderer,
} from "@fourjs/render";
import { createFullscreenViewport } from "@fourjs/scene";
import { StereoCamera, type PerspectiveCamera } from "../../cameras.js";
import { Matrix3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";

interface NativeStereoHost {
  readonly native: Pick<NativeRenderer, "render" | "renderEffect">;
}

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

  readonly #renderer: NativeStereoHost;
  readonly #stereo = new StereoCamera();
  readonly #left: NativeRenderTarget;
  readonly #right: NativeRenderTarget;

  constructor(renderer: NativeStereoHost, width = 512, height = 512) {
    this.#renderer = renderer;
    this.#left = new NativeRenderTarget({ width, height, depth: true });
    this.#right = new NativeRenderTarget({ width, height, depth: true });
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.#left.resize(w, h);
    this.#right.resize(w, h);
  }

  render(scene: Object3D, camera: PerspectiveCamera): void {
    if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
    if (camera.parent === null && camera.matrixWorldAutoUpdate)
      camera.updateMatrixWorld();
    this.#stereo.update(camera);
    this.#renderer.native.render(
      scene.native,
      [createFullscreenViewport(this.#stereo.cameraL.native)],
      undefined,
      this.#left,
    );
    this.#renderer.native.render(
      scene.native,
      [createFullscreenViewport(this.#stereo.cameraR.native)],
      undefined,
      this.#right,
    );
    this.#renderer.native.renderEffect?.(
      createAnaglyphPass({
        left: this.#left,
        right: this.#right,
        colorMatrixLeft: Array.from(this.colorMatrixLeft.elements),
        colorMatrixRight: Array.from(this.colorMatrixRight.elements),
      }),
    );
  }

  dispose(): void {
    this.#left.dispose();
    this.#right.dispose();
  }
}
