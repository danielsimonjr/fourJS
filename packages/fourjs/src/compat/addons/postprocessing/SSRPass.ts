import {
  COPY_EFFECT,
  createScreenSpaceReflectionPass,
  type RenderTarget,
} from "@fourjs/render";
import type { Scene as NativeScene } from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";
import {
  Pass,
  checkBuffers,
  destination,
  drawEffect,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";
import { resolveDepthSource } from "./depth-helpers.js";

/** Constructor options for `SSRPass`, matching Three.js r187 `SSRPass`. */
export interface SSRPassOptions {
  renderer?: PassRenderer;
  scene: Object3D;
  camera: Camera;
  width?: number;
  height?: number;
  selects?: Object3D[] | null;
  bouncing?: boolean;
  groundReflector?: unknown;
}

/** Screen-space reflection pass backed by native `@fourjs/render` `createScreenSpaceReflectionPass`. */
export class SSRPass extends Pass {
  static readonly OUTPUT = {
    Default: 0,
    SSR: 1,
    Beauty: 3,
    Depth: 4,
    Normal: 5,
    Metalness: 7,
  } as const;

  renderer?: PassRenderer;
  scene: Object3D;
  camera: Camera;
  width: number;
  height: number;
  selects: Object3D[] | null;
  bouncing: boolean;
  groundReflector: unknown;
  output: number = SSRPass.OUTPUT.Default;
  opacity = 0.5;
  maxDistance = 180;
  thickness = 0.018;
  distanceAttenuation = true;
  fresnel = true;
  infiniteThick = false;
  blur = true;
  #depthSource?: RenderTarget;

  constructor({
    renderer,
    scene,
    camera,
    width = 512,
    height = 512,
    selects = null,
    bouncing = false,
    groundReflector = null,
  }: SSRPassOptions) {
    super();
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.width = width;
    this.height = height;
    this.selects = selects;
    this.bouncing = bouncing;
    this.groundReflector = groundReflector;
  }

  override setSize(width: number, height: number): void {
    this.assertLive();
    this.width = width;
    this.height = height;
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
    if (this.output === SSRPass.OUTPUT.Beauty) {
      drawEffect(renderer, readBuffer, target, COPY_EFFECT);
      return;
    }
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
    const pass = createScreenSpaceReflectionPass({
      source: resolved.source,
      camera: this.camera.native,
      target: target?.native ?? null,
      kernel: "r187",
      maxDistance: Math.max(1e-3, this.maxDistance),
      thickness: Math.max(1e-4, this.thickness),
      opacity: Math.max(0, Math.min(1, this.opacity)),
      distanceFalloff: this.distanceAttenuation,
    });
    renderer.native.renderEffect(pass);
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#depthSource?.dispose();
    this.#depthSource = undefined;
    super.dispose();
  }
}
