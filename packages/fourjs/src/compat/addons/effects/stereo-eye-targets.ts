import { StereoCamera, type PerspectiveCamera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import { RenderTarget, WebGLCubeRenderTarget } from "../../render-target.js";
import type { WebGLRenderer } from "../../renderer.js";

/** Renderer operations used to capture and composite the two eye images. */
export interface StereoEffectRenderer extends Pick<
  WebGLRenderer,
  | "autoClear"
  | "getDrawingBufferSize"
  | "getPixelRatio"
  | "getRenderTarget"
  | "setRenderTarget"
  | "setSize"
  | "render"
> {
  readonly native: Pick<WebGLRenderer["native"], "renderEffect">;
}

/** Owns two linear eye targets and restores the destination after each capture. */
export class StereoEyeTargets {
  readonly #stereo = new StereoCamera();
  readonly left: RenderTarget;
  readonly right: RenderTarget;

  constructor(width: number, height: number) {
    this.left = new RenderTarget(width, height);
    this.right = new RenderTarget(width, height);
  }

  /** Resizes the renderer in logical pixels and the targets in physical pixels. */
  setSize(renderer: StereoEffectRenderer, width: number, height: number): void {
    renderer.setSize(width, height);
    const ratio = renderer.getPixelRatio();
    const w = Math.max(1, Math.floor(width * ratio));
    const h = Math.max(1, Math.floor(height * ratio));
    this.left.setSize(w, h);
    this.right.setSize(w, h);
  }

  /** Captures each eye using the renderer's scene and material pipeline. */
  capture(
    renderer: StereoEffectRenderer,
    scene: Object3D,
    camera: PerspectiveCamera,
  ) {
    const target = renderer.getRenderTarget();
    if (target instanceof WebGLCubeRenderTarget || target?.layers) {
      throw new TypeError("Stereo compositing requires a 2D render target.");
    }
    const autoClear = renderer.autoClear;
    this.#stereo.update(camera);
    try {
      renderer.autoClear = true;
      renderer.setRenderTarget(this.left);
      renderer.render(scene, this.#stereo.cameraL);
      renderer.setRenderTarget(this.right);
      renderer.render(scene, this.#stereo.cameraR);
    } finally {
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(target);
    }
    return target?.native ?? null;
  }

  /** Releases both eye targets. */
  dispose(): void {
    this.left.dispose();
    this.right.dispose();
  }
}
