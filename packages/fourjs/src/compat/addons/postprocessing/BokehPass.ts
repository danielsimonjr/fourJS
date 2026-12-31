import { createOpticalBokehPasses, type RenderTarget } from "@fourjs/render";
import type { Scene as NativeScene } from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import {
  Pass,
  checkBuffers,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";
import { resolveDepthSource, submitPasses } from "./depth-helpers.js";

/** Parameters accepted by `BokehPass`, matching Three.js r187 defaults. */
export interface BokehPassParams {
  focus?: number;
  aspect?: number;
  aperture?: number;
  maxblur?: number;
}

/** Depth-of-field bokeh postprocessing pass backed by native `@fourjs/render` `createOpticalBokehPasses`. */
export class BokehPass extends Pass {
  scene: Object3D;
  camera: Camera;
  readonly uniforms: {
    tColor: { value: PassTarget["texture"] | null };
    tDepth: { value: unknown };
    focus: { value: number };
    aspect: { value: number };
    aperture: { value: number };
    maxblur: { value: number };
    nearClip: { value: number };
    farClip: { value: number };
  };
  #depthSource?: RenderTarget;

  constructor(scene: Object3D, camera: Camera, params: BokehPassParams = {}) {
    super();
    this.scene = scene;
    this.camera = camera;
    const cam = camera as Camera & {
      aspect?: number;
      near?: number;
      far?: number;
    };
    this.uniforms = {
      tColor: { value: null },
      tDepth: { value: null },
      focus: { value: params.focus ?? 1 },
      aspect: { value: params.aspect ?? cam.aspect ?? 1 },
      aperture: { value: params.aperture ?? 0.025 },
      maxblur: { value: params.maxblur ?? 1 },
      nearClip: { value: cam.near ?? 0.1 },
      farClip: { value: cam.far ?? 1000 },
    };
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const target = destination(this, writeBuffer);
    checkBuffers(renderer, readBuffer, target);
    const float = Boolean(renderer.native.capabilities.floatRenderTargets);
    const resolved = resolveDepthSource(
      renderer,
      readBuffer,
      this.scene.native as NativeScene,
      this.camera.native,
      this.#depthSource,
      float,
    );
    this.#depthSource = resolved.owned;
    const focusDistance = Math.max(1e-4, this.uniforms.focus.value);
    const aperture = Math.max(1e-6, this.uniforms.aperture.value);
    const maxBlur = Math.max(0, this.uniforms.maxblur.value);
    submitPasses(
      renderer,
      createOpticalBokehPasses({
        source: resolved.source,
        camera: this.camera.native,
        target: target?.native ?? null,
        focusDistance,
        focusPoint: null,
        fStop: Math.max(0.1, 1 / (aperture * 40)),
        maxBlur,
      }),
    );
    this.uniforms.tColor.value = readBuffer.texture;
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#depthSource?.dispose();
    this.#depthSource = undefined;
    this.uniforms.tColor.value = null;
    this.uniforms.tDepth.value = null;
    super.dispose();
  }
}
