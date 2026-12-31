import {
  RenderTarget as NativeRenderTarget,
  createParallaxBarrierPass,
  type Renderer as NativeRenderer,
} from "@fourjs/render";
import { createFullscreenViewport } from "@fourjs/scene";
import { StereoCamera, type PerspectiveCamera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";

interface NativeBarrierHost {
  readonly native: Pick<NativeRenderer, "render" | "renderEffect">;
}

/** Row-interleaved parallax barrier stereo effect backed by native {@link createParallaxBarrierPass}. */
export class ParallaxBarrierEffect {
  readonly #renderer: NativeBarrierHost;
  readonly #stereo = new StereoCamera();
  readonly #left: NativeRenderTarget;
  readonly #right: NativeRenderTarget;
  #height: number;

  constructor(renderer: NativeBarrierHost, width = 512, height = 512) {
    this.#renderer = renderer;
    this.#height = Math.max(1, Math.floor(height));
    this.#left = new NativeRenderTarget({ width, height, depth: true });
    this.#right = new NativeRenderTarget({ width, height, depth: true });
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.#height = h;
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
    const drawingBuffer = { height: this.#height };
    this.#renderer.native.renderEffect?.(
      createParallaxBarrierPass({
        left: this.#left,
        right: this.#right,
        drawingBuffer,
      }),
    );
  }

  dispose(): void {
    this.#left.dispose();
    this.#right.dispose();
  }
}
