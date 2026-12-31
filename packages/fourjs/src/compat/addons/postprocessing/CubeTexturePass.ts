import { setCubeBackground } from "@fourjs/render";
import { createFullscreenViewport, Scene as NativeScene } from "@fourjs/scene";
import type { PerspectiveCamera } from "../../cameras.js";
import type { CubeTexture } from "../../texture.js";
import {
  Pass,
  destination,
  restoreAfter,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Renders a cube-map skybox into the current buffer using native `setCubeBackground`. */
export class CubeTexturePass extends Pass {
  override needsSwap = false;
  camera: PerspectiveCamera;
  tCube: CubeTexture | null;
  opacity: number;
  readonly #scene = new NativeScene();

  constructor(
    camera: PerspectiveCamera,
    tCube: CubeTexture | null = null,
    opacity = 1,
  ) {
    super();
    this.camera = camera;
    this.tCube = tCube;
    this.opacity = opacity;
  }

  override render(
    renderer: PassRenderer,
    _writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    if (!this.tCube) return;
    const target = destination(this, readBuffer);
    if (target?.native.disposed) {
      throw new Error("CubeTexturePass destination is disposed.");
    }
    setCubeBackground(this.#scene, this.tCube.native, {
      intensity: Math.max(0, this.opacity),
    });
    restoreAfter(renderer, () => {
      renderer.native.render(
        this.#scene,
        [createFullscreenViewport(this.camera.native)],
        undefined,
        target?.native ?? null,
      );
    });
  }

  override dispose(): void {
    if (this.disposed) return;
    setCubeBackground(this.#scene, null);
    this.tCube = null;
    super.dispose();
  }
}
