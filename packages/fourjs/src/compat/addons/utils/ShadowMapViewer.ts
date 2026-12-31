import { ShadowMapViewer as NativeShadowMapViewer } from "@fourjs/render";
import type { Light } from "../../lights.js";
import type { PassRenderer } from "../postprocessing/Pass.js";

/** Mutable integer 2D pair matching Three.js r187 `ShadowMapViewer` position/size helpers. */
export interface ShadowMapViewerRectPair {
  x: number;
  y: number;
  set(x: number, y: number): void;
}

/** Mutable dimension pair matching Three.js r187 `ShadowMapViewer.size`. */
export interface ShadowMapViewerSizePair {
  width: number;
  height: number;
  set(width: number, height: number): void;
}

/** Displays a light's shadow map tile on screen, backed by native `@fourjs/render` `ShadowMapViewer`. */
export class ShadowMapViewer {
  enabled = true;
  readonly light: Light;
  readonly size: ShadowMapViewerSizePair;
  readonly position: ShadowMapViewerRectPair;
  #viewer?: NativeShadowMapViewer;
  #renderer?: PassRenderer["native"];

  constructor(light: Light) {
    this.light = light;
    const sizeObj: ShadowMapViewerSizePair = {
      width: 256,
      height: 256,
      set(width: number, height: number) {
        sizeObj.width = width;
        sizeObj.height = height;
      },
    };
    const posObj: ShadowMapViewerRectPair = {
      x: 0,
      y: 0,
      set(x: number, y: number) {
        posObj.x = x;
        posObj.y = y;
      },
    };
    this.size = sizeObj;
    this.position = posObj;
  }

  /** Recompute layout after changing `size` or `position`. */
  update(): void {
    // Dimensions are read live on each native render() call.
  }

  /** Update viewport tracking after a window resize. */
  updateForWindowResize(): void {
    this.update();
  }

  /** Attach to `renderer` on first call and draw the light's shadow tile into `[position, size]`. */
  render(renderer: PassRenderer): void {
    if (!this.enabled) return;
    if (this.#renderer !== renderer.native) {
      this.#viewer?.dispose();
      const target = renderer.native as {
        shadowMapCapture?: unknown;
        renderEffect: PassRenderer["native"]["renderEffect"];
      };
      this.#viewer =
        target.shadowMapCapture instanceof NativeShadowMapViewer
          ? target.shadowMapCapture
          : new NativeShadowMapViewer(target as never);
      this.#renderer = renderer.native;
    }
    this.#viewer?.render(this.light.native, {
      x: Math.max(0, Math.floor(this.position.x)),
      y: Math.max(0, Math.floor(this.position.y)),
      width: Math.max(1, Math.floor(this.size.width)),
      height: Math.max(1, Math.floor(this.size.height)),
    });
  }

  /** Detach the shadow map observer from its renderer. */
  dispose(): void {
    this.#viewer?.dispose();
    this.#viewer = undefined;
    this.#renderer = undefined;
  }
}
