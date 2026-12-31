import {
  RenderPixelatedPass as NativeRenderPixelatedPass,
  type RenderTarget,
} from "@fourjs/render";
import type { Scene as NativeScene } from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import { Pass, type PassRenderer, type PassTarget } from "./Pass.js";
import {
  ensureLinearTarget,
  presentToScreen,
  toClearTuple,
} from "./depth-helpers.js";

/** Edge-strength options for `RenderPixelatedPass`. */
export interface RenderPixelatedPassOptions {
  readonly normalEdgeStrength?: number;
  readonly depthEdgeStrength?: number;
}

/** Low-resolution pixelated scene pass with depth and normal crease highlights. */
export class RenderPixelatedPass extends Pass {
  override needsSwap = false;
  scene: Object3D;
  camera: Camera;
  readonly #native: NativeRenderPixelatedPass;
  #screenScratch?: RenderTarget;

  constructor(
    pixelSize: number,
    scene: Object3D,
    camera: Camera,
    options: RenderPixelatedPassOptions = {},
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.#native = new NativeRenderPixelatedPass(pixelSize);
    if (options.depthEdgeStrength !== undefined) {
      this.#native.depthEdgeStrength = options.depthEdgeStrength;
    }
    if (options.normalEdgeStrength !== undefined) {
      this.#native.normalEdgeStrength = options.normalEdgeStrength;
    }
  }

  /** Output pixels per low-resolution sample. */
  get pixelSize(): number {
    return this.#native.pixelSize;
  }
  set pixelSize(value: number) {
    this.#native.pixelSize = value;
  }

  /** Update the pixel grid size. */
  setPixelSize(pixelSize: number): void {
    this.#native.pixelSize = pixelSize;
  }

  /** Depth discontinuity darkening strength. */
  get depthEdgeStrength(): number {
    return this.#native.depthEdgeStrength;
  }
  set depthEdgeStrength(value: number) {
    this.#native.depthEdgeStrength = value;
  }

  /** Normal crease highlighting strength. */
  get normalEdgeStrength(): number {
    return this.#native.normalEdgeStrength;
  }
  set normalEdgeStrength(value: number) {
    this.#native.normalEdgeStrength = value;
  }

  override render(
    renderer: PassRenderer,
    _writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const clearColor = toClearTuple(null, null, renderer);
    if (this.renderToScreen) {
      const float = Boolean(renderer.native.capabilities.floatRenderTargets);
      this.#screenScratch = ensureLinearTarget(
        this.#screenScratch,
        readBuffer.width,
        readBuffer.height,
        { float },
      );
      this.#native.render(
        renderer.native,
        this.scene.native as NativeScene,
        this.camera.native,
        this.#screenScratch,
        clearColor,
      );
      presentToScreen(renderer, this.#screenScratch);
      return;
    }
    this.#native.render(
      renderer.native,
      this.scene.native as NativeScene,
      this.camera.native,
      readBuffer.native,
      clearColor,
    );
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#screenScratch?.dispose();
    this.#screenScratch = undefined;
    this.#native.dispose();
    super.dispose();
  }
}
